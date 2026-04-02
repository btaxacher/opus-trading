# Roadmap: Opus Trading System

## Milestones

- ✅ **v1.0 MVP** — Phases 1-5 (shipped 2026-03-15)
- ✅ **v1.1 Enhanced Analytics & Dynamic Universe** — Phases 6-9 (shipped 2026-03-16)
- 🚧 **v2.0 Smarter Trading Engine** — Phases 10-16 (in progress)

## Phases

<details>
<summary>✅ v1.0 MVP (Phases 1-5) — SHIPPED 2026-03-15</summary>

- [x] Phase 1: Foundation & Data Layer (4/4 plans) — completed 2026-03-15
- [x] Phase 2: Universe & Technical Analysis (3/3 plans) — completed 2026-03-15
- [x] Phase 3: Fundamental, Regime & Sentiment Analysis (4/4 plans) — completed 2026-03-15
- [x] Phase 4: Decision Engine, Risk Management & Trade Execution (4/4 plans) — completed 2026-03-15
- [x] Phase 5: Journal, Learning Loop & Session Continuity (4/4 plans) — completed 2026-03-15

</details>

<details>
<summary>✅ v1.1 Enhanced Analytics & Dynamic Universe (Phases 6-9) — SHIPPED 2026-03-16</summary>

- [x] Phase 6: Performance Analytics + Currency Fix (3/3 plans) — completed 2026-03-15
- [x] Phase 7: Dynamic Universe (2/2 plans) — completed 2026-03-16
- [x] Phase 8: Insider Watcher (2/2 plans) — completed 2026-03-16
- [x] Phase 9: Backtesting (3/3 plans) — completed 2026-03-16

</details>

### v2.0 Smarter Trading Engine

**Milestone Goal:** Systematically improve every scoring dimension, validate all changes via walk-forward backtesting, upgrade risk management, and add operator alerting. Every parameter change is backtest-proven before touching live trading.

- [x] **Phase 10: Backtest Infrastructure** — Portfolio simulator, walk-forward engine, Pino logging, feature flags (completed 2026-03-16)
- [x] **Phase 11: Pattern Calibration** — Empirical validation of 5 technical patterns via WFA with injectable thresholds (completed 2026-03-17)
- [x] **Phase 12: Sentiment NLP Upgrade** — AFINN-165 NLP replacing keyword lists, temporal decay, source weighting (completed 2026-03-17)
- [x] **Phase 13: Fundamentals & Regime Improvement** — FCF yield, sector-adjusted P/E, insider integration, breadth replacement, hysteresis (completed 2026-03-17)
- [x] **Phase 14: Risk Engine Upgrade** — Trailing stops, VIX-based vol sizing, consecutive loss protection (completed 2026-03-17)
- [x] **Phase 15: Scoring Weight Optimizer** — Grid sweep over composite weights with OOS Sharpe target, advisory-only output (completed 2026-03-17)
- [ ] **Phase 16: Alerting & Monitoring** — Discord/Telegram webhooks, message batching, structured logging integration

## Phase Details

### Phase 10: Backtest Infrastructure
**Goal**: The system can run portfolio-level backtests with walk-forward validation, structured logging exists across all modules, and feature flags allow instant rollback to v1.1 baseline
**Depends on**: Phase 9 (existing backtest engine)
**Requirements**: BT-01, BT-02, BT-03, BT-04, BT-05
**Success Criteria** (what must be TRUE):
  1. Operator can run a portfolio simulation on 2 years of historical data with position sizing, slippage, and see an equity curve with Sharpe, Sortino, Max Drawdown, Win Rate, and per-pattern R:R
  2. Operator can run walk-forward analysis (504d train / 63d test rolling) and see Walk-Forward Efficiency (WFE) for each window
  3. Operator can toggle any v2.0 phase on/off via config.json feature flags and restore v1.1 behavior in under 30 seconds
  4. All CLI commands produce structured JSON logs on stderr via Pino with per-module child loggers, while stdout remains clean for data output
**Plans**: 3 plans

Plans:
- [ ] 10-01-PLAN.md — Pino logging, feature flags, config schema extension, portfolio sim type contracts
- [ ] 10-02-PLAN.md — Portfolio simulation engine with position sizing, slippage, and metrics
- [ ] 10-03-PLAN.md — Walk-forward analysis engine and CLI command wiring

### Phase 11: Pattern Calibration
**Goal**: Every technical pattern is empirically validated via walk-forward backtesting, underperforming patterns are tightened, and all thresholds are injectable for downstream optimization
**Depends on**: Phase 10 (walk-forward engine required)
**Requirements**: PC-01, PC-02, PC-03, PC-04, PC-05
**Success Criteria** (what must be TRUE):
  1. Operator can run per-pattern WFA and see individual win rates, signal counts, and avg R:R for each of the 5 patterns
  2. Breakout pattern requires RSI >= 55 and 3-bar rising volume; mean-reversion requires rising SMA200; gap-and-go requires min 2% gap
  3. Pattern thresholds can be overridden via optional parameters without changing default behavior for existing callers
  4. Patterns with fewer than 100 signals are flagged as "insufficient data" in the calibration report
**Plans**: 3 plans

Plans:
- [ ] 11-01-PLAN.md — Injectable threshold overrides, DailySignal pattern extension, pipeline threading
- [ ] 11-02-PLAN.md — Tighten breakout (RSI>=55, 3-bar volume), mean-reversion (SMA200 slope), gap-and-go (2% gap)
- [ ] 11-03-PLAN.md — Per-pattern WFA pipeline, calibration report, calibrate-patterns CLI command

### Phase 12: Sentiment NLP Upgrade
**Goal**: Sentiment scoring uses graded NLP valence scores instead of binary keyword matching, with temporal decay and source credibility weighting
**Depends on**: Phase 10 (feature flags for rollback)
**Requirements**: SENT-01, SENT-02, SENT-03, SENT-04
**Success Criteria** (what must be TRUE):
  1. Sentiment scoring uses AFINN-165 lexicon (3500+ words with valence -5 to +5) instead of the 44-word keyword list
  2. Older news items are weighted lower via 10-day half-life temporal decay computed on trading days
  3. Reuters/Bloomberg sources score 1.5x, CNBC/MarketWatch 1.0x, SeekingAlpha/Blogs 0.5x
  4. Financial override dictionary corrects at least 30 domain-specific terms (volatile->0, beat->+3, downgrade->-4, etc.)
  5. SentimentResult interface is preserved identically so no downstream consumers break
**Plans**: 2 plans

Plans:
- [ ] 12-01-PLAN.md — AFINN-165 lexicon module with financial overrides, temporal decay, source credibility
- [ ] 12-02-PLAN.md — Wire NLP scoring into sentiment pipeline with feature flag gating

### Phase 13: Fundamentals & Regime Improvement
**Goal**: Fundamental scoring uses FCF yield and sector-relative P/E instead of absolute thresholds, insider activity contributes to the composite score, and regime detection uses better breadth data with asymmetric confirmation
**Depends on**: Phase 10 (feature flags for rollback)
**Requirements**: FUND-01, FUND-02, FUND-03, REG-01, REG-02, REG-03
**Success Criteria** (what must be TRUE):
  1. FCF Yield (FCF/EV) is used as the primary value indicator in fundamental scoring, with isFinite() guard for negative-FCF companies
  2. P/E scoring uses z-score vs sector median instead of absolute thresholds, so Tech stocks (median ~30x) are not systematically penalized
  3. Insider Activity Score is integrated into the composite scorecard as a scoring factor (no longer advisory-only)
  4. Breadth ratio uses a better indicator (advance-decline or ^SPXA200R) instead of RSP/SPY, with a fallback if data is unavailable
  5. Regime transitions use asymmetric confirmation (downgrade in 1-2 days, upgrade in 3 days) and +/-2 point hysteresis buffer on GO-threshold
**Plans**: 2 plans

Plans:
- [ ] 13-01-PLAN.md — FCF yield scoring, sector-relative P/E, insider bonus integration
- [ ] 13-02-PLAN.md — Universe-based breadth, asymmetric confirmation, GO-threshold hysteresis

### Phase 14: Risk Engine Upgrade
**Goal**: Risk management adapts to market conditions and position performance with trailing stops, volatility-based sizing, and streak-aware trade pauses
**Depends on**: Phase 10 (feature flags + backtest for validation)
**Requirements**: RISK-01, RISK-02, RISK-03, RISK-04
**Success Criteria** (what must be TRUE):
  1. Open positions have trailing stops computed via Chandelier Exit (Highest High - ATR*3.0, close-only evaluation), persisted to state/trailing-stops.json
  2. Position sizing adjusts for VIX level (baseSize * 20/clamp(VIX,12,40)), reducing size by 30% when VIX > 30
  3. After 3 consecutive losses risk per trade drops to 1%, after 5 consecutive losses new entries pause for 48 hours, resets on first win
  4. New risk rules can only tighten existing limits (Math.min), never loosen them — verified by regression snapshot of existing 8-rule behavior
**Plans**: 3 plans

Plans:
- [ ] 14-01-PLAN.md — Regression snapshot of 8-rule baseline, v2 risk types, Chandelier Exit trailing stops
- [ ] 14-02-PLAN.md — VIX-based volatility sizing, consecutive loss streak detection
- [ ] 14-03-PLAN.md — Wire v2 risk rules into risk engine and CLI with feature flag gating

### Phase 15: Scoring Weight Optimizer
**Goal**: Composite scoring weights are optimized via data-driven parameter sweep against out-of-sample Sharpe, with human review before any config change
**Depends on**: Phase 11, Phase 12, Phase 13, Phase 14 (all scoring and risk changes must be stable)
**Requirements**: OPT-01, OPT-02, OPT-03, OPT-04
**Success Criteria** (what must be TRUE):
  1. Operator can run a grid sweep over composite weights (0.05 steps, sum=1.0, 3 free parameters) and see the OOS Sharpe for each combination
  2. GO-threshold is co-optimized in the 55-75 range alongside weights
  3. Output is an advisory-only report that is never auto-written to config.json — operator reviews and decides
  4. Sensitivity surface shows Sharpe stability at +/-0.05 weight changes, with overfitting warning if IS Sharpe > 2x OOS Sharpe
**Plans**: 2 plans

Plans:
- [ ] 15-01-PLAN.md — Optimizer types, grid generator, sensitivity analysis, report formatter (pure functions)
- [ ] 15-02-PLAN.md — Sweep runner with signal reweighting, optimize-weights CLI command

### Phase 16: Alerting & Monitoring
**Goal**: Operator receives real-time notifications for critical trading events between sessions, with guaranteed delivery via fallback mechanisms
**Depends on**: Phase 10 (Pino logging infrastructure)
**Requirements**: ALERT-01, ALERT-02, ALERT-03, ALERT-04
**Success Criteria** (what must be TRUE):
  1. Discord webhook fires for circuit breaker triggers, stop-loss proximity (<2%), and regime changes
  2. Telegram bot is available as optional second notification channel
  3. Messages are batched to stay within Discord's 30 req/min rate limit
  4. If webhook delivery fails after 3 retries, alerts are written to state/URGENT-ALERTS.md as fallback
**Plans**: 2 plans

Plans:
- [ ] 16-01-PLAN.md — Alert types, transports (Discord/Telegram/file-fallback), batcher, formatter, dispatcher with deduplication
- [ ] 16-02-PLAN.md — Wire alerts into risk-check and analyze-regime CLI, test-alerts command, feature flag gating

## Progress

**Execution Order:**
Phase 10 first (prerequisite for all). Then 11, 12, 13, 14 (mutually independent, all must complete before 15). Phase 15 after 11-14. Phase 16 after 10 (can start after 10 completes, independent of 11-15).

| Phase | Milestone | Plans Complete | Status | Completed |
|-------|-----------|----------------|--------|-----------|
| 1-5 | v1.0 | 19/19 | Complete | 2026-03-15 |
| 6-9 | v1.1 | 10/10 | Complete | 2026-03-16 |
| 10. Backtest Infrastructure | 3/3 | Complete    | 2026-03-16 | - |
| 11. Pattern Calibration | 3/3 | Complete    | 2026-03-17 | - |
| 12. Sentiment NLP Upgrade | 2/2 | Complete    | 2026-03-17 | - |
| 13. Fundamentals & Regime | 2/2 | Complete    | 2026-03-17 | - |
| 14. Risk Engine Upgrade | 3/3 | Complete    | 2026-03-17 | - |
| 15. Scoring Weight Optimizer | 2/2 | Complete    | 2026-03-17 | - |
| 16. Alerting & Monitoring | 1/2 | In Progress|  | - |

**Full v1.0 details:** `.planning/milestones/v1.0-ROADMAP.md`
**Full v1.1 details:** `.planning/milestones/v1.1-ROADMAP.md`
