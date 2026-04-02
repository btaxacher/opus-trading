# Phase 14: Risk Engine Upgrade - Research

**Researched:** 2026-03-17
**Domain:** Risk management — trailing stops, volatility-adjusted sizing, streak-based trade pauses
**Confidence:** HIGH

## Summary

Phase 14 upgrades the existing 8-rule risk engine (`src/portfolio/risk.ts`) with four new capabilities: ATR-based Chandelier Exit trailing stops, VIX-scaled position sizing, consecutive-loss streak detection with escalating restrictions, and a monotonic-tightening constraint ensuring new rules never loosen existing limits.

The current codebase provides strong foundations: `computeATR` (Wilder smoothing, 14-period) already exists in `indicators.ts`, `computePositionSize` in `decision/scoring.ts` handles risk-budget sizing with a max-position cap, and all 8 existing risk checks are pure functions returning `RiskCheckResult`. The feature flag pattern (`isFeatureEnabled`) is established for gating new behavior behind `v2_risk_engine`.

**Primary recommendation:** Implement as 3-4 pure-function modules gated behind a single `v2_risk_engine` feature flag, with a regression snapshot test capturing the exact output of the existing 8 rules to prove RISK-04 compliance.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| RISK-01 | Trailing Stop via ATR Chandelier Exit (Highest High - ATR*3.0, close-only evaluation) | Chandelier Exit formula well-defined; `computeATR` exists; needs new `trailing-stops.json` state file and `computeChandelierStop` pure function |
| RISK-02 | VIX-based Volatility Sizing (baseSize * 20/clamp(VIX,12,40)) | Formula explicit in requirements; plug into `computePositionSize` pipeline via wrapper; VIX already fetched in regime module |
| RISK-03 | Consecutive Loss Check: 3 losses -> 1% risk, 5 losses -> 48h pause, reset on win | Needs trade-history scan for consecutive losses; new `checkConsecutiveLosses` pure function; streak state derived from `trade-history.json` |
| RISK-04 | New rules can only TIGHTEN (Math.min), never loosen | Architectural constraint: all new risk outputs combined with existing via `Math.min`; regression snapshot test of 8-rule baseline |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| TypeScript | existing | Type-safe implementation | Project standard |
| Zod | existing | Schema validation for trailing-stops.json | Project standard for all JSON state |
| Vitest | existing | Unit/integration tests | Project standard, 706 tests passing |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| Pino | existing | Structured logging for risk events | Log trailing stop updates, streak changes |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Custom Chandelier Exit | ta-lib/technicalindicators | Overkill for single formula; project already has `computeATR` |
| External streak tracking DB | trade-history.json scan | JSON sufficient for 3-5 trades/month volume |

**Installation:**
```bash
# No new dependencies required — all building blocks exist in codebase
```

## Architecture Patterns

### Recommended Project Structure
```
src/
  portfolio/
    risk.ts              # Existing 8 rules (unchanged)
    risk-v2.ts           # NEW: trailing stop, VIX sizing, streak check
    trailing-stops.ts    # NEW: Chandelier Exit computation + persistence
    types.ts             # Extend with TrailingStopState, ConsecutiveLossState
  decision/
    scoring.ts           # Modify computePositionSize (add VIX scaling)
  utils/
    feature-flags.ts     # Existing (no changes)
state/
  trailing-stops.json    # NEW: persisted trailing stop levels per position
```

### Pattern 1: Pure Function Risk Checks
**What:** Every risk check is a pure function taking immutable inputs, returning `RiskCheckResult`.
**When to use:** All risk rules follow this pattern — no I/O inside risk functions.
**Example:**
```typescript
// Existing pattern from risk.ts — all new rules MUST follow this
export function checkTrailingStop(
  ticker: string,
  currentClose: number,
  trailingStopLevel: number,
): RiskCheckResult {
  const passed = currentClose > trailingStopLevel;
  return {
    rule: 'trailingStop',
    passed,
    currentValue: currentClose,
    limit: trailingStopLevel,
    description: passed
      ? `${ticker} close ${currentClose.toFixed(2)} above trailing stop ${trailingStopLevel.toFixed(2)}`
      : `TRAILING STOP HIT: ${ticker} close ${currentClose.toFixed(2)} below stop ${trailingStopLevel.toFixed(2)}`,
    severity: 'critical',
  };
}
```

### Pattern 2: Monotonic Tightening (RISK-04)
**What:** New risk outputs never loosen existing limits — always `Math.min` with existing values.
**When to use:** Every integration point where new v2 rules produce a limit that overlaps with v1 rules.
**Example:**
```typescript
// VIX-adjusted sizing TIGHTENS the existing position size, never loosens
const baseShares = computePositionSize(nav, maxRiskPct, entry, stop, maxPosPct);
const vixAdjusted = Math.floor(baseShares * (20 / clamp(vix, 12, 40)));
const finalShares = Math.min(baseShares, vixAdjusted); // RISK-04: only tighten

// Streak-adjusted risk: lower risk% only tightens
const effectiveRiskPct = Math.min(config.riskLimits.maxRiskPerTradePct, streakRiskPct);
```

### Pattern 3: Feature Flag Gating
**What:** All v2 risk behavior gated behind `v2_risk_engine` flag.
**When to use:** At every call-site that invokes new risk logic.
**Example:**
```typescript
if (isFeatureEnabled(config, 'v2_risk_engine')) {
  // Apply trailing stops, VIX sizing, streak checks
} else {
  // v1.x behavior preserved
}
```

### Anti-Patterns to Avoid
- **Mutating existing risk.ts:** Do NOT modify the 8 existing check functions. Add new functions in risk-v2.ts and compose them via checkAllRiskLimits.
- **Trailing stops in memory only:** MUST persist to `state/trailing-stops.json` — if Claude Code session restarts, trailing stops must survive.
- **Evaluating trailing stops on intraday highs/lows:** Requirements specify "close-only evaluation" — only daily closes trigger stops.
- **VIX sizing that increases position size:** When VIX < 20, the formula `20/clamp(VIX,12,40)` yields > 1.0. RISK-04 requires Math.min with base size to prevent loosening.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| ATR computation | Custom ATR | `computeATR` from `indicators.ts` | Already implemented with Wilder smoothing |
| Position sizing base logic | Custom formula | `computePositionSize` from `scoring.ts` | Already handles risk-budget + max-position cap |
| JSON persistence | Custom file I/O | `readJsonFile` / `writeJsonFile` from `utils/fs.ts` | Project standard with Zod validation |
| Feature flag checking | Custom boolean check | `isFeatureEnabled` from `utils/feature-flags.ts` | Established pattern in 3 other v2 features |

**Key insight:** The building blocks (ATR, position sizing, JSON I/O, feature flags) all exist. This phase is primarily *composition* and *new pure functions*, not infrastructure.

## Common Pitfalls

### Pitfall 1: VIX Scaling Increases Position Size
**What goes wrong:** Formula `baseSize * 20/clamp(VIX,12,40)` yields multiplier > 1.0 when VIX is between 12 and 20 (e.g., VIX=15 gives multiplier 1.33).
**Why it happens:** The formula is designed to reduce size when VIX > 20 but mechanically increases below 20.
**How to avoid:** Apply `Math.min(baseShares, vixAdjustedShares)` per RISK-04 — new rules only tighten. When VIX < 20, size stays at base.
**Warning signs:** Position sizes larger than v1 baseline during low-VIX periods.

### Pitfall 2: Trailing Stop Not Updated on New Highs
**What goes wrong:** Trailing stop is computed at entry but never ratcheted up as price makes new highs.
**Why it happens:** Forgetting to call update on every price fetch / morning briefing.
**How to avoid:** Chandelier Exit must be recomputed on every daily close: `HighestHigh(N) - ATR(14) * 3.0`. The "Highest High" window must track all closes since entry, updating the persisted state.
**Warning signs:** Stop level remains flat despite price rally.

### Pitfall 3: Consecutive Loss Count Includes Open Positions
**What goes wrong:** Counting unrealized losses as "consecutive losses" leads to premature streak triggers.
**Why it happens:** Scanning portfolio.positions instead of trade-history.json (closed trades only).
**How to avoid:** Only count SELL trades from `trade-history.json` where `sellPrice < avgCost`. Open positions are NOT losses until closed.
**Warning signs:** Streak counter increments without trades being closed.

### Pitfall 4: 48h Pause Not Time-Zone Aware
**What goes wrong:** 48h pause calculation uses UTC but user operates in CET.
**Why it happens:** JavaScript Date() defaults to local time in Node, but trade timestamps are ISO UTC.
**How to avoid:** All timestamp comparisons in UTC. The 48h window is from the timestamp of the 5th consecutive loss SELL, not from when the check runs.
**Warning signs:** Pause duration appears wrong when checking around midnight CET.

### Pitfall 5: Regression Test Brittleness
**What goes wrong:** Snapshot test for RISK-04 breaks on unrelated changes (e.g., new NAV history entry).
**Why it happens:** Snapshot includes dynamic data like dates or NAV values.
**How to avoid:** Use deterministic fixtures with fixed dates and NAV values. Freeze Date.now() in tests. Compare only the 8 rule names and their passed/failed status against the snapshot.
**Warning signs:** Snapshot test fails on unrelated PRs.

## Code Examples

Verified patterns from the existing codebase:

### Chandelier Exit Computation
```typescript
// Uses existing computeATR from indicators.ts
// Chandelier Exit = Highest High (since entry) - ATR(14) * 3.0
// Evaluated on closes only (not intraday)

interface TrailingStopEntry {
  readonly ticker: string;
  readonly highestHigh: number;    // Highest close since entry
  readonly atr: number;            // Current ATR(14)
  readonly stopLevel: number;      // highestHigh - atr * 3.0
  readonly lastUpdated: string;    // ISO date of last update
}

export function computeChandelierStop(
  highestHighSinceEntry: number,
  currentATR: number,
  multiplier: number = 3.0,
): number {
  return highestHighSinceEntry - currentATR * multiplier;
}

export function updateTrailingStop(
  existing: TrailingStopEntry,
  currentClose: number,
  currentATR: number,
  date: string,
): TrailingStopEntry {
  const newHighestHigh = Math.max(existing.highestHigh, currentClose);
  const newStopLevel = computeChandelierStop(newHighestHigh, currentATR);
  // Trailing stop only ratchets UP, never down
  const finalStop = Math.max(existing.stopLevel, newStopLevel);
  return {
    ...existing,
    highestHigh: newHighestHigh,
    atr: currentATR,
    stopLevel: finalStop,
    lastUpdated: date,
  };
}
```

### VIX-Adjusted Position Sizing
```typescript
// Wraps existing computePositionSize, applies VIX scaling, enforces Math.min
export function computeVixAdjustedSize(
  nav: number,
  maxRiskPct: number,
  entryPrice: number,
  stopLossPrice: number,
  maxPositionPct: number,
  vixLevel: number,
): number {
  const baseShares = computePositionSize(nav, maxRiskPct, entryPrice, stopLossPrice, maxPositionPct);
  const vixMultiplier = 20 / Math.max(12, Math.min(40, vixLevel));
  const vixShares = Math.floor(baseShares * vixMultiplier);
  // RISK-04: only tighten — Math.min ensures VIX never increases size above base
  return Math.min(baseShares, vixShares);
}
```

### Consecutive Loss Streak Detection
```typescript
// Scan trade-history.json for consecutive losses (most recent first)
interface TradeRecord {
  readonly ticker: string;
  readonly side: 'BUY' | 'SELL';
  readonly shares: number;
  readonly price: number;
  readonly timestamp: string;
}

interface ConsecutiveLossResult {
  readonly consecutiveLosses: number;
  readonly riskPctOverride: number;       // 2% normal, 1% after 3 losses
  readonly entryPaused: boolean;           // true after 5 losses
  readonly pauseExpiresAt: string | null;  // ISO timestamp, 48h from 5th loss
}

export function analyzeConsecutiveLosses(
  trades: readonly TradeRecord[],
  baseRiskPct: number,
  now: Date,
): ConsecutiveLossResult {
  // Match BUY->SELL pairs, count consecutive closed-trade losses
  // starting from most recent, stopping at first win
  // ...
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Fixed stop-loss (7% below close) | ATR-based Chandelier Exit | Phase 14 | Adapts to volatility; wider stops in volatile stocks, tighter in calm |
| Fixed 2% risk per trade | VIX-scaled + streak-adjusted risk | Phase 14 | Automatically reduces exposure in high-vol markets and losing streaks |
| No streak awareness | 3-loss/5-loss escalation | Phase 14 | Prevents tilt-driven overtrading after losses |

**Deprecated/outdated:**
- Fixed 7% stop-loss in backtest simulator (STOP_LOSS_PCT = 0.07) remains for simulation; live positions get Chandelier Exit via trailing-stops.json

## Open Questions

1. **Trailing stop initialization for existing positions**
   - What we know: CSCO position already open (132 shares @ 68.37 EUR since 2026-03-16)
   - What's unclear: Should trailing stop be backfilled using historical highs since entry, or start from current close?
   - Recommendation: Backfill using historical OHLCV data since entryDate to compute correct Highest High. This is a one-time migration.

2. **VIX data source for sizing**
   - What we know: `fetchQuote('^VIX', config)` is used in regime detection and returns `regularMarketPrice`
   - What's unclear: Is the VIX value always available at scoring time?
   - Recommendation: Pass VIX from regime state (`regimeState.signals.vixLevel`) which is already fetched. Fallback to VIX=20 (neutral) if unavailable.

3. **Trade pairing for streak calculation**
   - What we know: `trade-history.json` has flat BUY/SELL records without explicit pairing
   - What's unclear: How to pair BUY/SELL for P&L calculation (FIFO? by ticker chronological?)
   - Recommendation: Group by ticker, pair chronologically (BUY followed by next SELL for same ticker). The current data is simple enough (3 records) that this works.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest (latest, existing) |
| Config file | `vitest.config.ts` (existing) |
| Quick run command | `npx vitest run tests/portfolio/risk.test.ts` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| RISK-01 | Chandelier Exit trailing stop computation and persistence | unit | `npx vitest run tests/portfolio/trailing-stops.test.ts -x` | Wave 0 |
| RISK-01 | Trailing stop evaluation (close-only, ratchet-up-only) | unit | `npx vitest run tests/portfolio/trailing-stops.test.ts -x` | Wave 0 |
| RISK-02 | VIX-adjusted position sizing with clamp(12,40) | unit | `npx vitest run tests/decision/vix-sizing.test.ts -x` | Wave 0 |
| RISK-02 | VIX sizing never exceeds base size (Math.min) | unit | `npx vitest run tests/decision/vix-sizing.test.ts -x` | Wave 0 |
| RISK-03 | Consecutive loss detection from trade history | unit | `npx vitest run tests/portfolio/risk-v2.test.ts -x` | Wave 0 |
| RISK-03 | 3-loss -> 1% risk, 5-loss -> 48h pause, win resets | unit | `npx vitest run tests/portfolio/risk-v2.test.ts -x` | Wave 0 |
| RISK-04 | Regression snapshot of existing 8-rule behavior | snapshot | `npx vitest run tests/portfolio/risk-regression.test.ts -x` | Wave 0 |
| RISK-04 | New rules only tighten (Math.min verification) | unit | `npx vitest run tests/portfolio/risk-v2.test.ts -x` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/portfolio/ tests/decision/ -x`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/portfolio/trailing-stops.test.ts` -- covers RISK-01
- [ ] `tests/decision/vix-sizing.test.ts` -- covers RISK-02
- [ ] `tests/portfolio/risk-v2.test.ts` -- covers RISK-03, RISK-04 (tightening)
- [ ] `tests/portfolio/risk-regression.test.ts` -- covers RISK-04 (snapshot)

## Sources

### Primary (HIGH confidence)
- Codebase analysis: `src/portfolio/risk.ts` (8 existing rules, pure functions, RiskCheckResult type)
- Codebase analysis: `src/analysis/indicators.ts` (computeATR with Wilder smoothing)
- Codebase analysis: `src/decision/scoring.ts` (computePositionSize with risk-budget + cap)
- Codebase analysis: `src/utils/feature-flags.ts` (isFeatureEnabled pattern)
- Codebase analysis: `src/config/schema.ts` (featureFlags, riskLimits schema)
- Requirements: `.planning/REQUIREMENTS.md` (RISK-01 through RISK-04 definitions)

### Secondary (MEDIUM confidence)
- Chandelier Exit formula: Well-established technical analysis indicator (Chuck LeBeau). Formula is `Highest High(N) - ATR(N) * multiplier`. Requirements specify multiplier=3.0, close-only evaluation.
- VIX scaling formula: Explicitly defined in requirements as `baseSize * 20/clamp(VIX,12,40)`. The clamp range and multiplier are user decisions, not research items.

### Tertiary (LOW confidence)
- None. All requirements are precisely specified with formulas. No external library research needed.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - no new dependencies, all building blocks exist
- Architecture: HIGH - follows established pure-function pattern from existing risk.ts
- Pitfalls: HIGH - derived from direct codebase analysis and requirement formula inspection
- Trailing stop persistence: HIGH - follows existing JSON state pattern (regime.json, portfolio.json)

**Research date:** 2026-03-17
**Valid until:** 2026-04-17 (stable domain, formulas locked by requirements)
