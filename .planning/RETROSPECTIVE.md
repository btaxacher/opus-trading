# Project Retrospective

*A living document updated after each milestone. Lessons feed forward into future planning.*

## Milestone: v1.0 — Opus Trading MVP

**Shipped:** 2026-03-15
**Phases:** 5 | **Plans:** 19 | **Sessions:** ~3

### What Was Built

- Complete CLI trading desk: portfolio management, market data fetching, 4-factor analysis, composite scoring, risk engine, trade execution
- 9-rule risk engine with 3 circuit breakers (drawdown, monthly loss, daily loss)
- Trade journal with automated entry lifecycle, weekly/monthly Markdown reviews, and Wilson-score learning loop
- Session continuity via HANDOFF.md auto-generation and scorecard caching

### What Worked

- TDD workflow (RED→GREEN→REFACTOR) caught bugs early and produced high test coverage (358 tests, 5,912 LOC test code vs 5,340 LOC source)
- Wave-based parallel execution: Wave 2 plans (05-02 + 05-03) ran simultaneously, saving time
- Immutable data patterns: Object.freeze on portfolio reads, spread-based updates — zero mutation bugs
- Zod validation at every system boundary: Yahoo Finance, FMP, Finnhub, config, portfolio state — no corrupt data entered the system
- Best-effort patterns for non-critical operations (journal hooks, scorecard cache, pending order matching) prevented cascading failures

### What Was Inefficient

- ROADMAP.md plan checkboxes got out of sync (Phase 3 showed "0/4 Not started" despite being complete) — tracking state in two places creates drift
- Some dead code stubs created as placeholders in early phases were never cleaned up (SentimentResult/RegimeResult in types.ts)
- CLI test harness importing cli.ts triggers commander side-effects — should mock commander or use subprocess testing

### Patterns Established

- Per-file JSON storage for journal entries (concurrent-safe, no array lock contention)
- TTL-based file caching with self-describing CacheEntry (ttlMs stored alongside data)
- Advisory-only risk engine (reports but doesn't block) — matches human-in-the-loop design
- German section headers in HANDOFF.md matching CLAUDE.md session workflow conventions
- Graceful degradation: missing API keys produce skip messages, not crashes

### Key Lessons

1. Best-effort wrappers (try/catch around non-critical side effects) are essential for CLI tools — journal failures must never block trade recording
2. Wilson score lower bound is the right tool for small-sample trading pattern validation — simple win rate averages mislead with < 30 trades
3. Configurable scoring weights (not hardcoded) enable future tuning without code changes
4. Process.exitCode (not process.exit) allows async operations to complete gracefully

### Cost Observations

- Model mix: ~40% opus (orchestration, verification), ~50% sonnet (execution, checking), ~10% haiku (n/a)
- Sessions: ~3 sessions total
- Notable: Full 5-phase system built in 2 days — wave parallelization and lean orchestrator context kept throughput high

---

## Milestone: v1.1 — Enhanced Analytics & Dynamic Universe

**Shipped:** 2026-03-16
**Phases:** 4 | **Plans:** 10 | **Sessions:** ~2

### What Was Built

- EUR/USD currency conversion layer fixing all NAV calculations (division-based FX, optional param backward compat)
- Full performance metrics suite: Sharpe, Sortino, Max Drawdown, Calmar, Trade Expectancy with progressive 30-day data gates
- Benchmark comparison against S&P 500 (USD->EUR) and MSCI World (IWDA.AS) with CSV/JSON equity export
- Dynamic universe management: ticker normalization, staleness detection, snapshot archiving, batched refresh, FMP stock discovery
- SEC Form 4 insider watcher with role-weighted scoring, cluster detection, and advisory-only scorecard integration
- Historical backtesting: sliding window replay (58% tech + 42% regime), score band statistics at 5d/10d/20d, mandatory bias disclosure

### What Worked

- MetricResult { value, warning } pattern: clean separation between data availability and computation — prevents misleading results with insufficient history
- Advisory-only integration pattern (insider signal): avoids over-engineering weights without calibration data
- Dry-run-by-default CLI pattern (refresh-universe --apply): prevents accidental data modification
- Permanent TTL cache for backtest data: eliminates redundant 5-year downloads while keeping cache infrastructure simple
- Exchange normalization map: single source of truth for ticker cross-API compatibility (Yahoo, FMP, Finnhub)
- Pure function design in performance.ts and engine.ts: all metrics are stateless, easily testable, composable

### What Was Inefficient

- ROADMAP.md progress table had column alignment issues that accumulated (milestone column misplaced for Phases 6-9)
- Phase verification files (.planning/phases/*/VERIFICATION.md) grew but aren't referenced after completion — could skip for well-tested plans
- Insider-scan consumes 128 FMP API calls in one shot — should have added batch-with-delay like refresh pipeline

### Patterns Established

- MetricResult { value, warning } for all ratio metrics with configurable MIN_DATA_POINTS
- Sliding window replay: slice [i-200..i+1] for indicator calculation on historical bars
- Date-indexed Map<string, number> for O(1) regime lookups across misaligned trading calendars
- Batch-with-concurrency pattern: Promise.allSettled with configurable concurrency limit and inter-batch delay
- Score band boundaries: [min, max) with inclusive upper bound on last band
- Mandatory disclosure pattern: BIAS_WARNING constant always appended to output

### Key Lessons

1. FX conversion must use division (USD/EURUSD=EUR), not multiplication — market convention matters for correctness
2. Epsilon guards (1e-14) for floating point zero-checks are essential in financial math — strict equality fails silently
3. Advisory-only signals without calibration data are more honest than arbitrary composite weights
4. Backtest methodology transparency (2-factor vs 4-factor disclosure) builds user trust and prevents overconfidence
5. Permanent cache + on-demand fetch is better UX than requiring separate cache step before backtest

### Cost Observations

- Model mix: ~30% opus (orchestration, verification), ~60% sonnet (execution, planning), ~10% haiku (n/a)
- Sessions: ~2 sessions total
- Notable: 4 phases (10 plans) completed in under 2 days — lean plans with focused scope kept velocity high

---

## Cross-Milestone Trends

### Process Evolution

| Milestone | Sessions | Phases | Key Change |
|-----------|----------|--------|------------|
| v1.0 | ~3 | 5 | Initial build — TDD, wave execution, Zod everywhere |
| v1.1 | ~2 | 4 | MetricResult data gates, advisory-only signals, permanent cache |

### Cumulative Quality

| Milestone | Tests | LOC (src) | LOC (test) |
|-----------|-------|-----------|------------|
| v1.0 | 358 | 5,340 | 5,912 |
| v1.1 | 519 | 8,149 | 8,333 |

### Top Lessons (Verified Across Milestones)

1. Best-effort side effects prevent cascading failures in CLI tools
2. Zod at every boundary eliminates corrupt data bugs entirely
3. Epsilon guards for floating point comparisons in financial math
4. Advisory-only integration for uncalibrated signals is more honest than arbitrary weights
5. Permanent cache + on-demand fetch beats mandatory separate cache step
