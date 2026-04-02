# Feature Landscape

**Domain:** Quantitative trading system enhancement (v2.0 Smarter Trading Engine)
**Researched:** 2026-03-16
**Context:** v1.1 shipped with backtesting, insider watcher, performance analytics. 20k EUR risk capital, Scalable Capital, free API tiers. ~20 live trades completed. This document covers ONLY v2.0 target features.

## Table Stakes

Features that any serious quantitative trading system must have at this maturity level. Missing these means the system cannot be trusted with real capital beyond the experimental phase.

| Feature | Why Expected | Complexity | Dependencies | Notes |
|---------|--------------|------------|--------------|-------|
| **Walk-Forward Analysis (IS/OOS)** | Standard validation method in quantitative finance. Without it, all backtest results and parameter choices are suspect due to overfitting risk. Every institutional quant system uses WFA. | High | Existing backtest engine (`src/backtest/engine.ts`), historical data cache | Rolling windows: optimize on In-Sample, validate on Out-of-Sample. Industry standard 80/20 IS/OOS split for small datasets. Produce Walk-Forward Efficiency (WFE = OOS_Sharpe / IS_Sharpe). WFE > 0.5 indicates robust strategy. Typically 6-month IS / 1-month OOS windows rolled forward monthly. |
| **Trailing Stops (ATR-based)** | Fixed stops (current `buildPattern()`) leave profits on the table in trending trades. Every swing trading system needs dynamic exit management. The Chandelier Exit is the standard for trend-following. | Medium | Existing ATR computation (`indicators.ts`), existing static stop in `buildPattern()` | Chandelier Exit: `HighestHigh(22) - ATR(14) * 3.0`. Update stop upward only, never lower. For swing trading (5-30 day hold), multiplier 2.5-3.0 is standard. Must track per-position highest-high since entry. Only activates after position moves 1xATR in profit (avoids premature tightening). |
| **Consecutive Loss Risk Reduction** | Capital preservation during drawdown streaks. Even robust strategies produce 5-7 consecutive losers. Without automatic size reduction, a losing streak can cause outsized damage during regime shifts. | Low | Existing risk engine (`src/portfolio/risk.ts`), trade history (`state/trade-history.json`) | Standard tiered approach: After 3 consecutive losses, reduce position size by 50%. After 5 consecutive losses, halt new entries for 48h. Reset counter after first winning trade. Simple counter on closed trades in trade history. Existing daily-loss and monthly-loss circuit breakers complement this at portfolio level; this adds trade-sequence awareness. |
| **Structured Logging (Pino)** | Current system has zero logging infrastructure. Impossible to debug issues post-session, audit decision paths, or trigger alerts on events. Every production system needs structured logging. | Medium | None (new foundational module) | Pino: fastest Node.js JSON logger (5x faster than Winston), TypeScript-typed out of the box. Use child loggers per module (`risk`, `sentiment`, `regime`, etc.). Pino-pretty for dev readability, raw JSON for production/audit trail. Log levels: `error` (risk breaches), `warn` (stop proximity), `info` (trade decisions), `debug` (scoring details). |
| **Discord/Telegram Webhook Alerting** | Operator needs timely notifications for stop-loss proximity, regime changes, and risk breaches BETWEEN active Claude sessions. Without alerts, a 3x/day session cadence creates dangerous blind spots. | Medium | Pino logging (alerts triggered from structured log events) | Discord: simple HTTP POST to webhook URL, zero dependencies, no auth token management. Telegram: `bot.sendMessage(chatId, text)` via `node-telegram-bot-api` or raw HTTPS to `api.telegram.org`. Recommend Discord first (simpler webhook model, no bot token required), Telegram as optional add-on. Alert categories: CRITICAL (circuit breaker, risk breach), WARNING (stop proximity <2%, regime change), INFO (trade recorded, daily summary). |

## Differentiators

Features that elevate the system beyond a basic quant setup. Not expected by default, but provide measurable improvement to trading edge.

| Feature | Value Proposition | Complexity | Dependencies | Notes |
|---------|-------------------|------------|--------------|-------|
| **AFINN NLP Sentiment with Temporal Decay + Source Weighting** | Current keyword-based sentiment (44 words, binary matching) misses nuance and treats all news equally regardless of age or source. AFINN-165-financialmarketnews adds 170+ finance-specific words with valence scores (-5 to +5), enabling graded sentiment. Temporal decay ensures 7-day-old news has less weight than today's. Source weighting prioritizes Reuters over blogspam. | Medium | Existing sentiment module (`src/analysis/sentiment.ts`), npm `afinn-165-financialmarketnews` (TypeScript-typed) | Replace `scoreSentiment()` keyword counting with AFINN valence summation. Temporal decay: `weight = e^(-lambda * ageInDays)`, lambda=0.3 gives half-life ~2.3 days (appropriate for swing trading). Source tiers: Tier-1 (Reuters, Bloomberg, WSJ, FT) = 1.5x weight, Tier-2 (CNBC, MarketWatch, Barron's) = 1.0x, Tier-3 (SeekingAlpha, blogs, unknown) = 0.5x. Source classification via domain matching on Finnhub `source` field. Package exports `Record<string, number>` -- direct drop-in for existing architecture. |
| **Scoring Weight Optimization via Parameter Sweep** | Current weights (Tech 0.35, Fund 0.30, Sent 0.10, Regime 0.25) are hand-tuned. Grid sweep with Sharpe-ratio objective finds data-driven optimal weights. With enough OOS validation, this can improve risk-adjusted returns by 10-30%. | High | Walk-Forward Analysis (MUST validate sweep results OOS), backtest engine with all 4 factors | Sweep weight combinations in 0.05 steps, constrained to sum=1.0 (~5,000 combinations for 4 weights). Objective: maximize OOS Sharpe ratio on walk-forward windows. CRITICAL: must use WFA to prevent overfitting. Flag if optimal Sharpe > 3.0 (overfitting signal). Report sensitivity surface: how much does Sharpe degrade with +/-0.05 weight change? Flat surface = robust, spiky = overfit. Keep to grid sweep (not genetic algorithm) -- 4 parameters is small enough for exhaustive search, and GA adds opaque complexity. |
| **VIX-Based Volatility Position Sizing** | Scale position size inversely with VIX. Low VIX = market calm = larger positions, high VIX = stressed market = smaller positions. Adapts automatically to market conditions without regime reclassification. | Low | Existing VIX fetch in `regime.ts`, existing `computePositionSize()` | Formula: `adjustedSize = baseSize * (20 / clamp(currentVIX, 12, 40))`. VIX=20 is neutral (1.0x), VIX=30 shrinks to 0.67x, VIX=15 expands to 1.33x. Clamp prevents extreme sizing at VIX extremes. Simple multiplier on existing position sizing. Complements (not replaces) regime-based exposure caps. |
| **Regime: Breadth Ratio Replacement + Hysteresis** | Current RSP/SPY ratio as breadth proxy is unreliable (ETF tracking error, dividend timing, rebalancing artifacts). Replace with % of S&P 500 stocks above 200-day SMA, the standard institutional breadth measure. Add asymmetric confirmation: faster transition to defensive (1 day), slower to aggressive (3 days). | Medium | Existing regime module (`src/analysis/regime.ts`), Yahoo Finance `^SPXA200R` or equivalent | Thresholds: >60% above SMA200 = bullish signal, <40% = bearish. Available as Yahoo Finance symbol or computable from S&P 500 constituent data. Asymmetric hysteresis: downgrade to RISK_OFF after 1 day below threshold (protect capital fast), upgrade to RISK_ON only after 3 days above threshold (confirm recovery). Current 3-day symmetric confirmation in `updateRegimeState()` becomes asymmetric. |
| **FCF Yield in Fundamental Scoring** | Current valuation uses P/FCF ratio (price-to-free-cash-flow), but FCF Yield (FCF/Enterprise Value) is the superior metric because it accounts for debt. FCF Yield > 5% = attractive, > 10% = deep value. Research shows FCF Yield is the 2nd best valuation factor (16.6% avg return, behind only EV/EBITDA). | Medium | Existing fundamental module (`src/analysis/fundamental.ts`), FMP/Yahoo key metrics (EV data) | FCF Yield = Free Cash Flow / Enterprise Value. Sector-adjusted thresholds: Tech ~3% median, Healthcare ~4%, Industrials ~5%, Financials ~6%, Energy ~8%. Score relative to sector median, not absolute. Requires static sector-median lookup table updated quarterly. Replaces or supplements existing P/FCF scoring in `computeValuationScore()`. |
| **Sector-Adjusted P/E Thresholds** | Current P/E scoring uses absolute thresholds (`<15 = 10pts, <25 = 5pts`). This systematically penalizes growth sectors (Tech median P/E ~30) and artificially rewards cyclicals (Energy median P/E ~12). Sector-relative scoring is more fair. | Low | Existing fundamental module, sector data from `universe.json` | Replace absolute thresholds with z-score vs sector median. `P/E < sector_median * 0.7` = strong value (10pts), `< sector_median * 1.0` = fair (5pts), `> sector_median * 1.3` = expensive (0pts). Sector medians stored as static config object, updated manually each quarter. Small code change in `computeValuationScore()`. |
| **Pattern Calibration via Backtest** | Validate each of the 5 technical patterns against historical data. Require Win Rate > 55% at 10d horizon or tighten/remove pattern. Data-driven threshold tuning replaces current hand-tuned `PATTERN_THRESHOLDS`. | High | Walk-Forward Analysis, backtest engine, per-pattern signal tracking | Run backtest per pattern separately, track: signal count, win rate at 5d/10d/20d, avg return, max adverse excursion. If a pattern's OOS win rate < 50%, either tighten thresholds or remove from detection. Current thresholds in `PATTERN_THRESHOLDS` were set by judgment; this validates them empirically. Must use WFA (not full-sample) to avoid overfitting pattern parameters. |

## Anti-Features

Features to explicitly NOT build for v2.0. Each has clear rationale.

| Anti-Feature | Why Avoid | What to Do Instead |
|--------------|-----------|-------------------|
| **ML Model Training (neural nets, random forests, XGBoost)** | Only ~20 trades in history. ML needs thousands of labeled samples to generalize. With small data, ML will memorize noise and produce overfit garbage. LLM judgment + rule-based scoring is the correct approach at this data volume. | Continue rule-based composite scoring. Revisit ML after 200+ trades with 12+ months of data. The grid sweep for weight optimization is the right level of "learning" for this sample size. |
| **Genetic Algorithm / Evolutionary Optimization** | Over-engineering for 4 weight parameters. GA adds stochastic non-reproducibility, is harder to debug, and provides no benefit over exhaustive grid search when the parameter space is small (~5K combinations). | Use exhaustive grid sweep in 0.05 steps with Walk-Forward validation. Transparent, reproducible, debuggable. |
| **Real-time Streaming / WebSocket Price Feeds** | System is session-based (3x/day). Real-time adds infrastructure complexity (persistent connections, reconnection logic, message parsing) for zero benefit at swing-trading frequency. | Keep batch price fetching via Yahoo Finance. Discord/Telegram alerts cover time-sensitive events between sessions. |
| **Automated Trade Execution via Broker API** | Human-in-the-loop is a deliberate design decision for capital safety. Scalable Capital has no public API anyway. Automation at 20k EUR with an unvalidated system is reckless. | Keep manual execution. Record trades via `record-trade` CLI command. Alerting bridges the notification gap. |
| **Custom NLP / Fine-tuned LLM for Sentiment** | Training data too small, inference hosting too expensive (GPU needed), and maintenance burden disproportionate. AFINN lexicon + source weighting provides 80% of custom NLP's value at 1% of the cost and complexity. | Use `afinn-165-financialmarketnews` package (170+ finance words, pre-scored). Claude's judgment during live sessions handles nuance that no lexicon captures. |
| **Earnings Surprise Factor in Composite** | Requires paid data source for analyst consensus EPS estimates. Free APIs (Yahoo, FMP free tier) don't reliably provide pre-announcement consensus data. Building this on unreliable data is worse than not having it. | Track earnings dates for entry veto (already exists in v1.1). Note surprise magnitude post-hoc in journal reviews. Revisit when paid data source is justified by portfolio growth. |
| **Intraday Pattern Detection / Sub-daily Bars** | System trades on daily OHLCV with 5-30 day holding periods. Sub-daily patterns are noise at this timeframe and require expensive data sources. | Keep daily OHLCV as the atomic data unit. All patterns are designed for daily timeframe. |
| **Complex Event Processing (CEP) Engine** | Overkill for 3-5 trades/month with 9 risk rules. Simple threshold checks on pure functions are sufficient, testable, and debuggable. CEP adds infrastructure for no measurable benefit. | Keep current pure-function risk checks in `risk.ts`. Add consecutive-loss counter as simple function. |
| **Multi-Asset (Options, Futures, Crypto)** | Scalable Capital only supports stocks. Adding asset classes fragments focus, testing, and risk modeling. | Stay equity-only. This is a broker constraint, not a choice. |

## Feature Dependencies

```
                     FOUNDATION
                     ==========
Pino Structured Logging (no deps)
         |
         v
Discord/Telegram Alerting (needs Pino events)


                     BACKTEST EVOLUTION
                     ==================
Existing Backtest Engine ────> Walk-Forward Analysis
                                      |
                                      v
                          ┌── Pattern Calibration via Backtest
                          |           (per-pattern WFA validation)
                          |
                          └── Scoring Weight Optimization
                                      ^
                                      |
                              (requires all scoring
                               changes to be stable)


                     SCORING IMPROVEMENTS
                     ====================
AFINN NLP Sentiment ──────────┐
FCF Yield + Sector P/E ───────┤──> Scoring Weight Optimization
Breadth Ratio Replacement ─────┘    (re-optimize AFTER these are integrated)
                                           |
Trailing Stops ──> Pattern Calibration     |
  (exit logic change affects win rates)    |
                                           v
                                Walk-Forward Validation of new weights


                     RISK ENHANCEMENTS
                     =================
VIX Vol Sizing ──> Independent (can implement anytime)
Consecutive Loss Check ──> Independent (simple counter)
```

**Critical ordering insight:** All scoring changes (AFINN, FCF Yield, Sector P/E, Breadth) MUST be integrated and stable BEFORE running the weight optimization sweep. Otherwise you optimize weights against the old scoring functions, then change them, invalidating the optimization. Walk-Forward Analysis is the prerequisite for both Pattern Calibration and Weight Optimization.

## MVP Recommendation

### Phase 1 -- Foundation (implement first, enables everything else)

1. **Pino Structured Logging** -- foundational for debugging and alerting
2. **Walk-Forward Analysis** -- enables all optimization/calibration features
3. **Trailing Stops (ATR Chandelier Exit)** -- improves trade outcomes immediately, changes exit logic that downstream calibration depends on

**Rationale:** Logging is infrastructure debt. WFA is the validation backbone. Trailing stops change the profit/loss profile that all subsequent calibration measures against. These three must come first.

### Phase 2 -- Scoring Improvements (order matters, install before optimization)

4. **AFINN NLP Sentiment upgrade** -- replace keyword counting with graded valence
5. **FCF Yield + Sector-Adjusted P/E** -- improve fundamental accuracy
6. **Breadth Ratio Replacement + Asymmetric Hysteresis** -- improve regime signal quality
7. **VIX-Based Volatility Sizing** -- adapt position sizing to conditions

**Rationale:** These change the scoring inputs. Must all be integrated before Phase 3 re-optimizes weights against them. VIX sizing is independent but fits naturally here.

### Phase 3 -- Optimization (MUST come after Phase 2 stabilizes)

8. **Pattern Calibration via Backtest** -- validate/tune the 5 patterns with WFA
9. **Scoring Weight Optimization** -- find optimal weights via grid sweep with WFA
10. **Consecutive Loss Risk Reduction** -- safety net for losing streaks

**Rationale:** Optimization against unstable scoring functions is wasted work. Pattern calibration before weight optimization because pattern changes affect technical scores, which affect optimal weight ratios.

### Phase 4 -- Operational

11. **Discord/Telegram Alerting** -- operator notifications for between-session events

**Rationale:** Alerting depends on Pino (Phase 1) but is not blocking for any other feature. Can be implemented last as a quality-of-life enhancement.

### Defer to v2.1+

- ML model training: revisit after 200+ completed trades
- Earnings surprise factor: revisit when paid data source is justified
- Genetic algorithm optimization: unnecessary for 4 parameters

## Complexity Budget

| Feature | Estimated LOC | Test LOC | Risk Level | Notes |
|---------|---------------|----------|------------|-------|
| Walk-Forward Analysis | 300-400 | 400-500 | HIGH | Correctness is critical; wrong IS/OOS split invalidates all downstream optimization |
| AFINN NLP Sentiment | 150-200 | 200-300 | LOW | Well-defined npm package, drop-in replacement for keyword scoring |
| Scoring Weight Optimization | 200-300 | 300-400 | HIGH | Overfitting risk; must validate OOS Sharpe, sensitivity surface |
| Trailing Stops (Chandelier) | 100-150 | 150-200 | MEDIUM | Changes exit logic, affects all trade P&L calculations |
| VIX Vol Sizing | 50-80 | 80-120 | LOW | Single multiplier formula on existing function |
| Breadth Ratio Replacement | 100-150 | 150-200 | MEDIUM | Data source validation needed (is ^SPXA200R available via Yahoo?) |
| FCF Yield + Sector P/E | 100-150 | 150-200 | LOW | Extends existing `computeValuationScore()` |
| Consecutive Loss Check | 50-80 | 80-120 | LOW | Simple counter on trade history |
| Pino Structured Logging | 150-200 | 100-150 | LOW | Well-documented, TypeScript-typed |
| Discord/Telegram Alerting | 150-200 | 100-150 | LOW | HTTP POST, minimal moving parts |
| Pattern Calibration | 200-300 | 300-400 | HIGH | Statistical validity of per-pattern win rates, needs sufficient sample size |
| **Total** | **~1,600-2,200** | **~2,000-2,700** | | |

## Confidence Assessment

| Feature | Confidence | Reason |
|---------|------------|--------|
| Walk-Forward Analysis | MEDIUM | Well-documented methodology but complex to implement correctly. Rolling window bookkeeping, IS/OOS split logic, WFE metric calculation all need careful testing. |
| AFINN NLP Sentiment | HIGH | `afinn-165-financialmarketnews` is TypeScript-typed, well-maintained, 170+ finance words. Drop-in replacement for existing keyword lists. Temporal decay and source weighting are straightforward formulas. |
| Scoring Weight Optimization | MEDIUM | Grid sweep is simple math but overfitting prevention requires discipline. Walk-Forward validation is the guardrail. Risk: if WFA shows poor WFE, the whole optimization may be inconclusive. |
| Trailing Stops | HIGH | Chandelier Exit is a well-documented, 30+ year old technique. ATR already computed. Implementation is straightforward tracking of highest-high per position. |
| VIX Vol Sizing | HIGH | Simple formula, VIX data already fetched in regime module. One multiplication on existing function. |
| Breadth Ratio Replacement | MEDIUM | Methodology is sound but data source needs verification. Need to confirm ^SPXA200R is available via Yahoo Finance free tier. Fallback: compute from constituent data (expensive). |
| FCF Yield + Sector P/E | HIGH | Data already available in FMP/Yahoo key metrics. Sector medians are static lookup. Small code change. |
| Pattern Calibration | MEDIUM | Methodology is sound but may have insufficient data. With ~1 year of OHLCV history and 5 patterns, some patterns may have too few signals for statistically meaningful win rates. |
| Consecutive Loss Check | HIGH | Trivial implementation. Count consecutive losses in trade history, reduce size or halt. |
| Pino Logging | HIGH | Industry-standard package, excellent TypeScript support, extensive documentation. |
| Discord/Telegram Alerting | HIGH | Discord webhooks are a single HTTP POST. Telegram bot API is well-documented. Both are battle-tested patterns. |

## Sources

### Walk-Forward Analysis
- [Interactive Brokers -- Walk Forward Analysis Deep Dive](https://www.interactivebrokers.com/campus/ibkr-quant-news/the-future-of-backtesting-a-deep-dive-into-walk-forward-analysis/) -- MEDIUM confidence
- [QuantInsti -- Walk-Forward Optimization Guide](https://blog.quantinsti.com/walk-forward-optimization-introduction/) -- MEDIUM confidence
- [AlgoXpert -- IS-WFA-OOS Protocol for Mitigating Overfitting (arxiv)](https://arxiv.org/html/2603.09219) -- MEDIUM confidence
- [Surmount -- Walk-Forward vs Backtesting Pros/Cons](https://surmount.ai/blogs/walk-forward-analysis-vs-backtesting-pros-cons-best-practices) -- MEDIUM confidence

### AFINN Sentiment
- [afinn-165-financialmarketnews npm](https://www.npmjs.com/package/afinn-165-financialmarketnews) -- HIGH confidence (official npm)
- [GitHub -- theryan722/afinn-165-financialmarketnews](https://github.com/theryan722/afinn-165-financialmarketnews) -- HIGH confidence
- [sentiment npm package (AFINN-based)](https://www.npmjs.com/package/sentiment) -- HIGH confidence (official npm)

### Parameter Optimization
- [PredictNow.ai -- Optimizing Strategies Without Overfitting](https://predictnow-ai.medium.com/optimizing-trading-strategies-without-overfitting-365fbf1dc5fe) -- MEDIUM confidence
- [Medium -- CCV for Trading Strategy Optimization](https://medium.com/@alexdemachev/finding-optimal-hyperparameters-for-a-trading-strategy-with-combinatorial-cross-validation-3fd241d613fc) -- MEDIUM confidence
- [Adventuresofgreg -- 10 Best Practices for Strategy Optimization](https://adventuresofgreg.com/blog/2025/12/19/best-practices-trading-strategy-optimization/) -- MEDIUM confidence

### Trailing Stops & Position Sizing
- [StockCharts -- Chandelier Exit](https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-overlays/chandelier-exit) -- HIGH confidence (authoritative reference)
- [StockCharts -- ATR Trailing Stops](https://chartschool.stockcharts.com/table-of-contents/technical-indicators-and-overlays/technical-indicators/atr-trailing-stops) -- HIGH confidence
- [LuxAlgo -- 5 ATR Stop-Loss Strategies](https://www.luxalgo.com/blog/5-atr-stop-loss-strategies-for-risk-control/) -- MEDIUM confidence

### Market Breadth / Regime
- [MarketInOut -- % Above 200MA for S&P 500](https://www.marketinout.com/chart/market.php?breadth=above-sma-200) -- HIGH confidence (data source)
- [Charles Schwab -- Using Breadth to Track Trend Strength](https://www.schwab.com/learn/story/breadth-check-strength-and-weakness-trend-tracker) -- HIGH confidence
- [StockCharts -- Advance-Decline Line](https://chartschool.stockcharts.com/table-of-contents/market-indicators/advance-decline-line) -- HIGH confidence

### FCF Yield & Valuation
- [Quant Investing -- Mastering FCF Yield](https://www.quant-investing.com/blog/mastering-the-art-of-value-investing-fcf-yield) -- MEDIUM confidence
- [BeatingTheTide -- FCF Yield Guide](https://www.beatingthetide.com/p/free-cash-flow-yield-stock-investing-guide) -- MEDIUM confidence
- [Quant Investing -- Top FCF Yield Stocks 2025](https://www.quant-investing.com/blog/top-free-cash-flow-yield-stocks-for-2025) -- MEDIUM confidence

### Risk Management
- [Tradetron -- 7 Risk Management Techniques for Algo Traders](https://tradetron.tech/blog/reducing-drawdown-7-risk-management-techniques-for-algo-traders) -- MEDIUM confidence
- [Quantfish -- Reducing Position Sizing During Drawdowns](https://quant.fish/wiki/reducing-position-sizing-during-drawdowns/) -- MEDIUM confidence
- [Edgeful -- Position Sizing Complete Framework 2025](https://www.edgeful.com/blog/posts/position-sizing-in-trading) -- MEDIUM confidence

### Logging & Alerting
- [SigNoz -- Pino Logger Complete Guide 2026](https://signoz.io/guides/pino-logger/) -- MEDIUM confidence
- [Better Stack -- Pino Setup Guide](https://betterstack.com/community/guides/logging/how-to-install-setup-and-use-pino-to-log-node-js-applications/) -- MEDIUM confidence
- [Telegram Bot API (official)](https://core.telegram.org/bots/api) -- HIGH confidence
- [InventiveHQ -- Discord Webhooks Guide 2025](https://inventivehq.com/blog/discord-webhooks-guide) -- MEDIUM confidence
- [GitHub -- yagop/node-telegram-bot-api](https://github.com/yagop/node-telegram-bot-api) -- HIGH confidence
