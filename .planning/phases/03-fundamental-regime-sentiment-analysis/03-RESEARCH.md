# Phase 3: Fundamental, Regime & Sentiment Analysis - Research

**Researched:** 2026-03-15
**Domain:** Financial data APIs, market regime classification, news sentiment scoring
**Confidence:** MEDIUM-HIGH

## Summary

Phase 3 adds three new analysis modules: fundamental analysis via Financial Modeling Prep (FMP) API, market regime classification using Yahoo Finance data for indices/VIX/yields, and news sentiment via Finnhub API. All three modules follow the same architectural patterns established in Phase 2 (pure functions, Zod-validated external data, readonly interfaces, caching via `getCached`).

The biggest integration risk is API rate limits: FMP free tier allows 250 calls/day, Finnhub allows 60 calls/minute. The existing cache infrastructure (24h TTL for fundamentals, 1h for news) already addresses this. Regime classification uses Yahoo Finance (already integrated) for index, VIX, and yield curve data, requiring no new API dependency.

**Primary recommendation:** Use direct HTTP fetch with `node-fetch` or native `fetch` for FMP and Finnhub APIs (no npm wrapper libraries needed -- they are poorly maintained). Validate all responses with Zod schemas. Regime state persists in `state/regime.json` to track the 3-day confirmation requirement.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| FUND-01 | Fetch financial data from FMP (Revenue, Margins, ROIC, Debt, FCF) | FMP API v3 endpoints: income-statement, key-metrics, cash-flow-statement. Free tier 250 calls/day with 24h cache. |
| FUND-02 | Compute Fundamental Score (0-100): Quality (0-40) + Growth (0-30) + Valuation (0-30) | Pure scoring function consuming validated FMP data. Sub-scores use standard financial ratios. |
| FUND-03 | Detect Red Flags (negative FCF, rising debt, margin erosion) | Compare current vs prior period data from FMP income-statement and cash-flow-statement. |
| FUND-04 | Check next earnings date, flag positions over earnings | FMP earnings-calendar endpoint. Simple date comparison logic. |
| RGME-01 | Classify market regime: RISK_ON, RISK_OFF, TRANSITION_UP, TRANSITION_DOWN, VOLATILE | Composite signal from S&P 500 vs 200-SMA, VIX level, yield curve spread, market breadth proxy. |
| RGME-02 | Regime based on: Index vs 200-SMA, VIX, yield curve, market breadth | Yahoo Finance provides ^GSPC (S&P), ^VIX, ^TNX (10Y), ^IRX (13W). Breadth approximated via RSP/SPY ratio. |
| RGME-03 | Regime sets exposure cap (40-90%) | Lookup table mapping RegimeName to max exposure percentage. |
| RGME-04 | Regime change requires 3 consecutive days confirmation | Persistent regime state file with pending regime and confirmation counter. |
| SENT-01 | Fetch news headlines for watchlist stocks | Finnhub company-news endpoint. Free tier 60 calls/min with 1h cache. |
| SENT-02 | Score sentiment (-100 to +100) from headlines | Claude-based scoring via structured prompt. Headlines formatted and scored by LLM at runtime. |
| SENT-03 | Identify material events (earnings, M&A, management changes, regulatory) | Keyword/category detection from Finnhub news category field + headline text matching. |
| SENT-04 | Negative material events can veto entry | Boolean veto flag in sentiment result, consumed by decision engine in Phase 4. |
</phase_requirements>

## Standard Stack

### Core (already installed)
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| yahoo-finance2 | ^3.13.2 | VIX, index, yield data for regime | Already used for price data in Phase 1 |
| zod | ^3.24.0 | API response validation | Already used throughout project |
| commander | ^14.0.3 | CLI commands | Already used for CLI |

### Supporting (no new npm dependencies needed)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| Node native `fetch` | Built-in (Node 18+) | HTTP calls to FMP and Finnhub | All external API calls to FMP/Finnhub |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Native fetch for FMP | `financialmodelingprep` npm | npm package last updated 2021, poorly typed, adds dependency for simple REST calls |
| Native fetch for Finnhub | `finnhub` or `finnhub-ts` npm | Official `finnhub` uses callbacks not promises; `finnhub-ts` has sparse maintenance |
| FRED API for yield curve | Yahoo Finance ^TNX, ^IRX | Yahoo already integrated, fewer API keys to manage, slight data delay acceptable |

**No new npm packages needed.** Node 18+ native `fetch` handles FMP and Finnhub REST calls. All validation via Zod schemas.

## Architecture Patterns

### Recommended Project Structure
```
src/
  analysis/
    fundamental.ts       # FMP data fetching + fundamental scoring (FUND-01..04)
    regime.ts            # Regime classification logic (RGME-01..04)
    sentiment.ts         # Finnhub news fetching + sentiment scoring (SENT-01..04)
    types.ts             # Extended with FundamentalResult, RegimeResult, SentimentResult
  data/
    fmp.ts               # FMP API client (fetch + Zod validation + caching)
    finnhub.ts           # Finnhub API client (fetch + Zod validation + caching)
    cache.ts             # Existing - reused as-is
    yahoo.ts             # Existing - extended with fetchVIX, fetchIndex, fetchYield
  config/
    schema.ts            # Extended with FMP/Finnhub API key fields
state/
  regime.json            # Persistent regime state (current regime + confirmation tracking)
```

### Pattern 1: API Client with Zod Validation (matches existing yahoo.ts)
**What:** Thin API client that fetches, validates with Zod, and caches
**When to use:** Every external API call
**Example:**
```typescript
// Source: Established project pattern from src/data/yahoo.ts
const FMPIncomeStatementSchema = z.array(z.object({
  date: z.string(),
  revenue: z.number(),
  grossProfit: z.number(),
  grossProfitRatio: z.number(),
  operatingIncome: z.number(),
  operatingIncomeRatio: z.number(),
  netIncome: z.number(),
  netIncomeRatio: z.number(),
  // ... additional fields
}));

export async function fetchIncomeStatement(
  ticker: string,
  config: Config,
): Promise<FMPIncomeStatement[]> {
  const cacheDir = config.paths.cache;
  const cacheKey = `fmp-income-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    const apiKey = config.api.fmpApiKey;
    if (!apiKey) throw new Error('FMP_API_KEY not configured');

    const url = `https://financialmodelingprep.com/api/v3/income-statement/${ticker}?limit=5&apikey=${apiKey}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`FMP API error: ${res.status}`);
    const raw = await res.json();
    return FMPIncomeStatementSchema.parse(raw);
  });
}
```

### Pattern 2: Pure Scoring Functions (matches existing technical.ts)
**What:** Deterministic functions that compute scores from validated data
**When to use:** All scoring logic (fundamental score, regime classification)
**Example:**
```typescript
// Fundamental scoring - pure function, no side effects
export function computeFundamentalScore(
  income: readonly FMPIncomeStatement[],
  metrics: readonly FMPKeyMetrics[],
  cashFlow: readonly FMPCashFlowStatement[],
): FundamentalScore {
  const quality = computeQualityScore(income, metrics);   // 0-40
  const growth = computeGrowthScore(income);               // 0-30
  const valuation = computeValuationScore(metrics);         // 0-30
  return { total: quality + growth + valuation, quality, growth, valuation };
}
```

### Pattern 3: Stateful Regime with Confirmation Counter
**What:** Regime state persisted to disk, changes require 3 consecutive days of the same signal
**When to use:** Regime classification only
**Example:**
```typescript
interface RegimeState {
  readonly currentRegime: RegimeName;
  readonly confirmedAt: string;         // ISO date
  readonly pendingRegime: RegimeName | null;
  readonly pendingDays: number;         // 0-2 while confirming
  readonly exposureCap: number;         // 40-90
  readonly signals: RegimeSignals;      // raw signal values
}
```

### Anti-Patterns to Avoid
- **Calling FMP without caching:** 250 calls/day limit will be exhausted quickly. Always use getCached with 24h TTL.
- **Hardcoding API keys:** Use config.api.fmpApiKey and config.api.finnhubApiKey from environment/config.
- **Mutating regime state:** Read old state, compute new state immutably, write atomically (existing project pattern).
- **Mixing data fetching with scoring:** Keep FMP/Finnhub clients in `src/data/`, scoring logic in `src/analysis/`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Financial data | Custom scrapers | FMP REST API | SEC-sourced data, standardized fields, 30+ years history |
| News headlines | RSS parsing / web scraping | Finnhub company-news API | Structured JSON, free tier, related tickers included |
| VIX / Index data | Alternative data providers | Yahoo Finance (already integrated) | Already working, tested, cached |
| Atomic file writes | Manual write+rename | write-file-atomic (already installed) | Handles Windows edge cases, already proven in project |
| Sentiment scoring | Custom NLP / keyword scoring | Claude LLM at runtime | Requirements specify Claude-based evaluation (SENT-02), not algorithmic |

**Key insight:** The project already has a working data pipeline (fetch -> validate -> cache -> compute). Phase 3 adds new data sources but follows the identical pattern. No new infrastructure needed.

## Common Pitfalls

### Pitfall 1: FMP API Key Not Set
**What goes wrong:** API calls fail with 401/403, no helpful error message
**Why it happens:** API key stored in env var but not wired to config
**How to avoid:** Add `fmpApiKey` and `finnhubApiKey` to ConfigSchema with validation. Throw descriptive error if missing when the feature is invoked.
**Warning signs:** Tests pass (mocked) but CLI fails at runtime

### Pitfall 2: FMP Rate Limit Exhaustion
**What goes wrong:** 250 daily calls consumed by repeated score-idea invocations
**Why it happens:** Cache key collision or TTL too short
**How to avoid:** Use ticker-specific cache keys (`fmp-income-AAPL`, `fmp-metrics-AAPL`). Ensure 24h TTL. For bulk operations, fetch all needed data in one pass.
**Warning signs:** 429 responses from FMP

### Pitfall 3: Regime State File Missing on First Run
**What goes wrong:** `analyze-regime` crashes because `state/regime.json` doesn't exist
**Why it happens:** No initialization logic for first-ever regime classification
**How to avoid:** Default to VOLATILE regime with 0 confirmation days when file doesn't exist. Write initial state after first classification.
**Warning signs:** Crash on fresh install

### Pitfall 4: Yield Curve Spread Calculation
**What goes wrong:** Using wrong Yahoo symbols for 2-year Treasury yield
**Why it happens:** Yahoo Finance does not have a direct 2-year yield ticker; ^IRX is 13-week T-bill, ^TNX is 10-year
**How to avoid:** Use ^TNX (10Y) minus ^IRX (13W) as yield curve spread proxy. Document this approximation. Both are available via yahoo-finance2.
**Warning signs:** Spread values that don't match financial news reporting

### Pitfall 5: Sentiment Scoring Without LLM Context
**What goes wrong:** SENT-02 requires Claude to score sentiment, but the scoring happens in a CLI tool without LLM access
**Why it happens:** The system is a CLI tool run by Claude, not an LLM API consumer
**How to avoid:** Format headlines into a structured prompt that Claude (the operator) evaluates. The `score-idea` command outputs headlines with metadata; Claude's session judgment provides the sentiment score. Alternatively, implement simple keyword-based scoring as a fallback/baseline.
**Warning signs:** Trying to call Claude API from within the CLI

### Pitfall 6: Market Breadth Data Unavailability
**What goes wrong:** No free API provides clean advance/decline data
**Why it happens:** NYSE breadth data is proprietary
**How to avoid:** Use RSP (equal-weight S&P 500 ETF) vs SPY (cap-weight) ratio as a breadth proxy. Both available via yahoo-finance2. Ratio > 1 = healthy breadth.
**Warning signs:** Relying on unavailable endpoints

## Code Examples

### FMP Income Statement Zod Schema
```typescript
// Fields confirmed from FMP API documentation
export const FMPIncomeStatementSchema = z.object({
  date: z.string(),
  symbol: z.string(),
  reportedCurrency: z.string(),
  revenue: z.number(),
  costOfRevenue: z.number(),
  grossProfit: z.number(),
  grossProfitRatio: z.number(),
  operatingExpenses: z.number(),
  operatingIncome: z.number(),
  operatingIncomeRatio: z.number(),
  netIncome: z.number(),
  netIncomeRatio: z.number(),
  ebitda: z.number(),
  eps: z.number(),
  epsdiluted: z.number(),
});

export type FMPIncomeStatement = z.infer<typeof FMPIncomeStatementSchema>;
```

### FMP Key Metrics Zod Schema
```typescript
export const FMPKeyMetricsSchema = z.object({
  date: z.string(),
  symbol: z.string(),
  peRatio: z.number().nullable(),
  roe: z.number().nullable(),
  roic: z.number().nullable(),
  debtToEquity: z.number().nullable(),
  freeCashFlowPerShare: z.number().nullable(),
  priceToBookRatio: z.number().nullable(),
  priceToSalesRatio: z.number().nullable(),
  priceToFreeCashFlowsRatio: z.number().nullable(),
});

export type FMPKeyMetrics = z.infer<typeof FMPKeyMetricsSchema>;
```

### Finnhub Company News Zod Schema
```typescript
// Source: Finnhub API documentation
export const FinnhubNewsSchema = z.object({
  category: z.string(),
  datetime: z.number(),           // UNIX timestamp
  headline: z.string(),
  id: z.number(),
  image: z.string(),
  related: z.string(),            // Related tickers
  source: z.string(),
  summary: z.string(),
  url: z.string(),
});

export type FinnhubNews = z.infer<typeof FinnhubNewsSchema>;
```

### Regime Classification Logic
```typescript
type RegimeName = 'RISK_ON' | 'RISK_OFF' | 'TRANSITION_UP' | 'TRANSITION_DOWN' | 'VOLATILE';

const REGIME_EXPOSURE_CAP: Record<RegimeName, number> = {
  RISK_ON: 90,
  TRANSITION_UP: 70,
  VOLATILE: 60,
  TRANSITION_DOWN: 50,
  RISK_OFF: 40,
};

interface RegimeSignals {
  readonly indexAboveSMA200: boolean;  // S&P 500 > 200-SMA
  readonly vixLevel: number;           // Current VIX value
  readonly yieldSpread: number;        // 10Y - 13W spread
  readonly breadthRatio: number;       // RSP/SPY ratio
}

function classifyRegimeFromSignals(signals: RegimeSignals): RegimeName {
  const { indexAboveSMA200, vixLevel, yieldSpread, breadthRatio } = signals;

  // VIX > 30 = volatile regardless
  if (vixLevel > 30) return 'VOLATILE';

  // Count bullish signals
  const bullish = [
    indexAboveSMA200,
    vixLevel < 20,
    yieldSpread > 0,      // positive = normal curve
    breadthRatio > 0.98,  // healthy breadth
  ].filter(Boolean).length;

  if (bullish >= 3) return 'RISK_ON';
  if (bullish <= 1) return 'RISK_OFF';

  // Transition: direction depends on index trend
  return indexAboveSMA200 ? 'TRANSITION_UP' : 'TRANSITION_DOWN';
}
```

### Fundamental Quality Score
```typescript
function computeQualityScore(
  income: readonly FMPIncomeStatement[],
  metrics: readonly FMPKeyMetrics[],
): number {
  if (income.length === 0 || metrics.length === 0) return 0;

  const latest = income[0]; // FMP returns newest first
  const latestMetrics = metrics[0];

  let score = 0;
  const maxScore = 40;

  // Gross margin > 40% (10 pts)
  if (latest.grossProfitRatio > 0.4) score += 10;
  else if (latest.grossProfitRatio > 0.25) score += 5;

  // Operating margin > 15% (10 pts)
  if (latest.operatingIncomeRatio > 0.15) score += 10;
  else if (latest.operatingIncomeRatio > 0.08) score += 5;

  // ROIC > 15% (10 pts)
  if (latestMetrics.roic !== null && latestMetrics.roic > 0.15) score += 10;
  else if (latestMetrics.roic !== null && latestMetrics.roic > 0.08) score += 5;

  // Debt/Equity < 1.0 (10 pts)
  if (latestMetrics.debtToEquity !== null && latestMetrics.debtToEquity < 1.0) score += 10;
  else if (latestMetrics.debtToEquity !== null && latestMetrics.debtToEquity < 2.0) score += 5;

  return Math.min(score, maxScore);
}
```

### Red Flag Detection
```typescript
interface RedFlag {
  readonly type: 'negative_fcf' | 'rising_debt' | 'margin_erosion';
  readonly description: string;
  readonly severity: 'warning' | 'critical';
}

function detectRedFlags(
  income: readonly FMPIncomeStatement[],
  metrics: readonly FMPKeyMetrics[],
): readonly RedFlag[] {
  const flags: RedFlag[] = [];
  if (income.length < 2 || metrics.length < 2) return flags;

  const [current, prior] = [income[0], income[1]];
  const [currentMetrics, priorMetrics] = [metrics[0], metrics[1]];

  // Negative FCF
  if (currentMetrics.freeCashFlowPerShare !== null && currentMetrics.freeCashFlowPerShare < 0) {
    flags.push({ type: 'negative_fcf', description: 'Negative free cash flow', severity: 'critical' });
  }

  // Rising debt
  if (currentMetrics.debtToEquity !== null && priorMetrics.debtToEquity !== null
      && currentMetrics.debtToEquity > priorMetrics.debtToEquity * 1.2) {
    flags.push({ type: 'rising_debt', description: 'Debt/Equity increased >20% YoY', severity: 'warning' });
  }

  // Margin erosion
  if (current.operatingIncomeRatio < prior.operatingIncomeRatio * 0.85) {
    flags.push({ type: 'margin_erosion', description: 'Operating margin declined >15%', severity: 'warning' });
  }

  return flags;
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Callback-based finnhub npm | Direct fetch + Zod | 2024+ | Simpler, typed, no dependency |
| FMP API v2 | FMP API v3 (stable) | 2023 | Standardized field names, better docs |
| FRED API for VIX | Yahoo Finance ^VIX | N/A | Fewer API keys, already integrated |
| NYSE breadth feed | RSP/SPY ratio proxy | N/A | Free, no subscription needed |

**Deprecated/outdated:**
- `finnhub` npm (callback-based, not Promise-native)
- FMP API v2 endpoints (legacy, being phased out)
- `ts-financialmodelingprep` npm (last updated 2021)

## Open Questions

1. **FMP Free Tier Field Availability**
   - What we know: Income statement and key metrics confirmed available on free tier
   - What's unclear: Whether cash-flow-statement endpoint returns `freeCashFlow` field on free tier or only on paid plans
   - Recommendation: Implement with freeCashFlowPerShare from key-metrics as primary source. If cash-flow-statement needed, test at runtime and degrade gracefully.

2. **Sentiment Scoring Mechanism (SENT-02)**
   - What we know: Requirements say "Claude bewertet Sentiment" -- Claude is the operator, not an API consumer
   - What's unclear: Whether sentiment scoring should be automatic (keyword-based) or Claude-in-the-loop (formatted for Claude to judge)
   - Recommendation: Implement keyword-based baseline scoring (earnings, M&A, management, regulatory keywords) with formatted headline output. Claude as operator applies judgment on top. This keeps the CLI deterministic while enabling Claude's discretion.

3. **Market Breadth Proxy Accuracy**
   - What we know: RSP/SPY ratio approximates market breadth
   - What's unclear: Whether RSP is available via yahoo-finance2 (it's an ETF, should work)
   - Recommendation: Try RSP via yahoo-finance2. If unavailable, fall back to VIX alone as breadth proxy (high VIX = poor breadth correlation).

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^3.0.0 |
| Config file | Implicit (vitest finds tests/ by convention) |
| Quick run command | `npx vitest run tests/analysis/fundamental.test.ts` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| FUND-01 | FMP data fetching with Zod validation | unit | `npx vitest run tests/data/fmp.test.ts -t "fetch"` | No - Wave 0 |
| FUND-02 | Fundamental score computation (Quality+Growth+Valuation) | unit | `npx vitest run tests/analysis/fundamental.test.ts -t "score"` | No - Wave 0 |
| FUND-03 | Red flag detection | unit | `npx vitest run tests/analysis/fundamental.test.ts -t "red flag"` | No - Wave 0 |
| FUND-04 | Earnings date check | unit | `npx vitest run tests/analysis/fundamental.test.ts -t "earnings"` | No - Wave 0 |
| RGME-01 | Regime classification from signals | unit | `npx vitest run tests/analysis/regime.test.ts -t "classify"` | No - Wave 0 |
| RGME-02 | Signal computation from market data | unit | `npx vitest run tests/analysis/regime.test.ts -t "signals"` | No - Wave 0 |
| RGME-03 | Exposure cap mapping | unit | `npx vitest run tests/analysis/regime.test.ts -t "exposure"` | No - Wave 0 |
| RGME-04 | 3-day confirmation logic | unit | `npx vitest run tests/analysis/regime.test.ts -t "confirmation"` | No - Wave 0 |
| SENT-01 | Finnhub news fetching with validation | unit | `npx vitest run tests/data/finnhub.test.ts -t "fetch"` | No - Wave 0 |
| SENT-02 | Sentiment scoring from headlines | unit | `npx vitest run tests/analysis/sentiment.test.ts -t "score"` | No - Wave 0 |
| SENT-03 | Material event detection | unit | `npx vitest run tests/analysis/sentiment.test.ts -t "material"` | No - Wave 0 |
| SENT-04 | Entry veto flag | unit | `npx vitest run tests/analysis/sentiment.test.ts -t "veto"` | No - Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/analysis/fundamental.test.ts tests/analysis/regime.test.ts tests/analysis/sentiment.test.ts`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/data/fmp.test.ts` -- covers FUND-01 (FMP API client mocking)
- [ ] `tests/data/finnhub.test.ts` -- covers SENT-01 (Finnhub API client mocking)
- [ ] `tests/analysis/fundamental.test.ts` -- covers FUND-02, FUND-03, FUND-04
- [ ] `tests/analysis/regime.test.ts` -- covers RGME-01, RGME-02, RGME-03, RGME-04
- [ ] `tests/analysis/sentiment.test.ts` -- covers SENT-01, SENT-02, SENT-03, SENT-04

## Sources

### Primary (HIGH confidence)
- FMP API GitHub documentation -- income statement fields, key metrics fields
- Finnhub API documentation (finnhub.io/docs/api) -- company-news response schema
- Yahoo Finance -- ^VIX, ^TNX, ^IRX, ^GSPC symbol availability confirmed
- Existing project codebase -- cache.ts, yahoo.ts, technical.ts patterns

### Secondary (MEDIUM confidence)
- [FMP Pricing Plans](https://site.financialmodelingprep.com/pricing-plans) -- 250 calls/day free tier
- [Finnhub API Docs](https://finnhub.io/docs/api/company-news) -- 60 calls/minute free tier
- [FMP Income Statement API](https://site.financialmodelingprep.com/developer/docs/stable/income-statement) -- v3 endpoint format
- [FMP Key Metrics API](https://site.financialmodelingprep.com/developer/docs/stable/key-metrics) -- ROIC, debtToEquity fields
- [FMP Earnings Calendar](https://site.financialmodelingprep.com/developer/docs/stable/earnings-calendar) -- earnings date lookup
- [FRED VIX Data](https://fred.stlouisfed.org/series/VIXCLS) -- VIX historical availability

### Tertiary (LOW confidence)
- RSP/SPY ratio as breadth proxy -- common quant practice but not officially documented
- FMP free tier cash-flow-statement field availability -- needs runtime validation
- ^USTTWO as 2-year yield proxy -- may not work via yahoo-finance2, using ^IRX (13W) instead

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- no new dependencies, all patterns proven in Phase 1-2
- Architecture: HIGH -- identical to Phase 2 pattern (fetch -> validate -> cache -> score)
- API schemas: MEDIUM -- FMP and Finnhub field names verified against docs but not runtime-tested
- Regime logic: MEDIUM -- signal thresholds (VIX 20/30, breadth 0.98) are reasonable defaults but need tuning
- Sentiment approach: MEDIUM -- keyword-based baseline is pragmatic but SENT-02 requirements ambiguous on LLM involvement
- Pitfalls: HIGH -- well-documented API limits and known data gaps

**Research date:** 2026-03-15
**Valid until:** 2026-04-15 (API endpoints stable, free tier limits may change)
