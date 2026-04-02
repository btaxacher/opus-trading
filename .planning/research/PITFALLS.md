# Domain Pitfalls

**Domain:** Adding walk-forward backtesting, NLP sentiment, parameter optimization, trailing stops, and alerting to a LIVE trading system
**Researched:** 2026-03-16
**Context:** Opus Trading v2.0 — real money (45k EUR), 9-rule risk engine, 8 modules, TypeScript, JSON state on disk

---

## Critical Pitfalls

Mistakes that cause capital loss, corrupted state, or require major rewrites.

### Pitfall 1: Walk-Forward Look-Ahead Bias in a System That Already Has Live Trades

**What goes wrong:** The backtest engine (src/backtest/engine.ts) currently uses `analyzeTechnical()` which computes indicators from the full OHLCV array. When extending to walk-forward with portfolio simulation, it is easy to accidentally pass the full price series instead of slicing to the walk-forward window boundary. A single look-ahead leak (e.g., using tomorrow's close for today's signal, or using the full SMA200 series instead of the in-window slice) makes the entire walk-forward validation worthless. Since the system is live with real capital, trusting contaminated backtest results leads directly to deploying bad parameters on real money.

**Why it happens:** The existing `computeHistoricalRegimeScores()` already computes SMA200 over the full series and then indexes into it. Walk-forward requires re-slicing per window. The temptation is to compute indicators once globally and index, but any off-by-one in the date alignment introduces future information.

**Consequences:** Falsely validated parameters deployed to live trading. Overfitted strategies that worked in backtest but lose money in production. Confidence in the system erodes after losses, leading to manual overrides that break the systematic approach.

**Prevention:**
1. Strict data fence: walk-forward engine receives `ohlcv.slice(0, windowEnd)` — NEVER the full array. Assert that the last bar date equals the window end date.
2. Indicator functions must accept a slice, not an index into a pre-computed global array.
3. Write a "canary test": run walk-forward on a known pattern (e.g., buy every Monday, sell every Friday). Verify P&L matches manual calculation to the penny.
4. Add a `__DEBUG_LAST_BAR_DATE` field to every signal. In tests, assert it never exceeds the walk-forward window boundary.

**Detection:** If walk-forward Sharpe ratio is dramatically higher (>2x) than out-of-sample forward performance on the same period, look-ahead bias is almost certain.

**Phase:** Phase 1 (Backtest Engine). Must be validated before any parameter optimization in Phase 5.

**Confidence:** HIGH — this is the most documented pitfall in quantitative finance and the existing codebase structure makes it easy to introduce.

---

### Pitfall 2: Parameter Optimization Overfitting — The Curse of Too Few Trades

**What goes wrong:** The system targets 3-5 trades/month. Even with 2 years of history, that is only 60-120 trades. Optimizing composite weights (currently Tech 0.35, Fund 0.30, Sent 0.10, Regime 0.25) plus 5 pattern thresholds (PATTERN_THRESHOLDS in technical.ts) across 10+ parameters on 60-120 trades will find "optimal" parameters that are pure noise. The curse of dimensionality means with 10 parameters, each having 5 candidate values, you are searching 5^10 = ~10M combinations against ~100 trade outcomes.

**Why it happens:** The parameter sweep "works" in-sample. The walk-forward out-of-sample looks acceptable because the windows overlap and the small sample size means variance is huge. The developer sees a Sharpe of 1.5 in the sweep results and deploys it.

**Consequences:** Live performance degrades within weeks. Worse: frequent re-optimization creates a "strategy roulette" cycle where parameters change every month, preventing the system from building a meaningful track record.

**Prevention:**
1. **Limit parameter space to 3-4 dimensions max.** Only sweep composite weights (4 values, constrained to sum to 1.0 = 3 free parameters) and GO threshold. Do NOT sweep individual pattern thresholds — those should be set from market microstructure knowledge, not optimization.
2. **Minimum 200 trades in the optimization window.** If the backtest does not generate 200+ signals, the window is too short for optimization. Use the screener's daily signal count (not just executed trades) as the sample.
3. **Require parameter stability:** if optimal weights shift by more than 15% between adjacent walk-forward windows, the optimization is fitting noise. Flag it and keep current live parameters.
4. **Use the Deflated Sharpe Ratio** to account for multiple testing. A raw Sharpe of 1.5 after testing 1000 parameter combinations is equivalent to a Deflated Sharpe of ~0.3.
5. **Never deploy optimized parameters to live without a 30-day paper-trade buffer** comparing optimized vs. current parameters side-by-side.

**Detection:** Out-of-sample Sharpe ratio less than 50% of in-sample Sharpe ratio is a strong signal of overfitting.

**Phase:** Phase 5 (Scoring Weight Optimization). Must follow Phase 1 (walk-forward engine) and Phase 2 (pattern calibration).

**Confidence:** HIGH — well-documented in academic literature. The specific constraint of 3-5 trades/month makes this system especially vulnerable.

---

### Pitfall 3: Breaking Existing Risk Rules When Adding New Ones

**What goes wrong:** Adding trailing stops (Phase 7) and consecutive-loss checks interacts with the existing 8-rule risk engine in non-obvious ways. Example: a trailing stop triggers an exit, which records a loss in the journal, which pushes the monthly loss past 5%, which triggers the circuit breaker halt. But the trailing stop exit was a GOOD exit (protecting profits), not a signal of systemic distress. The circuit breaker fires inappropriately.

Another example: vol-sizing (new) computes a smaller position than maxPositionPct (existing). If they are checked independently and the larger one is used, the vol-sizing is silently overridden. If the smaller one is used, the system is correct but the behavior is surprising.

**Why it happens:** The current `checkAllRiskLimits()` in risk.ts returns a flat array of results. There is no concept of rule interaction or priority. New rules are appended to the array without considering how they compose with existing rules.

**Consequences:** Circuit breakers fire on trailing stop exits (capital is idle when it should be deployed). Or worse: new rules silently loosen existing constraints (vol-sizing allows a 20% position because ATR is low, overriding the 15% maxPositionPct hard cap).

**Prevention:**
1. **New rules can only TIGHTEN, never loosen.** Codify this as: `effectiveLimit = Math.min(existingLimit, newLimit)`. Write a test that asserts this for every rule pair.
2. **Trailing stop P&L must be categorized separately** in the monthly loss calculation. A trailing stop exit that locks in profit should not count toward the monthly loss limit. Add a `exitReason: 'trailing-stop' | 'manual' | 'stop-loss'` field to trade records.
3. **Rule interaction matrix:** Before adding any rule, document which existing rules it interacts with. Test all interaction scenarios explicitly.
4. **Regression test suite for risk engine:** Snapshot the current 8-rule behavior with known inputs. After adding new rules, the old 8 rules must produce IDENTICAL results for the same inputs.

**Detection:** Risk check results change for existing test fixtures after adding new rules.

**Phase:** Phase 7 (Risk Engine Upgrade). But the regression test suite should be created in Phase 1 as a safety net.

**Confidence:** HIGH — this is specific to the existing codebase structure (flat array, no rule priority).

---

### Pitfall 4: NLP Sentiment Upgrade Breaks the Scoring Calibration

**What goes wrong:** The current sentiment module uses keyword counting (POSITIVE_KEYWORDS, NEGATIVE_KEYWORDS in sentiment.ts) producing scores in [-100, +100] that are then normalized to [0, 100] by `normalizeSentiment()` in scoring.ts. Replacing this with AFINN NLP changes the score distribution fundamentally. AFINN scores are per-word (-5 to +5), and aggregated scores have a different mean, variance, and range than keyword counting. The composite score calibration (weights: Tech 0.35, Fund 0.30, Sent 0.10, Regime 0.25) was tuned with the old distribution. Swapping the underlying scoring without recalibrating the weights makes the sentiment contribution either too hot or too cold.

**Why it happens:** AFINN is a general-purpose lexicon developed for tweets. Financial language has domain-specific semantics: "casualty" in "property/casualty insurance" is neutral, not negative. "Volatile" is descriptive in finance but scores negative in AFINN. "Beat" (as in "beat estimates") scores positive correctly, but "miss" (as in "miss expectations") may not be in the AFINN lexicon at all.

**Consequences:** Sentiment score no longer correlates with actual market-moving news. False positives (bullish sentiment on neutral news) and false negatives (missing genuine negative events). Since sentiment is only 10% of composite, the damage is contained but still leads to bad trade recommendations at the margin.

**Prevention:**
1. **Run both systems in parallel for 30 days.** Log old keyword score and new AFINN score side-by-side. Compare correlation with subsequent 5-day price moves.
2. **Create a financial override dictionary** that adjusts AFINN scores for finance-specific terms: "volatile" -> 0, "casualty" -> 0, "beat" -> +3, "miss" (in earnings context) -> -3, "guidance" -> 0, "downgrade" -> -4, "upgrade" -> +4.
3. **Normalize AFINN output to match the existing [-100, +100] distribution** before passing to `normalizeSentiment()`. Do NOT change the normalization function — change the input to match.
4. **Add temporal decay** carefully: a 7-day-old headline should not have the same weight as today's. But decay must not zero out earnings announcements that have lasting effects. Use event-type-aware decay: earnings news decays slower (14-day half-life) than general news (3-day half-life).
5. **Keep the entry veto mechanism** (computeEntryVeto) based on material events, not AFINN scores. AFINN should only affect the numerical score, not the veto logic.

**Detection:** After deployment, if sentiment score shows less than 0.1 correlation with 5-day forward returns, the NLP upgrade added no value.

**Phase:** Phase 3 (Sentiment Upgrade). Should be validated with Phase 1's walk-forward engine before going live.

**Confidence:** HIGH — AFINN's limitations in financial domain are well-documented. The Loughran-McDonald lexicon would be better but is designed for SEC filings, not news headlines.

---

### Pitfall 5: Trailing Stop Whipsaw in Low-Liquidity European Hours

**What goes wrong:** The system trades on Scalable Capital (gettex/xetra). European hours have lower liquidity than US hours, causing wider intraday spreads and larger gap opens. A trailing stop set at 1.5 ATR (computed from US market data via Yahoo Finance) may be too tight for the actual execution environment where fills happen at gettex prices. The ATR reflects US-session volatility; European pre/post-market can gap through the stop level without triggering at the expected price.

**Why it happens:** Yahoo Finance OHLCV data reflects US market hours. The system uses this to compute ATR and set trailing stops. But actual execution happens on gettex, where spreads can be 0.5-1% wider on less liquid names, and gap opens are common.

**Consequences:** Whipsaw: position is stopped out at the European open gap, then price recovers during US hours. The system locks in a loss that would have been a win with a wider stop. Over time, trailing stops systematically underperform fixed stops because they keep getting triggered by European-session noise.

**Prevention:**
1. **ATR multiplier for trailing stops should be at minimum 2.0**, not 1.5. The existing PATTERN_THRESHOLDS use 1.0-2.0 for fixed stops; trailing stops need more room because they follow price up.
2. **Trailing stop evaluation should only happen at the close**, not intraday. Since the system is session-based (not real-time), this is actually the natural behavior. Document this as a constraint: "trailing stops are evaluated at daily close, not intraday."
3. **Add a gap filter:** if today's open is more than 1 ATR below yesterday's close, do NOT trigger the trailing stop immediately. Wait for the close. Gap opens in European hours often recover by US close.
4. **Test trailing stops against the existing fixed stop-loss approach** on historical data before deploying. If trailing stops do not show a statistically significant improvement over fixed stops (>1% better expectancy over 100+ trades), do not deploy them.

**Detection:** If trailing stop exits show worse average P&L than fixed stop exits over the first 50 trades, the implementation has a whipsaw problem.

**Phase:** Phase 7 (Risk Engine Upgrade — Trailing Stop). Requires Phase 1 backtest data for validation.

**Confidence:** MEDIUM — the European-hours gap risk is specific to this system's architecture. General trailing stop literature does not address this.

---

## Moderate Pitfalls

Mistakes that cause degraded performance or significant rework but not capital loss.

### Pitfall 6: Regime Detection False Signals During Market Transitions

**What goes wrong:** The current regime engine uses 3-day confirmation logic (`updateRegimeState()` in regime.ts). During genuine market transitions (e.g., RISK_ON to VOLATILE during a flash crash), the 3-day delay means the system trades for 3 days under the wrong regime with the wrong exposure cap. During a slow transition (TRANSITION_UP to RISK_ON over 2 weeks), the system may oscillate: day 1 RISK_ON, day 2 TRANSITION_UP, day 3 RISK_ON. The pending counter resets to 0 each time it flips back, preventing confirmation even when the trend is clearly upward.

**Why it happens:** The breadth ratio (RSP/SPY) is noisy. The 3-day confirmation was added to prevent whipsaw, but it creates a different problem: delayed response to genuine regime changes and premature resets during oscillation.

**Prevention:**
1. **Hysteresis, not symmetric confirmation.** Downgrade (toward RISK_OFF) should confirm in 2 days. Upgrade (toward RISK_ON) should confirm in 4 days. Capital preservation is more important than capturing upside.
2. **Pending counter should not reset to 0 on a single-day reversion.** If 2 of the last 3 days signal RISK_ON and 1 signals TRANSITION_UP, the RISK_ON pending should count as 2, not reset.
3. **Replace breadth ratio (RSP/SPY) with a more stable signal.** The current `breadthRatio > 0.98` threshold is arbitrary. Consider using the percentage of S&P 500 stocks above their 200-day SMA (breadth data available from Yahoo Finance via `^SPXA200R`).
4. **Test regime changes on historical volatility events:** Feb 2018 VIX spike, Mar 2020 COVID crash, Jun 2022 bear market. Verify the regime engine transitions within 2-3 days of each event.

**Detection:** If regime changes more than 4 times per month, the detection is too sensitive. If it changes less than once per quarter during volatile periods, it is too slow.

**Phase:** Phase 6 (Regime Improvement). Independent of other phases.

**Confidence:** HIGH — the oscillation problem is visible in the current code structure.

---

### Pitfall 7: FMP API Budget Exhaustion During Walk-Forward Backtesting

**What goes wrong:** FMP Free has 250 calls/day. Walk-forward backtesting with fundamental data requires fetching financial statements for each stock in each walk-forward window. With 148 tickers and 12 walk-forward windows per year, that is 1,776 API calls just for one backtest run — 7x the daily budget.

**Why it happens:** The backtest engine currently only uses technical + regime data (no fundamental or sentiment). Extending walk-forward to include fundamental scores requires historical fundamental data. FMP's free tier rate-limits make this impractical without caching.

**Prevention:**
1. **Pre-fetch and cache ALL fundamental data for the entire backtest period in a single session.** 148 tickers * 1 call each = 148 calls. Cache to `data/cache/fundamentals/`. Fundamental data changes quarterly — cache TTL should be 90 days.
2. **Walk-forward engine must use cached data, NEVER make live API calls.** Pass a `FundamentalCache` interface that reads from disk. Throw an error if the cache miss occurs during a backtest.
3. **Reserve at least 100 FMP calls/day for live scoring.** Backtest pre-fetch should run in a separate "data collection" session, not during morning briefing.
4. **Track API usage:** add a counter to `data/fmp.ts` that logs calls per day. Warn at 200, hard-stop at 240 (leaving 10 for emergency live queries).

**Detection:** FMP returns 429 errors during a backtest run. Or morning briefing fails because backtest consumed the daily budget.

**Phase:** Phase 1 (Backtest Engine). Must be solved before Phase 4 (Fundamental Extension) and Phase 5 (Parameter Optimization).

**Confidence:** HIGH — the 250 calls/day constraint is documented in PROJECT.md.

---

### Pitfall 8: State File Corruption During Concurrent CLI Commands

**What goes wrong:** The system uses JSON files on disk (portfolio.json, regime.json, nav-history.json, trade-history.json). Adding alerting (Discord webhooks) introduces a background process that may read state while a CLI command is writing it. Even without alerting, running `score-idea` for multiple tickers in rapid succession can cause concurrent reads of the scorecard cache. `writeFileAtomic` is used for regime.json but `writeJsonFile()` in utils/fs.ts may not be atomic.

**Why it happens:** Node.js is single-threaded but the user might invoke two CLI commands in parallel (one terminal scoring, another recording a trade). With alerting, a webhook handler might fire while a state write is in progress.

**Prevention:**
1. **Verify that `writeJsonFile()` uses atomic writes** (write to temp file, then rename). If it does not, switch to `write-file-atomic` which is already a dependency (used in regime.ts).
2. **Alerting should be read-only.** The webhook/alerting system should NEVER write to state files. It reads portfolio.json, regime.json, etc. and formats a message. Any state mutation goes through the CLI commands only.
3. **Add a file lock or advisory lock** for portfolio.json writes. Since writes are infrequent (3-5 trades/month), a simple `.lock` file with a 5-second timeout is sufficient.
4. **Add Zod validation on every read** (already done for portfolio via `PortfolioStateSchema.parse()`). This catches corrupted JSON early. Ensure all state files have Zod schemas.

**Detection:** Zod parse errors on state file reads. Truncated JSON content in state files.

**Phase:** Phase 8 (Alerting). But the atomic write check should happen in Phase 1 as infrastructure hardening.

**Confidence:** MEDIUM — the risk is low with current usage patterns (single user, serial CLI) but increases with alerting.

---

### Pitfall 9: Temporal Decay Edge Cases in Sentiment Scoring

**What goes wrong:** Adding temporal decay to sentiment (newer headlines weighted higher) creates edge cases. (1) A stock with no recent news gets a sentiment score of 0 instead of "no data" — but 0 normalizes to 50 (neutral) via `normalizeSentiment()`, which actively contributes to the composite as "neutral sentiment confirmed." (2) Earnings announcements from 10 days ago are decayed to near-zero, but the market may still be repricing the information. (3) Weekend/holiday gaps mean a Friday headline has the same age as a Monday headline by Tuesday, despite the Monday one being more actionable.

**Why it happens:** Temporal decay is typically implemented as `weight = exp(-lambda * age_in_days)`. But calendar days do not equal market days. A headline from Friday afternoon has 3 calendar days of decay by Monday morning but 0 market days of new information.

**Prevention:**
1. **Use trading days, not calendar days** for decay. Maintain a simple trading calendar (weekdays minus US holidays). This avoids the weekend decay problem.
2. **Distinguish "no data" from "neutral."** If zero headlines remain after decay filtering, return `null` for sentiment score. The composite scorer should use a 3-factor model (Tech + Fund + Regime) when sentiment is null, not inject a phantom neutral score.
3. **Event-type-aware decay rates:** Earnings surprises (half-life: 10 trading days), analyst upgrades/downgrades (half-life: 5 trading days), general news (half-life: 2 trading days). Material events from `detectMaterialEvents()` should use the earnings rate if type is 'earnings'.
4. **Cap maximum age at 20 trading days.** Headlines older than this are noise.

**Detection:** If sentiment scores cluster around 50 (normalized neutral) for >80% of tickers, the decay is too aggressive or there is insufficient news data.

**Phase:** Phase 3 (Sentiment Upgrade). Closely tied to Pitfall 4 (AFINN calibration).

**Confidence:** MEDIUM — the specific edge cases are system-specific but the general problem is well-documented.

---

### Pitfall 10: Integration Testing Across 8 Interdependent Phases

**What goes wrong:** v2.0 has 8 phases that build on each other. Phase 5 (parameter optimization) depends on Phase 1 (walk-forward), Phase 2 (pattern calibration), Phase 3 (sentiment upgrade), and Phase 4 (fundamental extension). If Phase 3 introduces a score distribution change that is not caught until Phase 5, the entire optimization is invalid. The current test suite (519 tests) tests modules in isolation but has minimal integration tests across the scoring pipeline.

**Why it happens:** Each phase is developed and tested independently. Unit tests mock dependencies. The real interaction between `analyzeTechnical()` -> `analyzeFundamental()` -> `analyzeSentiment()` -> `computeComposite()` -> `checkAllRiskLimits()` is only tested through the CLI commands, which are hard to automate.

**Prevention:**
1. **Create a "golden path" integration test** that runs the full scoring pipeline (technical + fundamental + sentiment + regime -> composite -> risk check) on a fixed set of test data. This test must pass after EVERY phase.
2. **Snapshot the composite score distribution** (mean, std, min, max, p25, p50, p75) for 10 test tickers before each phase. If any phase changes the distribution by more than 10%, it must be flagged for composite weight recalibration.
3. **Phase gates:** Phase 5 (optimization) must not start until Phases 1-4 are merged and the golden path test passes. Phase 7 (risk engine) must not start until the risk regression tests from Pitfall 3 are in place.
4. **Each phase must include a "backward compatibility" test** that verifies the 18 existing CLI commands still work with unchanged behavior for unchanged inputs.

**Detection:** Phase N breaks a test from Phase N-2 that was passing. CLI command output changes unexpectedly.

**Phase:** All phases. The golden path test should be created in Phase 1 and maintained throughout.

**Confidence:** HIGH — 8 interdependent phases with no integration tests is a known recipe for cascading failures.

---

## Minor Pitfalls

Annoyances and inefficiencies that should be addressed but are not dangerous.

### Pitfall 11: Discord/Telegram Webhook Rate Limits and Silent Failures

**What goes wrong:** Discord webhooks are rate-limited to ~30 requests/minute per webhook URL (observed: 5 per 2 seconds). During volatile markets when alerts fire rapidly (multiple stops approaching, regime change, circuit breaker), the webhook hits the rate limit and subsequent alerts are silently dropped. The operator misses a critical alert.

**Prevention:**
1. **Implement a message queue** with exponential backoff. Never fire-and-forget. Queue messages, respect `Retry-After` headers, and log any message that cannot be delivered after 3 retries.
2. **Batch alerts:** combine multiple alerts into a single webhook message. Instead of 5 separate "stop approaching" alerts, send one summary message.
3. **Critical alert escalation:** if a circuit-breaker-level alert fails to deliver via webhook after 3 retries, fall back to a local file alert (`state/URGENT-ALERTS.md`) that the HANDOFF system picks up.
4. **Do NOT retry on 404** (deleted webhook). Log and disable the webhook URL. Require manual reconfiguration.

**Phase:** Phase 8 (Alerting & Monitoring).

**Confidence:** HIGH — Discord rate limits are well-documented.

---

### Pitfall 12: Structured Logging (Pino) Breaks JSON State Files

**What goes wrong:** Adding Pino logging to a system that uses JSON files for state creates a risk of log output being accidentally written to state file paths, or Pino's stdout output being captured by scripts that expect clean JSON output from CLI commands.

**Prevention:**
1. **Pino must write to stderr, NEVER stdout.** CLI commands may pipe stdout to JSON parsers.
2. **Log files should be in a separate directory** (`logs/`, not `state/`). Never co-locate log files with state files.
3. **Pino configuration should be centralized** in a single `src/utils/logger.ts` module. No inline `pino()` calls.

**Phase:** Phase 8 (Alerting & Monitoring).

**Confidence:** MEDIUM — standard engineering practice but easy to overlook.

---

### Pitfall 13: Vol-Sizing Creates Tiny Positions in Low-Volatility Environments

**What goes wrong:** Volatility-based position sizing (risk per trade / ATR-based stop distance) can create very small positions when volatility is low. With ATR at 1% and a 2% NAV risk budget, the position might be only 2% of NAV — well below the 15% max but too small to matter. The portfolio ends up with 10+ tiny positions that collectively generate noise-level returns.

**Prevention:**
1. **Set a minimum position size** of 3% NAV. If vol-sizing suggests less, either skip the trade or use the minimum.
2. **Cap the number of concurrent positions** at 6-8. This naturally prevents position dilution.
3. **Vol-sizing should be a FLOOR-raiser for stop distance, not a position sizer.** Use it to widen stops in volatile environments rather than shrink positions.

**Phase:** Phase 7 (Risk Engine Upgrade).

**Confidence:** MEDIUM — depends on actual volatility levels of the universe stocks.

---

## Phase-Specific Warnings

| Phase | Likely Pitfall | Mitigation | Test Scenario |
|-------|---------------|------------|---------------|
| 1: Backtest Engine | Look-ahead bias in walk-forward windows (Pitfall 1) | Data fence assertions, canary test | Run walk-forward on synthetic data with known P&L; verify exact match |
| 1: Backtest Engine | FMP budget exhaustion (Pitfall 7) | Pre-fetch cache, API call counter | Mock FMP with 250-call counter; verify backtest completes without exceeding |
| 2: Pattern Calibration | Overfitting patterns to small sample | Require 200+ signals per pattern, not just trades | Assert each pattern generates 200+ signals over 2-year backtest |
| 3: Sentiment Upgrade | AFINN domain mismatch (Pitfall 4) | Financial override dictionary, parallel scoring | Compare AFINN vs keyword on 100 real headlines; verify >70% agreement |
| 3: Sentiment Upgrade | Temporal decay edge cases (Pitfall 9) | Trading-day decay, null handling | Test Friday headline decay over weekend; test zero-headline ticker |
| 4: Fundamental Extension | FCF Yield NaN for stocks with negative FCF | Guard with `isFinite()`, default to 0 | Test with TSLA-like negative FCF companies |
| 5: Scoring Optimization | Parameter overfitting (Pitfall 2) | 3-4 parameter limit, Deflated Sharpe, stability check | Verify in-sample vs out-of-sample Sharpe ratio gap < 50% |
| 6: Regime Improvement | Oscillation during transitions (Pitfall 6) | Asymmetric confirmation, non-resetting pending | Replay Feb 2018, Mar 2020, Jun 2022 market data |
| 7: Risk Engine | Breaking existing rules (Pitfall 3) | Regression snapshots, interaction matrix, tighten-only constraint | Run all 8 existing risk rules on old fixtures; assert identical results |
| 7: Risk Engine | Trailing stop whipsaw (Pitfall 5) | 2.0 ATR minimum, close-only evaluation, gap filter | Backtest trailing vs fixed stops; require statistical significance |
| 8: Alerting | Webhook silent failures (Pitfall 11) | Message queue, batch alerts, fallback to file | Simulate 429 rate limit; verify queued retry and eventual delivery |
| 8: Alerting | State file corruption (Pitfall 8) | Atomic writes, read-only alerting, Zod validation | Simulate concurrent read during write; verify no corruption |

---

## Meta-Pitfall: Deploying Changes to a Live System Without a Rollback Plan

**What goes wrong:** v2.0 changes the scoring pipeline, risk rules, and sentiment module. If deployed all at once and performance degrades, there is no way to determine which change caused the degradation. Rolling back requires reverting 8 phases of work.

**Prevention:**
1. **Feature flags for each major change.** Each phase should have a boolean in config.json that enables/disables it. Default: disabled. Enable one at a time with a 2-week observation period.
2. **Shadow mode:** new scoring runs alongside old scoring for 2 weeks. Log both scores. Only switch to new when new scores show equal or better correlation with outcomes.
3. **Version the composite formula.** `scoring.v1` vs `scoring.v2`. Both should be callable. The CLI should show which version is active.
4. **Keep a copy of the current v1.1 config.json and scoring weights** as a known-good baseline that can be restored in 30 seconds.

**Phase:** All phases. Feature flag infrastructure should be Phase 0 (before any Phase 1 work).

**Confidence:** HIGH — this is the single most important mitigation for a live trading system.

---

## Sources

- [Walk-Forward Optimization: How It Works, Its Limitations](https://blog.quantinsti.com/walk-forward-optimization-introduction/)
- [The 7 Deadly Sins of Backtesting Investment Strategies](https://starqube.com/backtesting-investment-strategies/)
- [Understanding Look-Ahead Bias](https://www.marketcalls.in/machine-learning/understanding-look-ahead-bias-and-how-to-avoid-it-in-trading-strategies.html)
- [Look-Ahead Bias In Backtests And How To Detect It](https://mikeharrisny.medium.com/look-ahead-bias-in-backtests-and-how-to-detect-it-ad5e42d97879)
- [Optimizing Trading Strategies Without Overfitting](https://predictnow-ai.medium.com/optimizing-trading-strategies-without-overfitting-365fbf1dc5fe)
- [The Curse of Over-Optimization](https://www.linkedin.com/pulse/curse-over-optimization-why-algorithmic-trading-systems-norm-hart)
- [AFINN Sentiment Analysis — GitHub](https://github.com/fnielsen/afinn)
- [NLP for Financial Sentiment Analysis](https://www.pyquantnews.com/free-python-resources/nlp-for-financial-sentiment-analysis)
- [Financial Sentiment Analysis: Techniques and Applications (ACM)](https://dl.acm.org/doi/full/10.1145/3649451)
- [Mastering the Trailing Stop (2025)](https://highstrike.com/trailing-stop/)
- [7 Advanced Stop Loss Strategies That Actually Work](https://chartswatcher.com/pages/blog/7-advanced-stop-loss-strategies-that-actually-work-in-2025)
- [Discord Webhook Rate Limits](https://birdie0.github.io/discord-webhooks-guide/other/rate_limits.html)
- [Guide to Discord Webhooks: Features and Best Practices](https://hookdeck.com/webhooks/platforms/guide-to-discord-webhooks-features-and-best-practices)
- [Discord Rate Limits Documentation](https://discord.com/developers/docs/topics/rate-limits)
