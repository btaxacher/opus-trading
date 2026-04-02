# Phase 13: Fundamentals & Regime Improvement - Research

**Researched:** 2026-03-17
**Domain:** Fundamental scoring (FCF Yield, sector-relative P/E, insider integration) + Regime detection (breadth indicator, asymmetric confirmation, hysteresis)
**Confidence:** HIGH

## Summary

Phase 13 modifies two existing modules -- `src/analysis/fundamental.ts` (valuation scoring) and `src/analysis/regime.ts` (breadth + confirmation logic) -- plus integrates the existing `src/analysis/insider.ts` score into the composite scorecard via `src/decision/scoring.ts`. All data sources needed are already available: Yahoo Finance provides `enterpriseValue` and `freeCashflow` via `quoteSummary` (defaultKeyStatistics + financialData modules), P/E ratios are already fetched, and the universe.json has sector classifications for 146 stocks across 10 sectors.

The breadth indicator change (REG-01) faces a constraint: ^SPXA200R is NOT available on Yahoo Finance API. Verified by live API test -- the ticker returns undefined. The advance-decline tickers (C:ISSU, C:ISSQ) are also not fetchable via yahoo-finance2. The best improvement over RSP/SPY is to compute breadth from the universe itself: fetch SMA200 for all 146 stocks and calculate the percentage trading above their 200-day MA. This is computationally heavier but uses data already available.

**Primary recommendation:** Use feature flags (`v2_fundamental_scoring`, `v2_regime_detection`) for all changes. Compute FCF Yield from Yahoo Finance quoteSummary data (already fetched). Build sector P/E medians from universe stocks. Compute breadth internally from universe SMA200 data. Insider score integrates as a 5th composite weight or additive bonus capped at +5 points.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| FUND-01 | FCF Yield (FCF/EV) as primary value indicator with isFinite() guard | Yahoo Finance provides both `freeCashflow` and `enterpriseValue` via quoteSummary. Replace P/FCF scoring with FCF/EV in `computeValuationScore()`. |
| FUND-02 | P/E scoring uses z-score vs sector median instead of absolute thresholds | Universe has 10 sectors (6-36 stocks each). Compute sector median P/E from universe, then z-score = (stock_PE - median) / MAD. |
| FUND-03 | Insider Activity Score integrated into composite scorecard (not advisory-only) | `computeInsiderScore()` already returns 0-100 score. Add as bonus to composite or as 5th weight factor. |
| REG-01 | Better breadth indicator replacing RSP/SPY ratio | ^SPXA200R unavailable on Yahoo Finance (verified). Compute internally: % of universe stocks above their SMA200. Fallback to RSP/SPY if data unavailable. |
| REG-02 | Asymmetric confirmation: downgrade 1-2 days, upgrade 3 days | Modify `updateRegimeState()` to accept direction-aware confirmation days parameter. |
| REG-03 | Hysteresis +/-2 points on GO-threshold to prevent oscillation | Add buffer logic to `getGoThreshold()` or `scoreToDecision()` based on previous decision state. |
</phase_requirements>

## Standard Stack

### Core (already installed)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| yahoo-finance2 | installed | EV, FCF, P/E, SMA200 data | Primary data source, no rate limits |
| vitest | installed | Unit testing | Already used project-wide |
| zod | installed | Schema validation | Already used for all data types |

### Supporting (already installed)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| FMP API | via fetch | Insider trades, fallback fundamentals | Already integrated in `src/data/fmp.ts` |
| write-file-atomic | installed | Regime state persistence | Already used in regime.ts |

### No new dependencies needed
This phase modifies existing modules using existing data sources. No new npm packages required.

## Architecture Patterns

### Recommended Changes Map

```
src/
  analysis/
    fundamental.ts      # MODIFY: FCF Yield scoring, sector-relative P/E
    regime.ts           # MODIFY: breadth computation, asymmetric confirmation
    insider.ts          # NO CHANGE: already returns 0-100 score
    types.ts            # MODIFY: update FundamentalScore interface for FCF yield
  data/
    yahoo-fundamentals.ts  # MODIFY: fetch EV + FCF from quoteSummary
    fmp.ts              # MINOR: add EV field to FMPKeyMetrics if needed
  decision/
    scoring.ts          # MODIFY: integrate insider score, add hysteresis
    types.ts            # MODIFY: update ScoringWeights if adding insider weight
  config/
    schema.ts           # MODIFY: add regime confirmation config
  utils/
    feature-flags.ts    # NO CHANGE: use existing isFeatureEnabled()
```

### Pattern 1: FCF Yield Computation (FUND-01)
**What:** Replace P/FCF ratio scoring with FCF/EV yield
**When to use:** In `computeValuationScore()` when feature flag `v2_fundamental_scoring` is enabled

```typescript
// FCF Yield = FreeCashFlow / EnterpriseValue
// Higher is better (value indicator)
function computeFCFYield(freeCashflow: number | null, enterpriseValue: number | null): number | null {
  if (freeCashflow === null || enterpriseValue === null) return null;
  if (!isFinite(freeCashflow) || !isFinite(enterpriseValue)) return null;
  if (enterpriseValue <= 0) return null; // negative EV edge case
  return freeCashflow / enterpriseValue;
}

// Scoring: FCF Yield > 8% = 10pts, > 4% = 5pts, negative = 0pts
```

### Pattern 2: Sector-Relative P/E Z-Score (FUND-02)
**What:** Score P/E against sector median using z-score
**When to use:** In `computeValuationScore()` when feature flag active

```typescript
// z-score = (stock_PE - sector_median_PE) / sector_MAD
// MAD = Median Absolute Deviation (robust to outliers)
// Score: z < -1.0 = 10pts (cheap), -1 to 0 = 5pts, 0+ = 0pts
function computeSectorRelativePE(
  stockPE: number,
  sectorPEs: readonly number[],
): { zScore: number; sectorMedian: number } {
  const sorted = [...sectorPEs].filter(pe => pe > 0).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const mad = computeMAD(sorted, median);
  const zScore = mad > 0 ? (stockPE - median) / mad : 0;
  return { zScore, sectorMedian: median };
}
```

### Pattern 3: Insider Score Integration (FUND-03)
**What:** Add insider score to composite calculation
**Options considered:**
- **Option A: 5th weight factor** -- Add `insider: 0.05` weight, reduce others proportionally. Cleanest but requires rebalancing all weights.
- **Option B: Additive bonus** -- Add insider_score * 0.05 (max +5 pts) to composite total. Simpler, no weight rebalancing needed.

**Recommendation: Option B (additive bonus).** Insider activity is sporadic (most stocks have zero insider purchases in 90 days), so making it a weighted component would systematically penalize stocks without insider buying. A bonus that rewards insider purchasing without penalizing its absence is more appropriate. Cap at +5 points to prevent excessive influence.

```typescript
// In computeCompositeScore or buildScorecard:
const insiderBonus = insiderActivity
  ? Math.min(insiderActivity.score * 0.05, 5)
  : 0;
const adjustedTotal = total + insiderBonus;
```

### Pattern 4: Improved Breadth Indicator (REG-01)
**What:** Replace RSP/SPY ratio with % of universe stocks above SMA200
**Why RSP/SPY is suboptimal:** RSP/SPY ratio of ~0.29 (194/669) is not intuitive as a breadth signal -- the current threshold of 0.98 never fires because RSP/SPY is always ~0.3, not ~1.0. This signal is effectively dead.

**Implementation:** Compute breadth from universe stocks:
```typescript
// Fetch SMA200 for all universe stocks (or a sample)
// breadthRatio = count(close > sma200) / totalStocks
// Threshold: > 0.60 = bullish breadth signal
```

**Performance concern:** Fetching 146 stocks' SMA200 is expensive. Mitigation:
- Cache aggressively (24h TTL for SMA200)
- Use daily OHLCV data already fetched during `screen-universe`
- Fallback to RSP/SPY if data unavailable
- Consider sampling top-50 stocks by market cap for speed

### Pattern 5: Asymmetric Confirmation (REG-02)
**What:** Downgrade regimes faster (1-2 days) than upgrades (3 days)
**Why:** Risk management principle -- protect capital quickly, be cautious adding risk

```typescript
function getConfirmationDays(
  currentRegime: RegimeName,
  newRegime: RegimeName,
): number {
  const REGIME_ORDER: Record<RegimeName, number> = {
    RISK_ON: 4, TRANSITION_UP: 3, VOLATILE: 2, TRANSITION_DOWN: 1, RISK_OFF: 0,
  };
  const isDowngrade = REGIME_ORDER[newRegime] < REGIME_ORDER[currentRegime];
  return isDowngrade ? 2 : 3; // faster downgrade, slower upgrade
}
```

### Pattern 6: GO-Threshold Hysteresis (REG-03)
**What:** +/-2 point buffer on GO-threshold to prevent oscillation
**When:** A stock's composite score oscillates around the GO threshold between sessions

```typescript
// If previous decision was 'go', lower threshold by 2 (sticky GO)
// If previous decision was 'hold', raise threshold by 2 (harder to enter)
function getGoThresholdWithHysteresis(
  regime: RegimeName,
  previousDecision: ScoringDecision | null,
): number {
  const base = REGIME_GO_THRESHOLD[regime];
  if (previousDecision === 'go') return base - 2;     // keep going
  if (previousDecision === 'hold') return base + 2;   // harder to flip
  return base;
}
```

### Anti-Patterns to Avoid
- **Mutating existing scoring functions:** Always create new v2 functions and switch via feature flag, keeping v1 intact
- **Hardcoding sector medians:** Must compute dynamically from universe data -- sectors change composition
- **Ignoring negative EV:** Companies with more cash than market cap have negative EV. isFinite() guard plus skip scoring
- **Fetching breadth data synchronously per stock:** Breadth is market-level, compute once per session and cache

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Median/MAD statistics | Custom sort-based median | Simple array median function | Edge cases (even/odd length, empty arrays) |
| Feature flag toggling | Ad-hoc if/else | Existing `isFeatureEnabled()` utility | Consistent pattern across codebase |
| Data caching | Custom cache | Existing `getCached()` with TTL | Already handles TTL, file I/O, JSON parse |

## Common Pitfalls

### Pitfall 1: Negative Enterprise Value
**What goes wrong:** Companies with more cash than market cap + debt have negative EV. FCF/EV would produce a misleading negative yield.
**Why it happens:** Mostly small biotech/cash-shell companies, but can occur in universe.
**How to avoid:** Guard with `enterpriseValue <= 0` check, return null for FCF yield.
**Warning signs:** isFinite() returning false, or yield > 100%.

### Pitfall 2: Insufficient Sector Sample for P/E Median
**What goes wrong:** Some sectors have only 6-7 stocks. If half have null P/E (negative earnings), the sample is too small for a meaningful median.
**Why it happens:** Healthcare/biotech companies often have no earnings.
**How to avoid:** Require minimum 3 valid P/E values per sector. Fall back to absolute thresholds if insufficient data.
**Warning signs:** Sector median computed from <3 data points.

### Pitfall 3: Breadth Computation Performance
**What goes wrong:** Fetching SMA200 for 146 stocks every session could take 30+ seconds and risk rate limiting.
**Why it happens:** Yahoo Finance throttles aggressive parallel requests.
**How to avoid:** Batch with concurrency limit (5 parallel), cache results for 24h, reuse data from screen-universe runs.
**Warning signs:** Regime analysis taking >60 seconds.

### Pitfall 4: RSP/SPY Breadth Ratio Bug
**What goes wrong:** Current breadth threshold is `breadthRatio > 0.98` but RSP/SPY ratio is ~0.29 (194/669). This signal NEVER fires as bullish.
**Why it happens:** The threshold assumes ratio ~1.0 (equal vs cap-weighted performance), but the absolute price ratio is ~0.29.
**How to avoid:** The new breadth computation (% above SMA200) naturally produces 0-1 values. Set threshold at 0.60.
**Warning signs:** Existing tests pass despite this bug because tests construct synthetic data.

### Pitfall 5: Hysteresis State Persistence
**What goes wrong:** GO-threshold hysteresis needs to know the previous decision, but decisions are per-stock, per-session.
**Why it happens:** Current scoring is stateless -- each scorecard computed independently.
**How to avoid:** Read from scorecard cache (`state/last-scorecard-{TICKER}.json`) for previous decision. If no cache, use base threshold (no hysteresis).
**Warning signs:** Decisions flipping every session for borderline stocks.

### Pitfall 6: Insider Score Penalizing No-Activity Stocks
**What goes wrong:** If insider score becomes a weighted component (not bonus), stocks without insider buying get 0 for that component, systematically lowering their composite.
**Why it happens:** Most stocks have zero insider purchases in any 90-day window.
**How to avoid:** Use additive bonus model (Option B), not weighted component.
**Warning signs:** Average composite scores dropping across universe after integration.

## Code Examples

### Fetching EV + FCF from Yahoo Finance (verified working)
```typescript
// Source: Live API test on yahoo-finance2 (verified 2026-03-17)
const yf = new YahooFinance({ suppressNotices: ['yahooSurvey'] });
const data = await yf.quoteSummary('AAPL', {
  modules: ['defaultKeyStatistics', 'financialData'],
});

const enterpriseValue = data.defaultKeyStatistics?.enterpriseValue;  // 3735287758848
const freeCashflow = data.financialData?.freeCashflow;                // 106312753152
const fcfYield = freeCashflow / enterpriseValue;                      // ~0.0285 (2.85%)
```

### Existing Feature Flag Pattern (from sentiment.ts)
```typescript
// Source: src/analysis/sentiment.ts
import { isFeatureEnabled } from '../utils/feature-flags.js';

const score = isFeatureEnabled(config, 'v2_sentiment_nlp')
  ? computeNLPScore(headlines, config)
  : computeLegacyScore(headlines);
```

### Current Regime Confirmation (3-day fixed)
```typescript
// Source: src/analysis/regime.ts line 178
if (newPendingDays >= 3) {
  // Transition confirmed
  return { currentRegime: newRegime, ... };
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| P/FCF ratio (absolute) | FCF Yield (FCF/EV) | This phase | Better value signal, works across sectors |
| Absolute P/E thresholds (15, 25) | Sector-relative z-score | This phase | Tech stocks no longer penalized vs utilities |
| Insider as advisory-only | Insider as additive bonus | This phase | Material insider buying improves score |
| RSP/SPY breadth (broken ~0.29) | % universe above SMA200 | This phase | Actually functional breadth signal |
| Symmetric 3-day confirmation | Asymmetric (2d down, 3d up) | This phase | Faster risk protection |
| Fixed GO-threshold | Hysteresis +/-2 buffer | This phase | Reduces whipsaw decisions |

## Open Questions

1. **Breadth computation frequency**
   - What we know: Computing SMA200 for 146 stocks is expensive (API calls + computation)
   - What's unclear: Should it run every session or only in morning briefing?
   - Recommendation: Compute once per day (morning briefing), cache result. Use cached breadth for midday/evening.

2. **Insider bonus cap value**
   - What we know: Insider scores range 0-100, proposed cap is +5 points on composite
   - What's unclear: Is +5 too much or too little? Could distort scoring.
   - Recommendation: Start with +5 cap (max 5% influence on 100-point composite). Can tune in Phase 15 optimizer.

3. **Sector P/E data freshness**
   - What we know: Need P/E for all sector peers to compute median
   - What's unclear: How often to refresh sector medians? Every score-idea call or cache daily?
   - Recommendation: Cache sector medians for 24h. P/E ratios don't change significantly intraday.

4. **Hysteresis state source**
   - What we know: Need previous decision per ticker for hysteresis
   - What's unclear: Scorecard cache exists but TTL is 1h -- may expire between sessions
   - Recommendation: Extend scorecard cache TTL to 24h, or store previous decisions in a separate lightweight file.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest (installed) |
| Config file | vitest.config.ts (exists) |
| Quick run command | `npx vitest run tests/analysis/fundamental.test.ts tests/analysis/regime.test.ts tests/decision/scoring.test.ts` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| FUND-01 | FCF Yield scoring with isFinite guard | unit | `npx vitest run tests/analysis/fundamental.test.ts -t "fcfYield"` | Needs new tests |
| FUND-02 | Sector-relative P/E z-score | unit | `npx vitest run tests/analysis/fundamental.test.ts -t "sectorRelative"` | Needs new tests |
| FUND-03 | Insider score in composite | unit | `npx vitest run tests/decision/scoring.test.ts -t "insider"` | Needs new tests |
| REG-01 | Breadth from universe SMA200 | unit | `npx vitest run tests/analysis/regime.test.ts -t "breadth"` | Needs new tests |
| REG-02 | Asymmetric confirmation | unit | `npx vitest run tests/analysis/regime.test.ts -t "asymmetric"` | Needs new tests |
| REG-03 | GO-threshold hysteresis | unit | `npx vitest run tests/decision/scoring.test.ts -t "hysteresis"` | Needs new tests |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/analysis/fundamental.test.ts tests/analysis/regime.test.ts tests/decision/scoring.test.ts`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] New tests for FCF Yield computation + isFinite guard edge cases
- [ ] New tests for sector-relative P/E z-score (including <3 samples fallback)
- [ ] New tests for insider bonus integration in composite score
- [ ] New tests for universe-based breadth computation
- [ ] New tests for asymmetric regime confirmation (2d down, 3d up)
- [ ] New tests for GO-threshold hysteresis (+/-2 buffer)
- [ ] Existing tests must still pass with feature flags OFF (v1 behavior preserved)

## Sources

### Primary (HIGH confidence)
- Live API test: yahoo-finance2 `quoteSummary('AAPL', { modules: ['defaultKeyStatistics', 'financialData'] })` -- confirmed `enterpriseValue` and `freeCashflow` fields available
- Live API test: `^SPXA200R` -- confirmed NOT available via yahoo-finance2 quote()
- Live API test: RSP/SPY prices -- confirmed ratio ~0.29 (not ~1.0 as threshold assumes)
- Source code: `src/analysis/fundamental.ts`, `src/analysis/regime.ts`, `src/analysis/insider.ts`, `src/decision/scoring.ts`
- `data/universe.json` -- 146 stocks across 10 sectors (6-36 per sector)

### Secondary (MEDIUM confidence)
- [Yahoo Finance API survey notice](https://github.com/gadicc/yahoo-finance2/issues/764) -- yahoo-finance2 actively maintained
- [FMP Enterprise Values API](https://site.financialmodelingprep.com/developer/docs/stable/enterprise-values) -- fallback EV source
- [MacroMicro S&P 500 breadth](https://en.macromicro.me/series/22718/sp-500-200ma-breadth) -- reference for breadth methodology

### Tertiary (LOW confidence)
- Breadth threshold of 0.60 for "bullish" -- based on market convention (60%+ stocks above SMA200 = healthy market), needs validation in backtesting (Phase 15)

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - all libraries already installed and verified via live API tests
- Architecture: HIGH - modifying existing modules with clear interfaces, feature flag pattern established
- Pitfalls: HIGH - identified through code analysis (RSP/SPY bug) and live API testing (^SPXA200R unavailability)
- Data availability: HIGH - verified EV, FCF, P/E all available from Yahoo Finance quoteSummary

**Research date:** 2026-03-17
**Valid until:** 2026-04-17 (stable -- no external API changes expected)
