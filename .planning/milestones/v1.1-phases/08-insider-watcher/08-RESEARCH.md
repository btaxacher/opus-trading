# Phase 8: Insider Watcher - Research

**Researched:** 2026-03-16
**Domain:** SEC Form 4 insider trading data via FMP API, scoring, CLI integration
**Confidence:** HIGH

## Summary

Phase 8 adds insider trading visibility to the Opus Trading system. The FMP API provides two relevant insider trading endpoints: the legacy `/api/v4/insider-trading` endpoint and the newer `/stable/insider-trading` path. Since the project has already migrated to the FMP `/stable/` base URL (as documented in CLAUDE.md), insider data fetching should use the stable endpoints.

The implementation follows the exact same patterns established in the codebase: Zod schema validation, `getCached()` with 24h TTL, new analysis module in `src/analysis/insider.ts`, advisory section appended to scorecard output (not a composite weight), and two new CLI commands (`check-insider`, `insider-scan`). The insider score (0-100) is advisory only -- this is an explicit project decision documented in STATE.md and REQUIREMENTS.md.

**Primary recommendation:** Use `https://financialmodelingprep.com/stable/insider-trading` with `?symbol=<TICKER>&limit=50&apikey=<KEY>` for per-ticker lookups, and a batch scan for `insider-scan` that iterates the universe with the existing 24h cache guard pattern.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| INSD-01 | `check-insider <ticker>` shows recent SEC Form 4 insider purchases | FMP `/stable/insider-trading?symbol=X` returns Form 4 data with date, name, role, shares, value, transaction type |
| INSD-02 | Insider data fetched via FMP with 24h TTL cache | Reuse existing `getCached()` from `src/data/cache.ts` with `TTL.FUNDAMENTALS` (24h) |
| INSD-03 | Display shows transaction date, insider name, role, shares, value, transaction type | FMP response includes `transactionDate`, `reportingName`, `transactionType`, `securitiesTransacted`, `price` fields |
| INSD-04 | `score-idea` includes insider activity advisory section | Extend `formatScorecard()` in `src/utils/format.ts` to append advisory block; Scorecard type gains optional `insiderActivity` field |
| INSD-05 | Insider score (0-100) with role weighting and cluster detection | Pure computation module: weight CEO/CFO/Board/VP purchases, detect clusters (3+ buys within 30 days) |
| INSD-06 | `insider-scan` scans full universe with 24h cache guard | Iterate universe tickers, call cached `fetchInsiderTrades()` per ticker, aggregate and rank |
| INSD-07 | Insider scan ranks by activity strength (cluster buys, total value, recency) | Sorting function using composite of cluster count, total purchase value, and days-since-latest |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| zod | existing | Schema validation for FMP insider API responses | Already used for all FMP schemas in `src/data/fmp.ts` |
| write-file-atomic | existing | Atomic cache file writes | Already used across codebase |
| commander | existing | CLI command registration | Already used in `src/cli.ts` |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| No new dependencies needed | - | - | All requirements covered by existing stack |

**Installation:**
```bash
# No new packages needed -- all existing dependencies suffice
```

## Architecture Patterns

### Recommended Project Structure
```
src/
  data/
    fmp.ts              # ADD: fetchInsiderTrades() function
  analysis/
    insider.ts          # NEW: InsiderActivity scoring logic
  decision/
    types.ts            # MODIFY: add optional insiderActivity to Scorecard
    scorecard.ts        # MODIFY: pass insider data through
  utils/
    format.ts           # MODIFY: formatInsiderReport(), extend formatScorecard()
  cli.ts                # MODIFY: add check-insider and insider-scan commands
tests/
  data/
    fmp.test.ts         # ADD: fetchInsiderTrades tests
  analysis/
    insider.test.ts     # NEW: insider scoring tests
```

### Pattern 1: FMP Data Fetching (follow existing pattern)
**What:** Add `fetchInsiderTrades()` to `src/data/fmp.ts` following the exact same pattern as `fetchIncomeStatement()`.
**When to use:** Always -- this is the established data layer pattern.
**Example:**
```typescript
// Follow existing pattern from src/data/fmp.ts
export const FMPInsiderTradeSchema = z.object({
  symbol: z.string(),
  transactionDate: z.string(),
  reportingName: z.string(),
  transactionType: z.string(),
  securitiesTransacted: z.number(),
  price: z.number().default(0),
  securitiesOwned: z.number().default(0),
  acquistionOrDisposition: z.string().default('A'),
  formType: z.string().default('4'),
  securityName: z.string().default('Common Stock'),
});

export type FMPInsiderTrade = z.infer<typeof FMPInsiderTradeSchema>;

export async function fetchInsiderTrades(
  ticker: string,
  config: Config,
): Promise<readonly FMPInsiderTrade[]> {
  const cacheDir = config.paths.cache;
  const cacheKey = `fmp-insider-${ticker}`;

  return getCached(cacheDir, cacheKey, TTL.FUNDAMENTALS, async () => {
    const apiKey = requireApiKey(config);
    const url = `${FMP_BASE_URL}/insider-trading?symbol=${ticker}&limit=50&apikey=${apiKey}`;

    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`FMP API error: ${res.status}`);
    }

    const raw = await res.json();
    return z.array(FMPInsiderTradeSchema).parse(raw);
  });
}
```

### Pattern 2: Analysis Module (follow sentiment.ts pattern)
**What:** New `src/analysis/insider.ts` module with pure scoring functions.
**When to use:** For the insider score computation, role weighting, and cluster detection.
**Example:**
```typescript
// Role weight mapping for insider purchases
const ROLE_WEIGHTS: Record<string, number> = {
  'CEO': 1.0,
  'CFO': 0.85,
  'COO': 0.80,
  'President': 0.80,
  'Director': 0.60,
  'Board': 0.60,
  'VP': 0.50,
  'SVP': 0.55,
  'EVP': 0.60,
  'General Counsel': 0.40,
  'Other': 0.30,
};

export interface InsiderActivity {
  readonly ticker: string;
  readonly trades: readonly InsiderTradeSummary[];
  readonly score: number;        // 0-100
  readonly clusterDetected: boolean;
  readonly totalPurchaseValue: number;
  readonly latestTradeDate: string | null;
}
```

### Pattern 3: Advisory Section in Scorecard (not a composite weight)
**What:** Insider activity is displayed as an advisory section AFTER the composite score breakdown, never as a scoring weight.
**When to use:** This is an explicit project decision -- insider data has no backtest to calibrate a weight.
**Example:**
```
=== SCORECARD: AAPL ===
...
[existing composite score, trade setup, red flags, earnings]

Insider Activity (Advisory):
  Score: 72/100
  Cluster: YES (4 purchases in 21 days)
  Recent:
    2026-03-10  Tim Cook (CEO)      P-Purchase  10,000 shares  $1,850,000
    2026-03-08  Luca Maestri (CFO)  P-Purchase   5,000 shares    $925,000
```

### Anti-Patterns to Avoid
- **Adding insider as a composite weight:** Requirements and STATE.md explicitly state advisory only. No backtest data to calibrate.
- **Fetching all 128 tickers without cache:** Would blow 250 API calls/day budget. Must use 24h cached fetcher.
- **Parsing `reportingName` for role detection:** FMP does not provide a structured role field. Role must be inferred from `reportingName` patterns or left as "Unknown". Do not over-engineer NLP for this.
- **Blocking on insider data in score-idea:** Insider fetch failure should be graceful (advisory = null), never preventing scorecard generation.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Cache with TTL | Custom file-based cache | `getCached()` from `src/data/cache.ts` | Already battle-tested, atomic writes, TTL logic |
| Zod schema validation | Manual field checks | `z.object()` + `.parse()` | Type inference, error messages, consistent pattern |
| CLI argument parsing | Manual argv parsing | Commander `.command()` chain | Existing CLI pattern in `src/cli.ts` |
| Atomic JSON writes | `fs.writeFile()` | `write-file-atomic` | Prevents corrupt state files on crash |

**Key insight:** Every infrastructure piece needed for this phase already exists in the codebase. The phase is purely additive -- new data fetcher, new analysis module, new formatter, two new CLI commands.

## Common Pitfalls

### Pitfall 1: FMP API Budget Exhaustion
**What goes wrong:** `insider-scan` calls `fetchInsiderTrades()` for all 128 universe tickers, consuming 128 of 250 daily API calls in one scan.
**Why it happens:** Each unique ticker requires one API call if not cached.
**How to avoid:** Use `TTL.FUNDAMENTALS` (24h) cache. Schedule `insider-scan` once per evening review. First scan costs 128 calls; subsequent within 24h cost 0.
**Warning signs:** Multiple `insider-scan` runs in same day, or running after `refresh-universe` (which also consumes FMP calls).

### Pitfall 2: Role Detection Ambiguity
**What goes wrong:** FMP `reportingName` field is a free-text name like "COOK TIMOTHY D", not a structured role. There is no explicit "role" field in the standard response.
**Why it happens:** SEC Form 4 data identifies insiders by name and CIK, not by corporate title.
**How to avoid:** Use a best-effort role classification: check `reportingName` against known C-suite patterns, but default to "Officer" or "Insider" when uncertain. The scoring should degrade gracefully -- an unclassified insider purchase still contributes, just at a lower weight.
**Warning signs:** Over-engineering NLP for name parsing, or skipping unclassified insiders entirely.

### Pitfall 3: Confusing Transaction Types
**What goes wrong:** Counting sales, options exercises, and grants as "insider buying."
**Why it happens:** FMP returns all Form 4 filings including `S-Sale`, `M-Exempt` (options exercise), `A-Award`, and `P-Purchase`.
**How to avoid:** Filter strictly for `P-Purchase` transactions when computing the insider score. Display all transaction types in `check-insider` output but only score purchases.
**Warning signs:** High insider scores for tickers where insiders are actually selling.

### Pitfall 4: Scorecard Type Breaking Change
**What goes wrong:** Adding a required `insiderActivity` field to the `Scorecard` interface breaks all existing tests and callers.
**Why it happens:** Scorecard is used extensively across tests and the scorecard builder.
**How to avoid:** Make `insiderActivity` an optional field (`insiderActivity?: InsiderActivity | null`). The scorecard builder passes it when available. Format function checks for presence before rendering the advisory section.
**Warning signs:** Mass test failures after adding the field.

### Pitfall 5: Stable vs Legacy API URL
**What goes wrong:** Using `/api/v4/insider-trading` (legacy) instead of `/stable/insider-trading`.
**Why it happens:** Many online examples reference the v4 URL. The project migrated to `/stable/` in v1.0.
**How to avoid:** Use the existing `FMP_BASE_URL` constant (`https://financialmodelingprep.com/stable`) already defined in `src/data/fmp.ts`. Endpoint becomes `${FMP_BASE_URL}/insider-trading`.
**Warning signs:** API returning 404 or different response format.

## Code Examples

### Insider Score Computation
```typescript
// Pure function: compute insider score from filtered purchase trades
export function computeInsiderScore(
  purchases: readonly FMPInsiderTrade[],
  lookbackDays: number = 90,
): InsiderActivity {
  const now = Date.now();
  const cutoff = now - lookbackDays * 24 * 60 * 60 * 1000;

  // Filter to recent purchases only
  const recent = purchases.filter(
    t => t.transactionType === 'P-Purchase' &&
         new Date(t.transactionDate).getTime() >= cutoff
  );

  if (recent.length === 0) {
    return { ticker: '', trades: [], score: 0, clusterDetected: false, totalPurchaseValue: 0, latestTradeDate: null };
  }

  // Cluster detection: 3+ purchases within 30 days
  const clusterWindow = 30 * 24 * 60 * 60 * 1000;
  const sorted = [...recent].sort((a, b) =>
    new Date(b.transactionDate).getTime() - new Date(a.transactionDate).getTime()
  );

  // Role-weighted value scoring
  let weightedScore = 0;
  for (const trade of recent) {
    const roleWeight = inferRoleWeight(trade.reportingName);
    const value = trade.securitiesTransacted * trade.price;
    const recencyFactor = 1 - (now - new Date(trade.transactionDate).getTime()) / (lookbackDays * 24 * 60 * 60 * 1000);
    weightedScore += roleWeight * Math.min(value / 100000, 10) * recencyFactor;
  }

  // Normalize to 0-100
  const score = Math.min(100, Math.round(weightedScore * 10));

  return {
    ticker: recent[0].symbol,
    trades: recent.map(summarizeTrade),
    score,
    clusterDetected: detectCluster(sorted, clusterWindow),
    totalPurchaseValue: recent.reduce((sum, t) => sum + t.securitiesTransacted * t.price, 0),
    latestTradeDate: sorted[0]?.transactionDate ?? null,
  };
}
```

### CLI Command Pattern (follow existing style)
```typescript
program
  .command('check-insider')
  .description('View recent SEC Form 4 insider purchases for a ticker')
  .argument('<ticker>', 'Ticker symbol to check')
  .action(async (ticker: string) => {
    try {
      const config = await loadConfig();
      const trades = await fetchInsiderTrades(ticker, config);
      const activity = computeInsiderScore(
        trades.filter(t => t.transactionType === 'P-Purchase'),
      );
      console.log(formatInsiderReport(activity, trades));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });
```

### Universe Scan Pattern
```typescript
program
  .command('insider-scan')
  .description('Scan full universe for recent insider purchases')
  .option('-n, --top <number>', 'Show top N results', '20')
  .action(async (opts: { top: string }) => {
    try {
      const config = await loadConfig();
      const data = await loadUniverse();
      const universe = filterUniverse(data);
      const allTickers = [
        ...universe.stocks.map(s => s.ticker),
        ...universe.wildcards.map(s => s.ticker),
      ];

      console.log(`Scanning ${allTickers.length} tickers for insider activity...`);

      const results: InsiderActivity[] = [];
      for (const ticker of allTickers) {
        try {
          const trades = await fetchInsiderTrades(ticker, config);
          const activity = computeInsiderScore(
            trades.filter(t => t.transactionType === 'P-Purchase'),
          );
          if (activity.score > 0) {
            results.push({ ...activity, ticker });
          }
        } catch {
          // Skip ticker on API error (best-effort scan)
        }
      }

      // Rank by score descending
      const ranked = [...results].sort((a, b) => b.score - a.score);
      console.log(formatInsiderScanResults(ranked, parseInt(opts.top, 10)));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| FMP `/api/v4/insider-trading` | FMP `/stable/insider-trading` | Aug 2025 (v3 deprecation) | Use `FMP_BASE_URL` constant, no path change needed |
| SEC EDGAR direct scraping | FMP API abstraction | N/A | FMP handles SEC data parsing; no need to scrape EDGAR directly |

**Deprecated/outdated:**
- FMP legacy `/api/v4/` endpoints: deprecated since Aug 2025, project already on `/stable/`

## Open Questions

1. **FMP stable insider-trading endpoint exact path**
   - What we know: FMP has `/stable/insider-trading` in their docs navigation. The legacy v4 path is `/api/v4/insider-trading`.
   - What's unclear: Whether the stable path is exactly `/stable/insider-trading` or uses a different naming convention.
   - Recommendation: Test with a real API call during implementation. If `/stable/insider-trading` returns 404, fall back to verifying the exact path via FMP docs or trial. The existing `FMP_BASE_URL` pattern makes this a one-line change.

2. **Role field availability in stable API response**
   - What we know: The legacy API response has `reportingName` but no explicit `role` or `title` field. Some FMP docs mention additional fields in newer endpoints.
   - What's unclear: Whether the stable API adds structured role data.
   - Recommendation: Start with `reportingName`-based role inference. If stable API provides a role field, use it directly. Either way, the scoring degrades gracefully.

3. **insider-trading-statistics endpoint usefulness**
   - What we know: FMP has a `/stable/insider-trading/statistics` endpoint that returns aggregate insider trade stats per symbol.
   - What's unclear: Whether this saves API calls vs computing stats from raw trade data.
   - Recommendation: Use raw trade data endpoint for both `check-insider` (needs detail) and scoring (needs individual trades for role weighting). Statistics endpoint is optional optimization.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest (existing) |
| Config file | vitest.config.ts (existing) |
| Quick run command | `npx vitest run tests/analysis/insider.test.ts tests/data/fmp.test.ts` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| INSD-01 | check-insider CLI shows Form 4 purchases | integration | `npx vitest run tests/analysis/insider.test.ts -t "check-insider"` | Wave 0 |
| INSD-02 | FMP fetch with 24h cache | unit | `npx vitest run tests/data/fmp.test.ts -t "fetchInsiderTrades"` | Wave 0 |
| INSD-03 | Display fields: date, name, role, shares, value, type | unit | `npx vitest run tests/analysis/insider.test.ts -t "display fields"` | Wave 0 |
| INSD-04 | score-idea includes insider advisory section | integration | `npx vitest run tests/decision/scorecard.test.ts -t "insider"` | Wave 0 |
| INSD-05 | Insider score 0-100 with role weighting + cluster | unit | `npx vitest run tests/analysis/insider.test.ts -t "score"` | Wave 0 |
| INSD-06 | insider-scan scans universe with cache guard | integration | `npx vitest run tests/analysis/insider.test.ts -t "scan"` | Wave 0 |
| INSD-07 | Scan ranks by activity strength | unit | `npx vitest run tests/analysis/insider.test.ts -t "rank"` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/analysis/insider.test.ts tests/data/fmp.test.ts`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/analysis/insider.test.ts` -- covers INSD-01, INSD-03, INSD-05, INSD-06, INSD-07
- [ ] `tests/data/fmp.test.ts` -- ADD tests for `fetchInsiderTrades` (INSD-02)
- [ ] `tests/decision/scorecard.test.ts` -- ADD tests for optional `insiderActivity` field (INSD-04)

## Sources

### Primary (HIGH confidence)
- Project codebase: `src/data/fmp.ts` -- established FMP fetch pattern with `/stable/` base URL
- Project codebase: `src/data/cache.ts` -- `getCached()` with `TTL.FUNDAMENTALS` (24h)
- Project codebase: `src/decision/types.ts` -- Scorecard interface structure
- Project codebase: `src/utils/format.ts` -- `formatScorecard()` output pattern
- `.planning/REQUIREMENTS.md` -- INSD-01 through INSD-07 specifications
- `.planning/STATE.md` -- "Insider signal is advisory only, not a composite weight"

### Secondary (MEDIUM confidence)
- [FMP Insider Trading API GitHub](https://github.com/FinancialModelingPrep/insider-trading-api) -- response schema fields verified
- [FMP Latest Insider Trading docs](https://site.financialmodelingprep.com/developer/docs/stable/latest-insider-trade) -- stable endpoint existence confirmed
- [FMP Search Insider Trades docs](https://site.financialmodelingprep.com/developer/docs/stable/search-insider-trades) -- alternative endpoint reference

### Tertiary (LOW confidence)
- FMP `/stable/insider-trading` exact URL path -- inferred from docs navigation, not directly tested. Should verify with real API call.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- all libraries already in use, no new dependencies
- Architecture: HIGH -- follows exact patterns from existing modules (fmp.ts, sentiment.ts, screener.ts)
- Pitfalls: HIGH -- API budget concern already documented in STATE.md, transaction type filtering is well-understood
- FMP stable endpoint path: MEDIUM -- inferred from patterns, needs runtime verification

**Research date:** 2026-03-16
**Valid until:** 2026-04-16 (stable domain, low churn rate)
