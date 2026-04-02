# Project Research Summary

**Project:** Opus Trading System v2.0 "Smarter Trading Engine"
**Domain:** Quantitative trading system — live equity swing trading with AI decision engine
**Researched:** 2026-03-16
**Confidence:** HIGH

## Executive Summary

Opus Trading v2.0 is an enhancement of a live, production trading system managing 45k EUR across 148 equities with a 3-5 trade/month swing-trading cadence. The v1.1 system is already shipped with 519 tests, 8 modules, JSON state persistence, and a human-in-the-loop execution model. v2.0 adds the validation backbone (walk-forward backtesting with portfolio simulation), smarter signal quality (NLP sentiment, improved fundamentals, better regime detection), dynamic risk management (trailing stops, volatility sizing, consecutive-loss protection), and operator awareness (Discord/Telegram alerts). All additions are designed as new files over the existing stable modules — zero breaking changes to the current 519 tests or 18 CLI commands.

The recommended approach is strict phase sequencing driven by feature dependencies: the backtest infrastructure (portfolio simulator and walk-forward engine) must come first because it is the validation mechanism for every downstream optimization. All scoring improvements (AFINN NLP, FCF yield, sector-adjusted P/E, breadth regime) must stabilize before parameter weight optimization is attempted. The dependency graph from FEATURES.md and ARCHITECTURE.md both converge on this ordering, with one parallelism opportunity: scoring improvements (Phases 3-5) are mutually independent and can be developed simultaneously if bandwidth allows.

The dominant risk in v2.0 is deploying changes to a live system without proper validation. Three specific capital-threatening pitfalls must be prevented before any parameter change touches live trading: look-ahead bias in walk-forward windows (the most documented pitfall in quant finance, easy to introduce given the existing codebase structure), parameter overfitting on insufficient trade history (~100 trades vs. 200+ signals needed for valid optimization), and NLP sentiment calibration mismatch with the existing composite weighting. All three are addressed by the phase order below combined with a critical meta-mitigation: feature flags per phase in config.json with a preserved v1.1 known-good baseline restorable in 30 seconds.

## Key Findings

### Recommended Stack

The baseline stack (TypeScript + tsx, yahoo-finance2, zod, commander, write-file-atomic, vitest) is unchanged. v2.0 adds only 3 new production npm packages totaling ~500KB installed: `afinn-165` and `afinn-165-financialmarketnews` for NLP sentiment (ESM-native, TypeScript-typed, 3500+ financially-aware words with valence scores), and `pino` v10.3.1 for structured JSON logging (5x faster than Winston, built-in TS types since v9, async I/O). One dev dependency: `pino-pretty` for human-readable terminal output.

Critically, 6 of the 7 major v2.0 features require ZERO new npm packages: walk-forward backtesting (extend existing engine), portfolio simulation (array math on existing NAV patterns), parameter sweep (nested loops over existing scoring functions), trailing stops (ATR arithmetic over the already-computed `computeATR()`), VIX-based position sizing (single multiplier formula), and Discord/Telegram alerting (Node.js built-in `fetch()`). The minimal dependency footprint preserves auditability and eliminates maintenance risk.

**Core new technologies:**

- `afinn-165` + `afinn-165-financialmarketnews`: Replace 44-word keyword lists with 3500+ word valence-scored lexicon — financially-aware, TypeScript-typed, zero runtime dependencies
- `pino` v10.3.1: Structured JSON logging replacing scattered console.log — 5x faster than Winston, built-in TS types, child loggers per module
- `pino-pretty` (dev only): Human-readable colorized output during development — never in production path

### Expected Features

**Must have (table stakes):**

- Walk-Forward Analysis (IS/OOS validation) — without it, all backtest results and parameter choices are suspect due to overfitting risk; every institutional quant system uses WFA; WFE (OOS Sharpe / IS Sharpe) > 0.5 indicates a robust strategy
- Trailing Stops (ATR Chandelier Exit) — fixed stops leave profits on the table in trending trades; Chandelier Exit (HighestHigh(22) - ATR(14) * 3.0) is the 30+ year standard for swing trading; activates after position moves 1xATR in profit
- Consecutive Loss Risk Reduction — capital preservation during drawdown streaks; after 3 consecutive losses reduce size 50%, after 5 halt new entries 48h; resets on first winning trade
- Structured Logging (Pino) — current system has zero logging infrastructure; impossible to debug post-session or audit decision paths; Pino is the fastest Node.js JSON logger with native TS types
- Discord/Telegram Alerting — 3x/day session cadence creates dangerous blind spots; operator needs stop-loss proximity and circuit breaker notifications between sessions; Discord webhooks are zero-dependency single HTTP POST

**Should have (differentiators):**

- AFINN NLP Sentiment with Temporal Decay + Source Weighting — current 44-word binary system misses nuance; AFINN provides graded valence scores (-5 to +5) with event-type-aware decay (earnings: 10-day half-life, general news: 2-day) and source credibility weighting (Reuters 1.5x, unknown sources 0.5x)
- Scoring Weight Optimization via Parameter Sweep — current weights are hand-tuned; grid sweep (0.05 step, 3 free parameters) against WFA OOS Sharpe finds data-driven optimal weights; output is advisory only — no auto-write to config
- VIX-Based Volatility Position Sizing — `adjustedSize = baseSize * (20 / clamp(VIX, 12, 40))`; adapts positions to market conditions without requiring regime reclassification; single multiplier on existing function
- Regime Breadth Ratio Replacement + Asymmetric Hysteresis — replaces noisy RSP/SPY ratio with advance-decline breadth (% of universe above prior close); asymmetric confirmation: downgrade in 2 days (protect capital fast), upgrade in 3 days
- FCF Yield + Sector-Adjusted P/E Thresholds — FCF Yield (FCF/Enterprise Value) is research's 2nd best valuation factor at 16.6% avg return; absolute P/E thresholds systematically penalize Tech (median ~30x) and reward Energy (median ~12x)
- Pattern Calibration via Backtest — validates 5 technical patterns empirically via WFA; requires win rate > 55% at 10d horizon or pattern is tightened/removed

**Defer to v2.1+:**

- ML model training (neural nets, random forests, XGBoost) — only ~20 trades; need 200+ labeled samples to avoid memorizing noise
- Earnings surprise factor — requires paid API for analyst consensus EPS; free tiers unreliable
- Genetic algorithm optimization — unnecessary for 4 weight parameters; exhaustive grid search is transparent, reproducible, and sufficient
- Intraday pattern detection / sub-daily bars — noise at 5-30 day holding periods; expensive data sources
- Automated trade execution — deliberate human-in-the-loop design decision; Scalable Capital has no public API

### Architecture Approach

v2.0 follows the established pattern of new files over modified files. Every new feature is a new file in its existing module directory. Modifications to existing files are minimal and backward-compatible: optional parameter overrides for injectable thresholds, additive new rules in the risk engine, config sections with `.default({})` ensuring zero breaking changes. The pure-function composition pattern is preserved throughout the backtest pipeline — simulator, walk-forward, and optimizer all take data in and return frozen results with no I/O. Alerting is a new cross-cutting module (`src/alerting/`) designed as best-effort-never-throw; webhook failures can never block trading operations.

**Major new components:**

1. `backtest/simulator.ts` (NEW) — virtual portfolio P&L from DailySignal[]; produces SimResult with equity curve, win rate, Sharpe, max drawdown; no I/O, pure function
2. `backtest/walk-forward.ts` (NEW) — rolling train/test window splitting (504 train days / 63 test days); aggregates OOS results; computes WFE robustness ratio
3. `backtest/optimizer.ts` (NEW) — grid search over weight combinations; selects best OOS Sharpe; outputs report for human review only, never auto-writes config
4. `analysis/sentiment-nlp.ts` (NEW) — AFINN-165 scoring with trading-day temporal decay, source weighting, financial override dictionary; keeps `SentimentResult` interface identical
5. `portfolio/trailing-stop.ts` (NEW) — per-position high-water-mark tracking; Chandelier Exit; evaluated at close only; persisted to `state/trailing-stops.json`
6. `src/alerting/` (NEW MODULE) — Discord/Telegram webhook sender; message queue with retry; fallback to `state/URGENT-ALERTS.md`; Pino on stderr only
7. Modified files (minimal): `regime.ts` (asymmetric hysteresis), `fundamental.ts` (FCF yield + sector P/E), `technical.ts` (injectable thresholds), `risk.ts` (trailing stop as rule #9)

### Critical Pitfalls

1. **Look-ahead bias in walk-forward windows** — The engine currently computes indicators from the full OHLCV array; a single off-by-one in date alignment when slicing per window introduces future information, making the entire validation worthless. Prevention: strict data fence (pass `ohlcv.slice(0, windowEnd)`, never the full array), assertion that last bar date equals window boundary, canary test on synthetic data with known P&L verified to the penny.

2. **Parameter overfitting on insufficient trade history** — System has ~100 completed trades; optimizing 10+ parameters against 100 outcomes finds noise, not signal. Prevention: limit sweep to 3 free parameters only (composite weights, not individual pattern thresholds), require 200+ signals (not executed trades) in optimization window, apply Deflated Sharpe Ratio to account for multiple testing, require parameter stability across adjacent WF windows (< 15% shift), never deploy optimized params without 30-day paper-trade buffer.

3. **NLP sentiment breaks composite calibration** — AFINN produces a different score distribution than current keyword counting; swapping without recalibration makes sentiment either too hot or too cold in the composite. Prevention: run both systems in parallel for 30 days logging both scores, create financial override dictionary (volatile→0, beat→+3, downgrade→-4), normalize AFINN output to match existing [-100, +100] distribution before passing to `normalizeSentiment()`.

4. **New risk rules loosening existing constraints** — Trailing stops and vol-sizing interact with the 8-rule risk engine; vol-sizing could allow a 20% position if ATR is low, silently overriding the 15% cap. Prevention: new rules can only TIGHTEN (Math.min of limits, not Math.max), trailing stop P&L categorized separately from monthly-loss circuit breaker calculation, regression snapshot of current 8-rule behavior before any additions.

5. **Deploying all phases to live trading without rollback plan** — If v2.0 degrades performance, no way to isolate the cause. Prevention (meta-pitfall): feature flags per phase in config.json (default: disabled), shadow-mode scoring logging v1 and v2 scores in parallel, version the composite formula, keep v1.1 config as known-good baseline restorable in 30 seconds. This is the single most important mitigation across all phases and must be implemented in Phase 1 before any other work.

## Implications for Roadmap

Based on the dependency graph synthesized from FEATURES.md, ARCHITECTURE.md, and PITFALLS.md, an 8-phase structure is recommended:

### Phase 1: Foundation + Backtest Infrastructure

**Rationale:** The portfolio simulator and walk-forward engine are the validation backbone for every downstream optimization. No parameter change should touch live trading until WFA is proven. Feature flags, Pino logging, and FMP API budget protection are zero-risk foundational work with no dependencies. The golden path integration test created here validates all subsequent phases.

**Delivers:** `backtest/simulator.ts`, `backtest/walk-forward.ts`, Pino logger (`src/utils/logger.ts`), feature flags in config.json, FMP API call counter with 240-call hard stop, golden path integration test

**Addresses:** Walk-Forward Analysis (table stakes), Structured Logging (table stakes)

**Avoids:** Look-ahead bias (Pitfall 1), FMP budget exhaustion (Pitfall 7), no-rollback-plan meta-pitfall

**Research flag:** Walk-forward window implementation is high-stakes; canary test design with synthetic known-P&L data requires careful specification during planning

### Phase 2: Pattern Calibration

**Rationale:** Validate and calibrate the 5 existing technical patterns empirically before parameter optimization. Pattern changes affect technical scores, which affect the optimal composite weight ratios; calibration must precede optimization. Also makes thresholds injectable via optional parameter overrides, enabling the optimizer in Phase 6 to sweep pattern parameters without breaking existing callers.

**Delivers:** Per-pattern win rate analysis via WFA, injectable threshold overrides in `technical.ts` (backward-compatible optional params), calibrated or removed patterns based on OOS win rate threshold

**Addresses:** Pattern Calibration (differentiator), prerequisite for Scoring Weight Optimization

**Avoids:** Optimizing composite weights against miscalibrated pattern thresholds (compound overfitting risk)

**Research flag:** Statistical significance thresholds for small-sample win rates need verification — what minimum signal count makes a win rate actionable? Flag patterns with < 100 signals as "insufficient data"

### Phase 3: Scoring Improvements — Sentiment

**Rationale:** Independent of the backtest pipeline; can develop in parallel with Phase 2 if bandwidth allows. Must stabilize before parameter weight optimization in Phase 6. The AFINN swap has a contained blast radius: `SentimentResult` interface is preserved identically, so no downstream consumers break.

**Delivers:** `analysis/sentiment-nlp.ts`, trading-day temporal decay calendar, source weighting (Reuters/Bloomberg 1.5x, unknown 0.5x), financial override dictionary (30+ domain corrections), parallel logging of old vs new scores for 30-day calibration validation

**Uses:** `afinn-165`, `afinn-165-financialmarketnews`

**Avoids:** AFINN financial domain mismatch (Pitfall 4), temporal decay weekend/holiday edge cases (Pitfall 9)

**Research flag:** Standard patterns — no additional research needed; package integration is well-documented and the temporal decay formula is mathematically straightforward

### Phase 4: Scoring Improvements — Fundamentals + Regime

**Rationale:** Independent of Phases 2-3; can be developed in parallel. Must stabilize before Phase 6 re-optimizes weights against updated scoring inputs. FCF yield requires EV data availability validation (FMP free tier may provide only marketCap; see Gaps section). Breadth ratio replacement requires `^SPXA200R` Yahoo Finance availability validation.

**Delivers:** FCF yield added to `computeValuationScore()` in `fundamental.ts`, sector-adjusted P/E thresholds (z-score vs sector median), asymmetric hysteresis in `regime.ts` (downgrade 2 days, upgrade 3 days), breadth source replacement or fallback to universe advance-decline

**Addresses:** FCF Yield (differentiator), Sector P/E Adjustment (differentiator), Regime Breadth Replacement (differentiator)

**Avoids:** Regime oscillation during transitions (Pitfall 6), FCF NaN for negative-FCF companies (use `isFinite()` guard)

**Research flag:** Validate `^SPXA200R` Yahoo Finance availability and FMP EV data availability before committing to implementation path; have fallbacks ready

### Phase 5: Risk Engine Upgrades — Trailing Stops + Vol Sizing

**Rationale:** Independent of Phases 2-4; can develop in parallel. Requires Phase 1 backtest data to validate trailing stops against fixed stops before deployment. ATR multiplier minimum 2.0 is mandatory for European-hours gap risk (gettex/xetra spreads wider than US-sourced ATR). Trailing stop exit logic changes the P&L profile that Phase 6 optimization will calibrate against.

**Delivers:** `portfolio/trailing-stop.ts` (Chandelier Exit, close-only evaluation), VIX position sizing multiplier in `computePositionSize()`, consecutive-loss counter on trade history, risk rule regression snapshot (existing 8-rule behavior preserved by contract)

**Addresses:** Trailing Stops (table stakes), VIX Vol Sizing (differentiator), Consecutive Loss Check (table stakes)

**Avoids:** Trailing stop whipsaw in European hours (Pitfall 5), risk rule interactions loosening constraints (Pitfall 3)

**Research flag:** Standard patterns — Chandelier Exit is extensively documented; ATR already computed; validate with backtest comparison (trailing vs fixed) before enabling via feature flag

### Phase 6: Parameter Optimizer

**Rationale:** Requires all of Phases 1-5 to be stable and feature-flagged on. Grid sweep over composite weights (3 free parameters, 0.05 step, ~1000 combinations). Output is advisory only — a report with recommended params, sensitivity surface, and overfitting warning if IS Sharpe > 2x OOS Sharpe. Human reviews and manually updates config.json.

**Delivers:** `backtest/optimizer.ts`, sensitivity surface visualization in text report, Deflated Sharpe Ratio computation, parameter stability check across adjacent WF windows, overfitting flag

**Addresses:** Scoring Weight Optimization (differentiator)

**Avoids:** Parameter overfitting on small sample (Pitfall 2), optimizer auto-writing to config (Architecture anti-pattern 4)

**Research flag:** Deflated Sharpe Ratio formula and correct "number of independent tests" for multiple-testing correction need verification against primary quant finance sources

### Phase 7: Integration Validation + Shadow Mode

**Rationale:** With Phases 1-6 complete, validate the full pipeline end-to-end before enabling feature flags in production. Shadow-mode scoring (v1 vs v2 side-by-side for 2 weeks) provides empirical evidence that v2.0 scores correlate better with subsequent 5-day returns. This phase is a safety gate, not optional.

**Delivers:** Golden path integration test passing across all phase feature flags, composite score distribution snapshot comparison (mean, std, p25/50/75 must not shift > 10%), CLI backward compatibility verification for all 18 existing commands, feature flag enablement schedule

**Avoids:** Integration cascade failures (Pitfall 10), score distribution shifts breaking live trading calibration

### Phase 8: Alerting + Monitoring

**Rationale:** Final phase — depends on Pino (Phase 1) and all scoring/risk features (Phases 2-7) being stable so that alert triggers are accurate. Alerting must never block trading operations.

**Delivers:** `src/alerting/` module (Discord webhook with retry queue, Telegram as optional add-on), message batching to avoid rate limits (30 req/min Discord cap), fallback to `state/URGENT-ALERTS.md` for critical alerts after 3 failed retries, Pino explicitly routed to stderr (never stdout), `alert-test` CLI command

**Addresses:** Discord/Telegram Alerting (table stakes)

**Avoids:** Webhook silent failures during rate limit spikes (Pitfall 11), Pino polluting stdout or JSON state files (Pitfall 12)

**Research flag:** Standard patterns — webhook APIs are extensively documented; no additional research needed

### Phase Ordering Rationale

- Phases 1 → 6 are sequentially dependent: WFA must exist before any optimization, scoring changes must stabilize before weight optimization, exit logic must stabilize before calibration is meaningful
- Phases 3, 4, and 5 are mutually independent and can be developed in parallel if two developers or parallel sessions are available — all three must complete before Phase 6
- Phase 7 is an explicit integration safety gate for a live trading system, not a formality
- Phase 8 is genuinely last: alerting on inaccurate signals is worse than no alerting; accuracy must be validated first
- The meta-pitfall (no rollback plan) is addressed in Phase 1 via feature flags, not deferred to Phase 7

### Research Flags

Phases needing deeper research during planning:

- **Phase 1 (Walk-Forward Engine):** Canary test design with synthetic known-P&L data requires careful specification; look-ahead bias prevention patterns need explicit validation
- **Phase 2 (Pattern Calibration):** Minimum signal count for statistically valid win rates at small sample sizes needs quantitative finance verification
- **Phase 4 (Fundamentals + Regime):** Data source availability must be validated before implementation — `^SPXA200R` on Yahoo Finance free tier, EV data on FMP free tier
- **Phase 6 (Parameter Optimizer):** Deflated Sharpe Ratio implementation for multiple-testing correction needs primary source verification

Phases with standard patterns (skip research-phase):

- **Phase 3 (Sentiment):** AFINN package integration is well-documented; temporal decay formula is standard
- **Phase 5 (Trailing Stops):** Chandelier Exit is a 30+ year old technique with extensive documentation; ATR already in codebase
- **Phase 7 (Integration Validation):** Standard integration testing patterns; no novel techniques
- **Phase 8 (Alerting):** Discord webhooks and Telegram Bot API are extensively documented; HTTP POST patterns are standard

## Confidence Assessment

| Area | Confidence | Notes |
| --- | --- | --- |
| Stack | HIGH | Minimal additions (3 packages), all verified on npm with stable release histories; 6 of 7 feature areas confirmed zero new dependencies |
| Features | HIGH | Feature dependencies mapped explicitly with topological ordering; table stakes vs differentiators clearly separated with concrete rationale; anti-features justified |
| Architecture | HIGH | Based on deep codebase analysis of all 9 modules and existing integration patterns; integration plans specify exact files, interfaces, and backward-compatibility guarantees |
| Pitfalls | HIGH | Critical pitfalls are specific to this codebase's structure (not generic warnings); prevention strategies are concrete, testable, and phase-assigned |

**Overall confidence:** HIGH

### Gaps to Address

- **`^SPXA200R` availability via Yahoo Finance free tier** — FEATURES.md rates breadth ratio replacement MEDIUM confidence. If Yahoo Finance does not expose this symbol, Phase 4 falls back to computing advance-decline from the 148-ticker universe in `universe.json`. Validate before Phase 4 planning begins; have the fallback implementation designed.

- **FMP Enterprise Value data for FCF Yield** — FCF Yield (FCF / Enterprise Value) is preferable to FCF / MarketCap, but EV data requires debt figures that FMP free tier may not provide. FCF/MarketCap is an acceptable proxy. Validate FMP free tier key metrics response schema in Phase 4 planning.

- **Walk-forward data coverage per ticker** — The recommended 504-day training window requires 2 years of quality OHLCV. The Yahoo Finance history cache was built during v1.1. Verify actual cache coverage per ticker at Phase 1 start; tickers with insufficient history should be excluded from WFA rather than using shorter windows that reduce statistical validity.

- **Pattern signal count for calibration** — FEATURES.md and PITFALLS.md both flag that 5 patterns over ~1 year of data may generate fewer than 200 signals per pattern. Some patterns may simply lack sufficient signal history for valid calibration. Mitigation: use daily screener signal count (not executed trades), flag patterns with < 100 signals as "insufficient data, calibration deferred", and set minimum threshold as a config value.

## Sources

### Primary (HIGH confidence)

- afinn-165 npm (v2.0.2) — ESM-native, TypeScript-typed AFINN-165 wordlist
- afinn-165-financialmarketnews npm (v3.0.0) — +170 financial domain terms with valence scores
- Pino npm (v10.3.1) — structured logging, built-in TS types since v9
- StockCharts — Chandelier Exit and ATR Trailing Stops — authoritative technical analysis reference
- Telegram Bot API (official docs) — sendMessage endpoint
- Discord Rate Limits (official developer docs) — 30 req/min per webhook URL
- Quant Investing — FCF Yield as valuation factor (16.6% avg return, 2nd best factor ranking)

### Secondary (MEDIUM confidence)

- QuantInsti — Walk-Forward Optimization methodology and IS/OOS window sizing
- PredictNow.ai — Optimizing trading strategies without overfitting; Deflated Sharpe Ratio
- Interactive Brokers — Walk-Forward Analysis deep dive with practical examples
- SigNoz/Better Stack — Pino setup patterns and child logger usage
- LuxAlgo — ATR stop-loss strategies and multiplier recommendations for swing trading
- Charles Schwab — Breadth as trend strength indicator (% above SMA200 thresholds)
- Adventuresofgreg.com — 10 best practices for strategy optimization

### Tertiary (LOW confidence)

- AlgoXpert (arxiv) — IS-WFA-OOS protocol for mitigating overfitting; needs primary source verification for Deflated Sharpe calculation
- PyQuant News — Walk-forward analysis practical implementation (Python-focused, patterns need TypeScript adaptation)

---
*Research completed: 2026-03-16*
*Ready for roadmap: yes*
