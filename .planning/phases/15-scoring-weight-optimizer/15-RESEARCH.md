# Phase 15: Scoring Weight Optimizer - Research

**Researched:** 2026-03-17
**Domain:** Combinatorial optimization / parameter sweep over composite scoring weights
**Confidence:** HIGH

## Summary

Phase 15 implements a grid sweep optimizer that searches over composite scoring weights and GO-threshold to maximize out-of-sample Sharpe ratio. The existing backtest infrastructure (portfolio simulator, walk-forward analysis, Sharpe computation) provides all the building blocks. The primary gap is that the current backtest engine (`engine.ts`) computes a simplified 2-factor composite (`tech*0.58 + regime*0.42`), while the optimizer needs to re-weight all 4 factors dynamically during the sweep.

The optimizer is a pure computation module -- it generates candidate weight combinations, runs WFA for each, collects OOS Sharpe, and produces an advisory report. It never writes to `config.json`. The sensitivity surface analysis checks that Sharpe remains stable at neighboring weight points, flagging overfitting when IS Sharpe exceeds 2x OOS Sharpe.

**Primary recommendation:** Build a `src/optimizer/` module with a grid generator, a sweep runner that reuses `simulatePortfolio` + `runWalkForward`, and a report formatter. Extend `DailySignal` to store all 4 sub-scores so the composite can be recomputed per-candidate without re-running the technical analysis.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| OPT-01 | Grid sweep over composite weights (0.05 steps, sum=1.0) with OOS Sharpe as target | Grid generator produces all valid 4-weight combos at 0.05 granularity. `simulatePortfolio` already uses `PortfolioSimConfig.goThreshold` for entry decisions. DailySignal needs extension to carry all 4 sub-scores for dynamic reweighting. |
| OPT-02 | GO-threshold co-optimized in 55-75 range alongside weights | Add goThreshold to the sweep grid (steps of 5 from 55-75 = 5 values). Each candidate = weights + goThreshold. |
| OPT-03 | Output is advisory-only report, never auto-writes to config.json | Formatter produces markdown/text report. CLI command outputs to stdout. No file-write logic. |
| OPT-04 | Sensitivity surface shows Sharpe stability at +/-0.05 weight changes, overfitting warning if IS > 2x OOS | Post-sweep analysis: for best candidate, check all +/-0.05 neighbors. Compute IS/OOS ratio; flag if IS Sharpe > 2x OOS Sharpe. |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| TypeScript | 5.7+ | Implementation language | Project standard |
| Vitest | 3.0+ | Test framework | Project standard |
| Zod | 3.24+ | Input validation for optimizer config | Project standard |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| (none) | - | - | No new dependencies needed |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Grid sweep | Genetic algorithm / Bayesian optimization | Grid is sufficient for 4 params. REQUIREMENTS.md explicitly defers GA to v2.1+. Grid is transparent, reproducible, and easy to validate. |
| Full 4-factor backtest replay | Synthetic re-weighting of stored sub-scores | Synthetic re-weighting is 100x faster (no re-running technical analysis). Sub-scores are deterministic for given OHLCV data. |

**Installation:**
```bash
# No new packages needed -- all infrastructure exists
```

## Architecture Patterns

### Recommended Project Structure
```
src/
  optimizer/
    types.ts          # OptimizerConfig, WeightCandidate, SweepResult, SensitivityPoint
    grid.ts           # generateWeightGrid(), generateGoThresholdRange()
    sweep.ts          # runSweep() -- orchestrates WFA for each candidate
    sensitivity.ts    # analyzeSensitivity() -- neighbor analysis + overfitting check
    report.ts         # formatOptimizerReport() -- advisory-only text output
tests/
  optimizer/
    grid.test.ts
    sweep.test.ts
    sensitivity.test.ts
    report.test.ts
```

### Pattern 1: Extended DailySignal for Multi-Factor Re-weighting

**What:** Extend `DailySignal` to store all 4 sub-scores (technical, fundamental, sentiment, regime) alongside the composite. The optimizer then recomputes composite as `w_t*tech + w_f*fund + w_s*sent + w_r*regime` for each candidate without re-running analysis.

**When to use:** Every optimizer run.

**Critical design choice:** The current `replayTechnical()` in `engine.ts` only produces `technicalScore` and `regimeScore`. For the optimizer, we need either:
- (A) A new `replayFullComposite()` that also computes fundamental and sentiment scores from historical data, OR
- (B) Accept the 2-factor limitation and optimize only tech/regime split

**Recommendation: Option (A) with a practical simplification.** Historical fundamental and sentiment data is not readily available from Yahoo Finance free tier (fundamentals are point-in-time quarterly, sentiment requires historical news). The practical approach is:

1. Store `technicalScore` and `regimeScore` in DailySignal (already done)
2. Add `fundamentalScore` and `sentimentScore` fields (default to fixed proxy values)
3. For the optimizer sweep, use the 2 real scores + 2 proxy scores
4. The optimizer report clearly discloses which factors use proxy data

**Even simpler alternative:** Optimize only over the 2 available factors (tech weight, regime weight) and the GO-threshold, but present results in terms of the full 4-factor framework. This is honest and avoids fake optimization over unavailable data.

```typescript
// Extended DailySignal for optimizer
interface OptimizerSignal extends DailySignal {
  readonly fundamentalScore: number;  // proxy or actual
  readonly sentimentScore: number;    // proxy or actual
}
```

### Pattern 2: Grid Generation with Sum-to-One Constraint

**What:** Generate all 4-tuples (w_tech, w_fund, w_sent, w_regime) where each is a multiple of 0.05, all >= 0, and sum = 1.0.

**When to use:** OPT-01 grid sweep.

**Math:** With 4 weights summing to 1.0 at 0.05 steps, this is a stars-and-bars problem. The number of combinations = C(20+3, 3) = C(23, 3) = 1771 weight combinations. With 5 GO-threshold values (55, 60, 65, 70, 75), total candidates = 1771 * 5 = 8855.

**Key constraint from requirements:** "3 free parameters" -- since 4 weights must sum to 1.0, only 3 are free (the 4th is determined). This confirms the 1771 count.

```typescript
interface WeightCandidate {
  readonly weights: ScoringWeights;
  readonly goThreshold: number;
}

function generateWeightGrid(step: number): ScoringWeights[] {
  const results: ScoringWeights[] = [];
  const steps = Math.round(1.0 / step); // 20 for step=0.05

  for (let t = 0; t <= steps; t++) {
    for (let f = 0; f <= steps - t; f++) {
      for (let s = 0; s <= steps - t - f; s++) {
        const r = steps - t - f - s;
        results.push({
          technical: t * step,
          fundamental: f * step,
          sentiment: s * step,
          regime: r * step,
        });
      }
    }
  }

  return results; // 1771 combinations
}
```

### Pattern 3: Advisory-Only Report (OPT-03)

**What:** The optimizer output is a formatted text report printed to stdout. It NEVER writes to config.json or any state file.

**When to use:** Always -- this is a hard requirement.

```typescript
interface SweepResult {
  readonly candidates: readonly CandidateResult[];
  readonly bestCandidate: CandidateResult;
  readonly sensitivitySurface: readonly SensitivityPoint[];
  readonly overfitWarning: boolean;
  readonly totalCandidates: number;
  readonly runDurationMs: number;
}

// Output goes to stdout, operator reviews and manually updates config.json
```

### Pattern 4: Sensitivity Surface (OPT-04)

**What:** After finding the best candidate, check all neighbors at +/-0.05 on each weight dimension. If Sharpe varies more than a threshold (e.g., >30% change), the surface is unstable. Flag overfitting if IS Sharpe > 2x OOS Sharpe.

**When to use:** Post-sweep analysis.

```typescript
interface SensitivityPoint {
  readonly weights: ScoringWeights;
  readonly goThreshold: number;
  readonly oosSharpe: number | null;
  readonly isSharpe: number | null;
  readonly isNeighborOfBest: boolean;
}

function isOverfit(isSharpe: number, oosSharpe: number): boolean {
  return isSharpe > 2 * oosSharpe;
}
```

### Anti-Patterns to Avoid
- **Auto-writing to config.json:** The optimizer must NEVER write results to config. Operator reviews and decides.
- **Optimizing over in-sample only:** Must use OOS Sharpe from WFA, not IS Sharpe, as the objective.
- **Ignoring null Sharpe values:** Many candidates will have null Sharpe (insufficient trades). These must be handled gracefully (rank last, not crash).
- **Running full WFA per candidate:** For 8855 candidates, full WFA with 504d train / 63d test is extremely expensive. Need to consider performance.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Portfolio simulation | Custom trade replay | `simulatePortfolio()` from `portfolio-simulator.ts` | Already handles position sizing, slippage, exits, metrics |
| Walk-forward analysis | Custom window rolling | `runWalkForward()` from `walk-forward.ts` | Already computes IS/OOS Sharpe, WFE |
| Sharpe ratio | Custom calculation | `sharpeRatio()` from `performance.ts` | Handles data gates, annualization |
| Weight validation | Manual sum check | Zod schema with `.refine(w => sum === 1.0)` | Consistent with project patterns |
| Report formatting | Custom string building | Follow `formatWFAReport()` pattern from `report.ts` | Consistent CLI output style |

**Key insight:** The entire simulation and metrics pipeline exists. The optimizer is purely an orchestration layer that generates candidates, runs existing simulation, and formats results.

## Common Pitfalls

### Pitfall 1: Performance -- Full WFA Per Candidate is Too Slow
**What goes wrong:** Running full WFA (504d train + 63d test, multiple windows) for each of 8855 candidates takes hours.
**Why it happens:** Each WFA run calls `simulatePortfolio` multiple times with O(n) signal processing per window.
**How to avoid:** Two options:
1. **Pre-compute signals once, re-weight dynamically.** Store all 4 sub-scores in DailySignal. For each candidate, recompute `compositeScore = w*scores` in O(n) without re-running technical analysis. This is the recommended approach.
2. **Coarse-then-fine search.** First sweep at 0.10 steps (286 weight combos * 5 thresholds = 1430), then refine top 10 at 0.05 steps.
**Warning signs:** Single candidate WFA takes >5 seconds. With 8855 candidates, that is 12+ hours.

### Pitfall 2: Floating Point Sum-to-One
**What goes wrong:** Weights generated at 0.05 steps may not sum to exactly 1.0 due to floating point.
**Why it happens:** `0.05 * 20 !== 1.0` in IEEE 754.
**How to avoid:** Generate weights as integer multiples (0-20), divide by 20 only when creating the ScoringWeights object. Validate sum with tolerance (e.g., `Math.abs(sum - 1.0) < 1e-10`).

### Pitfall 3: Overfitting to OOS
**What goes wrong:** Optimizing for OOS Sharpe is itself a form of overfitting when the same OOS data is used to select the best candidate.
**Why it happens:** Selection bias -- choosing the best of 8855 candidates on OOS data overfits to OOS.
**How to avoid:** The sensitivity surface (OPT-04) mitigates this. A truly robust parameter set will have stable Sharpe across neighbors. Also, the advisory-only nature (OPT-03) means the operator applies judgment before adopting results.

### Pitfall 4: Null Sharpe Handling
**What goes wrong:** Candidates with zero trades or insufficient data produce null Sharpe. Sorting/ranking breaks.
**Why it happens:** Extreme weight configurations (e.g., sentiment=1.0) produce very few or no entry signals.
**How to avoid:** Filter candidates with null OOS Sharpe to bottom of rankings. Report them separately as "insufficient data" candidates.

### Pitfall 5: The 2-Factor vs 4-Factor Gap
**What goes wrong:** Optimizing 4 weights when only 2 factors (technical, regime) have real historical data makes the optimization over fundamental/sentiment weights meaningless.
**Why it happens:** The backtest engine uses `replayTechnical()` which only produces tech + regime scores.
**How to avoid:** Be explicit about this limitation. Options:
1. Optimize only tech/regime split + GO-threshold (honest but limited)
2. Use proxy scores for fundamental/sentiment (e.g., neutral 50 for both), which effectively means only tech/regime weights matter
3. Accept that the optimizer validates the relative importance of the 2 available factors, and the fundamental/sentiment weights are set by domain judgment

**Recommendation:** Option 2 with full disclosure in the report. The proxy approach means the optimizer effectively explores `w_tech*techScore + w_regime*regimeScore + (w_fund+w_sent)*50`. This collapses fundamental+sentiment into a constant offset that shifts the composite up/down, affecting the GO-threshold interaction. This is still useful for finding the optimal tech/regime balance and GO-threshold.

## Code Examples

### Grid Generation (Pure Function)
```typescript
function generateCandidates(
  weightStep: number,
  goThresholdRange: { min: number; max: number; step: number },
): WeightCandidate[] {
  const weights = generateWeightGrid(weightStep);
  const thresholds: number[] = [];
  for (let t = goThresholdRange.min; t <= goThresholdRange.max; t += goThresholdRange.step) {
    thresholds.push(t);
  }

  const candidates: WeightCandidate[] = [];
  for (const w of weights) {
    for (const t of thresholds) {
      candidates.push({ weights: w, goThreshold: t });
    }
  }
  return candidates;
}
```

### Dynamic Re-weighting of Pre-computed Signals
```typescript
function reweightSignals(
  signals: readonly DailySignal[],
  weights: ScoringWeights,
): readonly DailySignal[] {
  return signals.map((s) => ({
    ...s,
    compositeScore:
      weights.technical * s.technicalScore +
      weights.regime * s.regimeScore +
      weights.fundamental * (s as OptimizerSignal).fundamentalScore +
      weights.sentiment * (s as OptimizerSignal).sentimentScore,
  }));
}
```

### Sweep Runner (Orchestration)
```typescript
async function runSweep(
  candidates: readonly WeightCandidate[],
  tickerSignals: ReadonlyMap<string, readonly DailySignal[]>,
  baseSimConfig: Omit<PortfolioSimConfig, 'goThreshold' | 'scoringWeights'>,
  wfaConfig: WFAConfig,
  regimeScores: readonly { date: string; score: number }[],
): Promise<SweepResult> {
  const results: CandidateResult[] = [];

  for (const candidate of candidates) {
    // Re-weight signals for this candidate
    const reweighted = reweightAllSignals(tickerSignals, candidate.weights);

    const simConfig: PortfolioSimConfig = {
      ...baseSimConfig,
      goThreshold: candidate.goThreshold,
      exitThreshold: 40,
      scoringWeights: candidate.weights,
    };

    const wfaResult = runWalkForward(wfaConfig, simConfig, reweighted, regimeScores);

    results.push({
      candidate,
      oosSharpe: wfaResult.aggregateOOSMetrics.sharpe,
      isSharpe: wfaResult.windows.length > 0
        ? wfaResult.windows[wfaResult.windows.length - 1].inSampleSharpe
        : null,
      totalOOSTrades: wfaResult.totalOOSTrades,
      avgWFE: wfaResult.avgWFE,
    });
  }

  // Sort by OOS Sharpe descending (nulls last)
  results.sort((a, b) => {
    if (a.oosSharpe === null && b.oosSharpe === null) return 0;
    if (a.oosSharpe === null) return 1;
    if (b.oosSharpe === null) return -1;
    return b.oosSharpe - a.oosSharpe;
  });

  return { candidates: results, bestCandidate: results[0], /* ... */ };
}
```

### CLI Command Pattern
```typescript
program
  .command('optimize-weights')
  .description('Grid sweep over composite weights and GO-threshold (advisory only)')
  .option('--tickers <tickers>', 'Comma-separated ticker list')
  .option('--top <number>', 'Use top N tickers from universe', '20')
  .option('--weight-step <step>', 'Weight grid step size', '0.05')
  .option('--go-min <min>', 'GO-threshold minimum', '55')
  .option('--go-max <max>', 'GO-threshold maximum', '75')
  .option('--go-step <step>', 'GO-threshold step', '5')
  .option('--cash <amount>', 'Starting cash', '45000')
  .action(async (opts) => { /* ... */ });
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Fixed weights (0.35/0.30/0.10/0.25) | Data-driven weight optimization | Phase 15 | Weights become evidence-based, not gut-based |
| Single GO-threshold per regime | Co-optimized threshold | Phase 15 | Threshold tuned alongside weights for best combined performance |
| Trust-the-weights approach | Sensitivity surface validation | Phase 15 | Overfitting detection prevents false confidence |

**Deprecated/outdated:**
- The 2-factor backtest composite (tech*0.58 + regime*0.42) was a simplification for Phase 10. The optimizer should use all available sub-scores.

## Open Questions

1. **How to handle the fundamental/sentiment data gap?**
   - What we know: Only technical and regime scores are available in historical replay. Fundamental data is point-in-time quarterly. Sentiment requires historical news (not available).
   - What's unclear: Whether optimizing over 2 real + 2 proxy factors provides meaningful results for the 4-factor live system.
   - Recommendation: Use proxy scores (neutral 50) for fundamental and sentiment. The optimizer effectively finds the optimal tech/regime balance and GO-threshold. Disclose this limitation prominently in the report. The operator can adjust fundamental/sentiment weights using domain judgment.

2. **Performance budget for full sweep?**
   - What we know: Single WFA run for 20 tickers with 504d/63d windows takes ~5-30 seconds depending on data volume.
   - What's unclear: Exact runtime for 8855 candidates.
   - Recommendation: Implement progress reporting (stderr). Consider coarse-then-fine if runtime exceeds 30 minutes. Pre-compute signals once, reweight dynamically.

3. **Should the optimizer use the simplified WFA or full WFA?**
   - What we know: Full WFA (multi-window) is more robust but slower. Using only the last OOS window is faster but less representative.
   - Recommendation: Use full WFA with aggregated OOS metrics. The existing `runWalkForward` already does this correctly.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest 3.0+ |
| Config file | vitest implicit config (package.json scripts) |
| Quick run command | `npx vitest run tests/optimizer/` |
| Full suite command | `npx vitest run` |

### Phase Requirements -> Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| OPT-01 | Grid produces all valid weight combos summing to 1.0 at 0.05 steps | unit | `npx vitest run tests/optimizer/grid.test.ts -t "weight grid"` | Wave 0 |
| OPT-01 | Sweep runner produces ranked results by OOS Sharpe | unit | `npx vitest run tests/optimizer/sweep.test.ts -t "ranked"` | Wave 0 |
| OPT-02 | GO-threshold range 55-75 included in candidates | unit | `npx vitest run tests/optimizer/grid.test.ts -t "threshold"` | Wave 0 |
| OPT-03 | Report formatter produces text output, no file writes | unit | `npx vitest run tests/optimizer/report.test.ts -t "advisory"` | Wave 0 |
| OPT-04 | Sensitivity surface checks +/-0.05 neighbors | unit | `npx vitest run tests/optimizer/sensitivity.test.ts -t "neighbors"` | Wave 0 |
| OPT-04 | Overfitting warning when IS > 2x OOS Sharpe | unit | `npx vitest run tests/optimizer/sensitivity.test.ts -t "overfit"` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/optimizer/`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/optimizer/grid.test.ts` -- covers OPT-01, OPT-02 (grid generation)
- [ ] `tests/optimizer/sweep.test.ts` -- covers OPT-01 (sweep orchestration with mock WFA)
- [ ] `tests/optimizer/sensitivity.test.ts` -- covers OPT-04 (neighbor analysis, overfit detection)
- [ ] `tests/optimizer/report.test.ts` -- covers OPT-03 (advisory report formatting)

## Sources

### Primary (HIGH confidence)
- Codebase analysis: `src/backtest/portfolio-simulator.ts` -- SimulatePortfolio API, PortfolioSimConfig interface
- Codebase analysis: `src/backtest/walk-forward.ts` -- WFA runner, WFE computation
- Codebase analysis: `src/backtest/engine.ts` -- replayTechnical, 2-factor composite (tech*0.58 + regime*0.42)
- Codebase analysis: `src/decision/scoring.ts` -- computeCompositeScore with 4-factor weights
- Codebase analysis: `src/decision/types.ts` -- ScoringWeights interface (fundamental, technical, sentiment, regime)
- Codebase analysis: `src/config/schema.ts` -- Config schema with scoringWeights defaults
- Codebase analysis: `src/backtest/types.ts` -- DailySignal (only has technicalScore + regimeScore)
- Codebase analysis: `src/backtest/report.ts` -- Report formatting patterns, PatternCalibrationResult

### Secondary (MEDIUM confidence)
- Combinatorics: Stars-and-bars for 4 non-negative integers summing to 20 = C(23,3) = 1771 (mathematical fact)
- Performance estimate: WFA runtime based on existing CLI usage patterns

### Tertiary (LOW confidence)
- Runtime estimates for full 8855-candidate sweep (depends on hardware, data volume)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - No new dependencies, reuses existing infrastructure entirely
- Architecture: HIGH - Clear decomposition into grid/sweep/sensitivity/report modules, follows existing patterns
- Pitfalls: HIGH - Performance and data-gap pitfalls are well-understood from codebase analysis
- Open questions: MEDIUM - The fundamental/sentiment proxy approach is pragmatic but may limit optimizer value

**Research date:** 2026-03-17
**Valid until:** 2026-04-17 (stable domain, no external dependency changes expected)
