# Milestones

## v1.0 Opus Trading MVP (Shipped: 2026-03-15)

**Phases completed:** 5 phases, 19 plans
**Timeline:** 2 days (2026-03-14 → 2026-03-15)
**Source:** 5,340 LOC TypeScript | Tests: 5,912 LOC | 358 tests passing
**Audit:** 52/52 requirements satisfied, 5/5 E2E flows verified

**Key accomplishments:**
1. Portfolio state management with atomic writes, NAV calculation, and daily history snapshots
2. Yahoo Finance integration with Zod-validated OHLCV data and TTL-based caching (15min prices, 24h fundamentals, 1h news)
3. Full technical analysis suite: SMA/EMA/RSI/MACD/ATR indicators, 4 setup patterns (pullback, breakout, mean-reversion, gap-and-go), technical scoring (0-100) with entry/stop/target
4. Multi-factor composite scoring engine: fundamental (0.30) + technical (0.35) + sentiment (0.10) + regime (0.25) with configurable weights
5. 9-rule risk engine with circuit breakers (drawdown >10%, monthly >5%, daily >3%), Pearson correlation checks, and regime-dependent exposure caps
6. Trade journal with automated entry lifecycle, weekly/monthly reviews, Wilson-score pattern extraction, and HANDOFF.md session continuity

**Tech debt (minor):**
- Dead code stubs in src/analysis/types.ts (SentimentResult, RegimeResult)
- rankScorecards exported but unused (no batch CLI command yet)
- CLI test harness triggers commander unhandled rejection (all tests pass)

---

## v1.1 Enhanced Analytics & Dynamic Universe (Shipped: 2026-03-16)

**Phases completed:** 4 phases (6-9), 10 plans
**Timeline:** 2 days (2026-03-14 → 2026-03-16)
**Source:** 8,149 LOC TypeScript | Tests: 8,333 LOC | 519 tests passing
**Requirements:** 31/31 complete
**Commits:** 50 | Files changed: 76 (+11,449 / -303)

**Key accomplishments:**

1. EUR/USD currency conversion layer — all NAV calculations correctly convert USD prices to EUR via daily EURUSD=X rate
2. Full performance metrics suite — Sharpe, Sortino, Max Drawdown, Calmar, Trade Expectancy with progressive 30-day data gates
3. Dynamic universe management — automated refresh, staleness detection, snapshot archiving, and FMP stock discovery with exchange filtering
4. Insider watcher — SEC Form 4 data with role-weighted scoring (CEO>CFO>COO>Director>VP), cluster detection, and advisory integration in scorecards
5. Historical backtesting — sliding window replay engine (58% tech + 42% regime) with SMA200 regime overlay and score band statistics at 5d/10d/20d horizons
6. Benchmark comparison — portfolio vs S&P 500 and MSCI World with currency-aware EUR conversion and CSV/JSON export

**Tech debt (minor):**

- FMP API budget (250 calls/day) limits insider-scan to evening review sessions
- Historical NAV entries pre-v1.1 may lack FX conversion
- 1 pre-existing CLI commander test error (cosmetic)

**Deferred to v1.2:**
- Tax Tracking (26,375% KESt, Verlustverrechnung, 1.000 EUR Freibetrag)
- Alerting (Stop-Loss proximity, Regime change notifications)
- Walk-Forward Analysis
- BaFin Directors' Dealings

---
