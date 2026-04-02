# Phase 11: Pattern Calibration - Research

**Researched:** 2026-03-16
**Domain:** Technical pattern detection, walk-forward backtesting, parameter injection
**Confidence:** HIGH

## Summary

Phase 11 transforms the pattern detection system from static hardcoded thresholds to empirically validated, injectable parameters. The current codebase has two critical gaps that must be bridged:

1. **DailySignal lacks pattern data.** The `DailySignal` type only carries `technicalScore`, `regimeScore`, `compositeScore`, and `close`. The portfolio simulator sets `pattern: null` on all trades (documented as "Phase 11 will extend"). To compute per-pattern WFA metrics, the signal pipeline must propagate which pattern triggered each entry.

2. **Pattern thresholds are module-level constants.** `PATTERN_THRESHOLDS` in `technical.ts` is declared `as const` — immutable at the type level. Making thresholds injectable requires introducing optional override parameters that flow through `detectPatterns` and `analyzeTechnical` without breaking existing callers.

The walk-forward engine (Phase 10) already computes `PatternMetrics` per pattern and the report formatter already renders pattern stats. The infrastructure is ready — Phase 11 "just" needs to wire pattern names into the signal/trade pipeline and tighten the detection rules per PC-02/PC-03/PC-04.

**Primary recommendation:** Extend `DailySignal` with an optional `pattern` field, thread it through `replayTechnical` -> `simulatePortfolio`, tighten three pattern detectors with new guards, and add a `PatternThresholdOverrides` type for injectable parameters. Add a `calibrate-patterns` CLI command that runs per-pattern WFA.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| PC-01 | System kann jeden der 5 Patterns einzeln backtesten mit WFA und per-Pattern Win Rate berechnen | Extend DailySignal with pattern field; add per-pattern filtering to WFA runner; existing PatternMetrics type already computes win rate, avg R:R, avg holding days |
| PC-02 | Breakout-Pattern erfordert RSI >= 55 und 3-Bar steigendes Volumen | Tighten detectBreakout(): change rsiMin from 50 to 55, add 3-bar rising volume check (volumes[n-2] < volumes[n-1] < volumes[n]) |
| PC-03 | Mean-Reversion erfordert steigenden SMA200-Trend | Add SMA200 slope check to detectMeanReversion(): compute SMA200 at t vs t-20, require positive slope |
| PC-04 | Gap-and-Go erfordert min 2% Gap | Change gapPct from 0.015 to 0.02 in PATTERN_THRESHOLDS |
| PC-05 | Pattern-Thresholds sind injectable (optional params), nicht hardcoded | Create PatternThresholdOverrides partial type; add optional parameter to detectPatterns/analyzeTechnical; merge with defaults via spread |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| TypeScript | 5.x | Type system | Already in project |
| Vitest | latest | Test runner | Already in project |
| Zod | 3.x | Schema validation | Already in project for config |
| Commander | 12.x | CLI framework | Already in project |

### Supporting
No new dependencies required. This phase modifies existing modules only.

**Installation:**
```bash
# No new packages needed
```

## Architecture Patterns

### Recommended Changes Map
```
src/
├── analysis/
│   ├── types.ts          # Add PatternThresholdOverrides type
│   └── technical.ts      # Make thresholds injectable, tighten 3 patterns
├── backtest/
│   ├── types.ts          # Extend DailySignal with pattern field
│   ├── engine.ts         # Thread pattern through replayTechnical
│   ├── portfolio-simulator.ts  # Use pattern from signal instead of null
│   └── report.ts         # Add calibration report formatter
└── cli.ts                # Add calibrate-patterns command
```

### Pattern 1: Injectable Thresholds via Optional Spread

**What:** Define a `Partial<typeof PATTERN_THRESHOLDS>` override type. Functions accept optional overrides and merge with defaults.
**When to use:** Any function that uses PATTERN_THRESHOLDS.
**Example:**
```typescript
// types.ts
export type PatternThresholdOverrides = {
  readonly [K in PatternName]?: Partial<typeof PATTERN_THRESHOLDS[K]>;
};

// technical.ts
export function detectPatterns(
  closes: readonly number[],
  highs: readonly number[],
  lows: readonly number[],
  volumes: readonly number[],
  indicators: IndicatorValues,
  overrides?: PatternThresholdOverrides,  // NEW optional param
): readonly DetectedPattern[] {
  // Merge: { ...PATTERN_THRESHOLDS['breakout'], ...overrides?.['breakout'] }
}
```

**Key design:** The override parameter is optional and last, so all existing callers (analyzeTechnical, screener, etc.) continue to work unchanged. This satisfies PC-05's "without changing default behavior for existing callers."

### Pattern 2: DailySignal Extension for Pattern Propagation

**What:** Add `pattern: PatternName | null` to DailySignal. The replay engine selects the best-confidence pattern from analyzeTechnical and stores it.
**When to use:** Every signal in the backtest pipeline.
**Example:**
```typescript
// types.ts - DailySignal extension
export interface DailySignal {
  readonly date: string;
  readonly technicalScore: number;
  readonly regimeScore: number;
  readonly compositeScore: number;
  readonly close: number;
  readonly pattern: PatternName | null;  // NEW
}

// engine.ts - replayTechnical change
const techResult = analyzeTechnical(ticker, window);
const bestPattern = techResult.patterns.length > 0
  ? techResult.patterns.sort((a, b) => b.confidence - a.confidence)[0].name
  : null;

signals.push({
  date: dateStr,
  technicalScore,
  regimeScore,
  compositeScore,
  close: ohlcv[i].close,
  pattern: bestPattern,
});
```

### Pattern 3: Per-Pattern WFA Filtering

**What:** Filter tickerSignals to only include signals where a specific pattern fired, then run WFA on that subset.
**When to use:** The calibrate-patterns CLI command.
**Example:**
```typescript
function filterSignalsByPattern(
  tickerSignals: ReadonlyMap<string, readonly DailySignal[]>,
  pattern: PatternName,
): ReadonlyMap<string, readonly DailySignal[]> {
  const filtered = new Map<string, readonly DailySignal[]>();
  for (const [ticker, signals] of tickerSignals) {
    // Keep all signals but only allow entries on pattern-matching days
    // Non-matching days get compositeScore = 0 so they won't trigger entries
    const adjusted = signals.map(s =>
      s.pattern === pattern ? s : { ...s, compositeScore: 0 }
    );
    filtered.set(ticker, adjusted);
  }
  return filtered;
}
```

### Pattern 4: Insufficient Data Flag

**What:** When a pattern produces fewer than 100 signals across all tickers, flag it in the calibration report.
**When to use:** calibrate-patterns report output.
**Example:**
```typescript
interface PatternCalibrationResult {
  readonly pattern: PatternName;
  readonly signalCount: number;
  readonly insufficientData: boolean;  // signalCount < 100
  readonly wfaResult: WFAResult;
}
```

### Anti-Patterns to Avoid
- **Mutating PATTERN_THRESHOLDS at runtime:** Never assign to the `as const` object. Always merge via spread into a new local variable.
- **Breaking DailySignal backward compatibility:** The `pattern` field must be added as non-optional (with `null` default) rather than optional, to avoid undefined checks everywhere. Existing test helpers that create DailySignal will need updating.
- **Filtering out non-pattern signals entirely:** Don't remove days from the signal array. Instead, zero out compositeScore for non-matching days so the simulator's time logic (holding days, exits) still works correctly.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Statistical significance | Custom hypothesis testing | Simple signal count threshold (100) | Project is swing trading with ~3-5 trades/month; academic stat tests are overkill |
| SMA slope computation | Complex regression | Simple (SMA200[t] - SMA200[t-20]) / SMA200[t-20] | Linear slope over 20 bars is standard for trend direction |
| Pattern metrics aggregation | New metrics engine | Existing `computePatternStats()` in portfolio-simulator.ts | Already implements win rate, avg R:R, avg holding days per pattern |

**Key insight:** The infrastructure is already built. Phase 11 is wiring + tightening, not building new engines.

## Common Pitfalls

### Pitfall 1: Breaking Existing Tests
**What goes wrong:** Adding `pattern` field to DailySignal breaks every test that creates DailySignal objects without the field.
**Why it happens:** TypeScript will error on missing required fields.
**How to avoid:** Add `pattern: null` to all test helpers (`makeSignal`, `makeDateRange`). Do this first before any implementation.
**Warning signs:** TypeScript compilation errors in test files.

### Pitfall 2: Volume Rising Check Off-By-One
**What goes wrong:** Checking 3-bar rising volume but using wrong indices (e.g., including current bar in the average volume computation).
**Why it happens:** `volumes.slice(-3)` gives last 3 including current; need `volumes[n-2] < volumes[n-1] < volumes[n]` where n is the last index.
**How to avoid:** Write the test first with explicit 3-bar sequences: [100, 200, 300] passes, [300, 200, 100] fails, [100, 200, 200] fails (must be strictly rising).

### Pitfall 3: SMA200 Slope with Insufficient History
**What goes wrong:** Mean-reversion SMA200 slope check fails when the SMA200 array has fewer than 20 values (first 219 bars of data).
**Why it happens:** analyzeTechnical requires 200 bars minimum, but computing SMA200 slope at t-20 needs 220 bars.
**How to avoid:** Guard with `if (sma200Array.length < 21) return null` or pass SMA200 slope as part of IndicatorValues. The simpler approach: compute slope inside detectMeanReversion using a second SMA200 call or by passing the SMA200 array.

### Pitfall 4: Composite Score Zeroing vs Signal Removal
**What goes wrong:** When filtering signals by pattern for per-pattern WFA, removing non-matching signals from the array breaks the simulator's day-by-day progression (gaps in dates cause wrong holding day counts).
**Why it happens:** The simulator iterates all dates sequentially; missing dates break time calculations.
**How to avoid:** Keep all signals in the array. Set `compositeScore = 0` for non-matching signals so they never trigger entries, but exits and time progression work normally.

### Pitfall 5: PATTERN_THRESHOLDS Type After Override
**What goes wrong:** TypeScript `as const` makes all values `readonly` literals. Spreading overrides onto const values produces type mismatches.
**Why it happens:** `{ ...PATTERN_THRESHOLDS['breakout'], ...overrides?.['breakout'] }` has conflicting readonly/non-readonly types.
**How to avoid:** Cast the merged result or define the intermediate merged type explicitly. Or use a helper function that returns the correct type.

## Code Examples

### Tightened Breakout Detection (PC-02)
```typescript
// 3-bar rising volume check
function hasRisingVolume(volumes: readonly number[], bars: number): boolean {
  if (volumes.length < bars) return false;
  const start = volumes.length - bars;
  for (let i = start + 1; i < volumes.length; i++) {
    if (volumes[i] <= volumes[i - 1]) return false;
  }
  return true;
}

function detectBreakout(
  closes: readonly number[],
  highs: readonly number[],
  volumes: readonly number[],
  indicators: IndicatorValues,
  overrides?: Partial<typeof PATTERN_THRESHOLDS['breakout']>,
): DetectedPattern | null {
  const t = { ...PATTERN_THRESHOLDS['breakout'], ...overrides };

  // PC-02: RSI >= 55 (changed from 50)
  if (indicators.rsi < t.rsiMin) return null;

  // PC-02: 3-bar rising volume
  if (!hasRisingVolume(volumes, 3)) return null;

  // ... rest of detection logic
}
```

### Tightened Mean-Reversion with SMA200 Slope (PC-03)
```typescript
function detectMeanReversion(
  closes: readonly number[],
  indicators: IndicatorValues,
  sma200History?: readonly number[],  // optional: full SMA200 array
  overrides?: Partial<typeof PATTERN_THRESHOLDS['mean-reversion']>,
): DetectedPattern | null {
  const t = { ...PATTERN_THRESHOLDS['mean-reversion'], ...overrides };

  // PC-03: Rising SMA200 trend (slope over 20 bars)
  if (sma200History && sma200History.length >= 21) {
    const current = sma200History[sma200History.length - 1];
    const past = sma200History[sma200History.length - 21];
    if (current <= past) return null;  // SMA200 must be rising
  }

  // ... rest of detection logic
}
```

### Gap-and-Go Threshold Tightening (PC-04)
```typescript
// Simply change the default value:
'gap-and-go': {
  gapPct: 0.02,          // PC-04: min 2% gap (was 1.5%)
  volumeMultiplier: 1.5,
  atrMultiplier: 1.5,
},
```

### Injectable Thresholds Type (PC-05)
```typescript
// In types.ts
export type PatternThresholdOverrides = {
  readonly 'pullback-to-sma'?: Partial<{
    proximityPct: number;
    rsiMin: number;
    rsiMax: number;
    atrMultiplier: number;
  }>;
  readonly 'breakout'?: Partial<{
    lookbackDays: number;
    volumeMultiplier: number;
    rsiMin: number;
    atrMultiplier: number;
  }>;
  readonly 'mean-reversion'?: Partial<{
    rsiMax: number;
    belowSMA200Pct: number;
    atrMultiplier: number;
  }>;
  readonly 'gap-and-go'?: Partial<{
    gapPct: number;
    volumeMultiplier: number;
    atrMultiplier: number;
  }>;
  readonly 'trending-momentum'?: Partial<{
    rsiMin: number;
    rsiMax: number;
    maxDistAboveSMA50Pct: number;
    atrMultiplier: number;
  }>;
};
```

## State of the Art

| Old Approach (Current) | New Approach (Phase 11) | Impact |
|------------------------|------------------------|--------|
| `pattern: null` on all simulated trades | Pattern propagated from signal through trade | Per-pattern metrics become meaningful |
| `PATTERN_THRESHOLDS` as const, not injectable | Optional override params on all detection functions | Enables downstream optimizer (Phase 15) |
| Breakout: RSI >= 50, volume > 1.25x avg | RSI >= 55, 3-bar rising volume, volume > 1.25x | Reduces false breakout signals |
| Mean-reversion: no SMA200 trend check | Requires rising SMA200 (positive 20-bar slope) | Filters bear-market mean-reversion traps |
| Gap-and-go: 1.5% gap minimum | 2% gap minimum | Reduces noise from small gaps |

## Open Questions

1. **SMA200 slope lookback period for mean-reversion**
   - What we know: PC-03 says "rising SMA200" but doesn't specify lookback
   - What's unclear: 20-bar slope? 50-bar slope? Simple current > previous?
   - Recommendation: Use 20-bar slope (1 month of trading days). Simple, standard, and the default can be overridden via PC-05.

2. **Per-pattern WFA vs. per-pattern signal filtering**
   - What we know: PC-01 says "per-pattern WFA with win rate, signal count, avg R:R"
   - What's unclear: Should WFA train/test windows be per-pattern or should we run full WFA then filter trades by pattern?
   - Recommendation: Run full simulation (all patterns active) then compute PatternMetrics from the resulting trades. This is simpler and matches how the system actually operates. Add a separate "pattern isolation" mode that zeroes non-target patterns for deeper analysis.

3. **Breakout 3-bar rising volume: strict or inclusive?**
   - What we know: PC-02 says "3-bar rising volume"
   - What's unclear: Strictly monotonic (v[n-2] < v[n-1] < v[n]) or non-decreasing?
   - Recommendation: Strictly monotonic. Rising means each bar higher than the previous.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest (latest) |
| Config file | vitest.config.ts (project root) |
| Quick run command | `npx vitest run tests/analysis/technical.test.ts tests/backtest/portfolio-simulator.test.ts` |
| Full suite command | `npx vitest run` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| PC-01 | Per-pattern WFA with win rate, signal count, avg R:R | integration | `npx vitest run tests/backtest/pattern-calibration.test.ts -x` | Wave 0 |
| PC-02 | Breakout requires RSI >= 55 and 3-bar rising volume | unit | `npx vitest run tests/analysis/technical.test.ts -x` | Exists (extend) |
| PC-03 | Mean-reversion requires rising SMA200 | unit | `npx vitest run tests/analysis/technical.test.ts -x` | Exists (extend) |
| PC-04 | Gap-and-go requires min 2% gap | unit | `npx vitest run tests/analysis/technical.test.ts -x` | Exists (extend) |
| PC-05 | Pattern thresholds injectable via optional params | unit | `npx vitest run tests/analysis/technical.test.ts -x` | Exists (extend) |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/analysis/technical.test.ts tests/backtest/portfolio-simulator.test.ts`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/backtest/pattern-calibration.test.ts` -- covers PC-01 (per-pattern WFA, insufficient data flag)
- [ ] Update `makeSignal` helpers in existing test files to include `pattern: null` field
- [ ] Add PC-02/03/04 test cases to `tests/analysis/technical.test.ts`

## Sources

### Primary (HIGH confidence)
- Project source code: `src/analysis/technical.ts` -- current pattern detection with 5 patterns and PATTERN_THRESHOLDS
- Project source code: `src/backtest/types.ts` -- DailySignal type (missing pattern field), PatternMetrics type (ready for use)
- Project source code: `src/backtest/portfolio-simulator.ts` -- `pattern: null` placeholder, computePatternStats already implemented
- Project source code: `src/backtest/walk-forward.ts` -- WFA engine ready, accepts tickerSignals Map
- Project source code: `src/backtest/engine.ts` -- replayTechnical produces DailySignal without pattern
- Phase 10 decisions in STATE.md: "Pattern null on all trades until Phase 11 extends DailySignal"

### Secondary (MEDIUM confidence)
- REQUIREMENTS.md: PC-01 through PC-05 requirement definitions
- STATE.md: Blocker note "[Phase 11]: Pattern signal count may be insufficient (<100) for some patterns"

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- no new libraries, all changes in existing modules
- Architecture: HIGH -- infrastructure already built in Phase 10, clear extension points documented
- Pitfalls: HIGH -- based on direct code reading, type system will catch most issues
- Pattern tightening: HIGH -- requirements are specific (RSI >= 55, 3-bar, 2% gap, rising SMA200)

**Research date:** 2026-03-16
**Valid until:** 2026-04-16 (stable -- internal codebase, no external dependency changes)
