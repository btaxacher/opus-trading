# Phase 7: Dynamic Universe - Research

**Researched:** 2026-03-16
**Domain:** Stock universe management, FMP screener API, Yahoo Finance data refresh
**Confidence:** HIGH

## Summary

Phase 7 adds dynamic universe management to replace manual editing of `data/universe.json`. The existing universe module (`src/analysis/universe.ts`) provides `loadUniverse()` and `filterUniverse()` with Zod-validated schemas. The current schema stores `lastUpdated`, `stocks[]` (ticker, name, sector, marketCapBln, avgVolume, exchange), and `wildcards[]` (same + rationale). There are 128 stocks across 5 exchanges (NASDAQ, NYSE, XETRA, EURONEXT, SIX).

Two new CLI commands are needed: `refresh-universe` (updates existing tickers via Yahoo Finance quote API -- free, no rate limit) and `discover-stocks` (finds new candidates via FMP stock screener API -- counts against 250/day budget). A staleness check at session start warns when universe.json is >30 days old. Snapshots are archived before any modification.

**Primary recommendation:** Use Yahoo Finance `quote()` for refresh (free, already installed) and FMP `/stable/company-screener` for discovery (already configured). Add `yahooTicker` field to schema for cross-API normalization (critical for XETRA/Euronext tickers where FMP and Yahoo use different symbols).

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| UNIV-01 | System warns at session start if universe.json is older than 30 days | Staleness check: compare `lastUpdated` field against current date; integrate into morning briefing flow in cli.ts |
| UNIV-02 | User can run `refresh-universe` to update market cap and volume for all tickers via Yahoo Finance | Yahoo Finance `quote()` method returns `marketCap` and `averageDailyVolume3Month`; batch in groups of 5 (existing concurrency pattern from screener.ts) |
| UNIV-03 | Refresh command shows diff of changes before applying (delisted tickers, market cap shifts, volume changes) | Compute diff between old and new values; detect delisted = quote fetch failure; format as table with delta columns |
| UNIV-04 | User confirms changes with `--apply` flag before universe.json is modified | Commander option `--apply` boolean flag; without it, show diff and exit |
| UNIV-05 | User can run `discover-stocks` to find new large-cap candidates via FMP screener (>5B EUR, >500K volume) | FMP `/stable/company-screener` with `marketCapMoreThan=5000000000&volumeMoreThan=500000`; filter by exchange; 1 API call per exchange |
| UNIV-06 | Discovered stocks are validated for Scalable Capital exchange compatibility (XETRA, NYSE, NASDAQ, Euronext, SIX) | Filter FMP results by `exchange` field against allowed list; FMP uses exchange codes like NYSE, NASDAQ, EURONEXT, XETRA |
| UNIV-07 | Universe entries include normalized `yahooTicker` field for cross-API compatibility | Mapping function: US tickers are same; XETRA adds `.DE`; Euronext adds `.PA`; SIX adds `.SW`; handle edge cases like `SAP` vs `SAP.DE` |
| UNIV-08 | Universe refresh archives a snapshot before overwriting (data/universe-snapshots/) | Copy current universe.json to `data/universe-snapshots/universe-YYYY-MM-DD.json` before any write |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| yahoo-finance2 | ^3.13.2 | Quote data for refresh (marketCap, volume) | Already installed, free API, no rate limit |
| FMP API (stable) | /stable/ | Stock screener for discovery | Already configured with API key, project uses /stable/ base URL |
| zod | ^3.24.0 | Schema validation for universe entries | Already used throughout project |
| commander | ^14.0.3 | CLI commands (refresh-universe, discover-stocks) | Already used for all CLI commands |
| write-file-atomic | ^7.0.1 | Safe file writes for universe.json and snapshots | Already used throughout project |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| node:fs/promises | built-in | Directory creation, file copy for snapshots | Archive operations |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Yahoo Finance for refresh | FMP quote API | FMP costs API calls (250/day limit), Yahoo is free and already installed |
| FMP for discovery | Yahoo Finance screener | Yahoo has no screener API; FMP is the only option for filtered search |

**Installation:**
```bash
# No new packages needed - all dependencies already installed
```

## Architecture Patterns

### Recommended Project Structure
```
src/
├── analysis/
│   ├── universe.ts          # Extended: add staleness check, refresh, discover
│   └── types.ts             # Extended: add yahooTicker to schema
├── data/
│   ├── yahoo.ts             # Extended: add fetchQuoteBatch for market cap/volume
│   └── fmp.ts               # Extended: add fetchScreener for discovery
├── universe/
│   ├── refresh.ts           # NEW: refresh logic (fetch quotes, compute diff, apply)
│   ├── discover.ts          # NEW: discovery logic (FMP screener, exchange filter)
│   ├── snapshot.ts          # NEW: archive/snapshot management
│   └── ticker-map.ts        # NEW: yahooTicker normalization mapping
└── cli.ts                   # Extended: add refresh-universe, discover-stocks commands
data/
├── universe.json            # Modified: add yahooTicker field to all entries
└── universe-snapshots/      # NEW: archived snapshots
```

### Pattern 1: Dry-Run by Default with --apply Flag
**What:** Commands show what would change but do not modify data unless `--apply` is passed.
**When to use:** Any destructive or data-modifying CLI operation.
**Example:**
```typescript
// Source: existing pattern in project (record-trade requires confirmation)
program
  .command('refresh-universe')
  .description('Update market cap and volume for all universe tickers')
  .option('--apply', 'Apply changes to universe.json (default: dry-run)')
  .action(async (opts: { apply?: boolean }) => {
    const diff = await computeRefreshDiff();
    console.log(formatUniverseDiff(diff));
    if (opts.apply) {
      await archiveSnapshot();
      await applyRefresh(diff);
      console.log('Universe updated.');
    } else {
      console.log('Dry run. Use --apply to save changes.');
    }
  });
```

### Pattern 2: Yahoo Ticker Normalization
**What:** Map between exchange-native tickers and Yahoo Finance ticker format.
**When to use:** Any cross-API operation where FMP ticker differs from Yahoo ticker.
**Example:**
```typescript
// Exchange suffix mapping for Yahoo Finance
const EXCHANGE_SUFFIX: Record<string, string> = {
  'XETRA': '.DE',
  'EURONEXT': '.PA',  // Paris-listed (most Euronext in universe are .PA)
  'SIX': '.SW',
  'NYSE': '',
  'NASDAQ': '',
};

function toYahooTicker(ticker: string, exchange: string): string {
  const suffix = EXCHANGE_SUFFIX[exchange] ?? '';
  // If ticker already has a suffix (e.g., SIE.DE), keep it
  if (ticker.includes('.')) return ticker;
  return `${ticker}${suffix}`;
}
```

### Pattern 3: Batched Quote Fetching
**What:** Fetch quotes in batches of 5 with error isolation per ticker.
**When to use:** Refreshing all 128+ universe tickers.
**Example:**
```typescript
// Source: existing pattern from src/analysis/screener.ts
async function fetchQuotesBatched(
  tickers: string[],
  config: Config,
  concurrency = 5,
): Promise<Map<string, QuoteData>> {
  const results = new Map<string, QuoteData>();
  for (let i = 0; i < tickers.length; i += concurrency) {
    const batch = tickers.slice(i, i + concurrency);
    const batchResults = await Promise.all(
      batch.map(async (ticker) => {
        try {
          const quote = await fetchQuote(ticker, config);
          return { ticker, quote };
        } catch {
          return { ticker, quote: null }; // Delisted or unavailable
        }
      }),
    );
    for (const { ticker, quote } of batchResults) {
      if (quote !== null) results.set(ticker, quote);
    }
  }
  return results;
}
```

### Anti-Patterns to Avoid
- **Mutating universe.json in place without snapshot:** Always archive before write (UNIV-08).
- **Using FMP for refresh:** Wastes 128+ API calls from 250/day budget. Yahoo is free.
- **Hardcoding exchange suffixes in multiple places:** Centralize in ticker-map.ts.
- **Fetching all tickers sequentially:** Use batched concurrency (existing pattern).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Atomic file writes | Manual write + rename | write-file-atomic | Race conditions, partial writes on crash |
| JSON schema validation | Manual field checking | Zod schemas | Already used everywhere, catches schema drift |
| Date comparison for staleness | Manual date parsing | `new Date(lastUpdated)` arithmetic | Simple and reliable with ISO date strings |
| Ticker symbol search | Custom fuzzy matching | FMP screener API with exchange filter | API handles search, filtering, deduplication |

**Key insight:** The existing project already has all the infrastructure (caching, batched fetching, Zod schemas, atomic writes). This phase is mostly composition of existing patterns.

## Common Pitfalls

### Pitfall 1: Yahoo Ticker vs FMP Ticker Mismatch
**What goes wrong:** FMP returns `SAP` for XETRA, but Yahoo Finance needs `SAP.DE`. Storing only one format breaks cross-API lookups.
**Why it happens:** Different APIs use different ticker conventions for non-US exchanges.
**How to avoid:** Add `yahooTicker` field to universe schema; populate via exchange-based suffix mapping. Use `yahooTicker` for all Yahoo API calls, `ticker` for FMP calls.
**Warning signs:** "Failed to fetch quote for SAP" errors in refresh.

### Pitfall 2: FMP API Budget Exhaustion
**What goes wrong:** Running `discover-stocks` with too many exchange filters burns through 250 calls/day.
**Why it happens:** Each exchange filter is a separate API call. Running discovery multiple times per day.
**How to avoid:** Cache discovery results with 24h TTL. Use a single combined exchange query if FMP supports comma-separated exchanges. Limit to 1 discovery run per day.
**Warning signs:** FMP returning 429 or empty results.

### Pitfall 3: Delisted Ticker Detection False Positives
**What goes wrong:** A ticker temporarily unavailable on Yahoo Finance gets flagged as "delisted".
**Why it happens:** Yahoo Finance API can have transient failures, especially for low-volume European tickers.
**How to avoid:** Only flag as "potentially delisted" if quote fetch fails. Show in diff but require `--apply` confirmation. Do not auto-remove.
**Warning signs:** Multiple European tickers showing as "delisted" in a single refresh.

### Pitfall 4: Euronext Ticker Ambiguity
**What goes wrong:** Euronext has multiple country segments (Paris, Amsterdam, Brussels, Lisbon). A ticker like `AIR.PA` is Paris but FMP might return exchange as `EURONEXT`.
**Why it happens:** FMP lumps all Euronext under one exchange code.
**How to avoid:** For existing universe entries, preserve the original Yahoo ticker suffix. For new discoveries, default to `.PA` (most large-caps are Paris) but allow manual override.
**Warning signs:** Wrong prices returned for Euronext tickers.

### Pitfall 5: Market Cap Unit Mismatch
**What goes wrong:** Universe stores `marketCapBln` (billions), but Yahoo Finance returns `marketCap` in raw numbers and FMP returns in raw numbers too.
**Why it happens:** Different unit conventions.
**How to avoid:** Always divide by 1e9 when storing. Add explicit conversion in the refresh/discovery code.
**Warning signs:** Market cap values suddenly in trillions or millions instead of billions.

## Code Examples

### Extended QuoteSchema for Refresh Data
```typescript
// Source: extending existing src/data/types.ts
export const RefreshQuoteSchema = z.object({
  symbol: z.string(),
  regularMarketPrice: z.number(),
  marketCap: z.number().optional(),
  averageDailyVolume3Month: z.number().optional(),
  exchange: z.string().optional(),
});

export type RefreshQuote = z.infer<typeof RefreshQuoteSchema>;
```

### FMP Screener Response Schema
```typescript
// Source: FMP API docs for /stable/company-screener
export const FMPScreenerResultSchema = z.object({
  symbol: z.string(),
  companyName: z.string(),
  marketCap: z.number(),
  sector: z.string().optional(),
  industry: z.string().optional(),
  price: z.number().optional(),
  volume: z.number().optional(),
  exchange: z.string().optional(),
  exchangeShortName: z.string().optional(),
  country: z.string().optional(),
  isActivelyTrading: z.boolean().optional(),
});

export type FMPScreenerResult = z.infer<typeof FMPScreenerResultSchema>;
```

### Universe Diff Computation
```typescript
interface UniverseDiff {
  readonly updated: readonly {
    readonly ticker: string;
    readonly oldMarketCapBln: number;
    readonly newMarketCapBln: number;
    readonly oldAvgVolume: number;
    readonly newAvgVolume: number;
  }[];
  readonly potentiallyDelisted: readonly string[];
  readonly unchanged: number;
}

function computeDiff(
  current: readonly UniverseStock[],
  quotes: Map<string, RefreshQuote>,
): UniverseDiff {
  const updated: UniverseDiff['updated'][number][] = [];
  const potentiallyDelisted: string[] = [];
  let unchanged = 0;

  for (const stock of current) {
    const yahooTicker = stock.yahooTicker ?? stock.ticker;
    const quote = quotes.get(yahooTicker);

    if (!quote) {
      potentiallyDelisted.push(stock.ticker);
      continue;
    }

    const newMarketCapBln = (quote.marketCap ?? 0) / 1e9;
    const newAvgVolume = quote.averageDailyVolume3Month ?? stock.avgVolume;

    const capChanged = Math.abs(newMarketCapBln - stock.marketCapBln) / stock.marketCapBln > 0.05;
    const volChanged = Math.abs(newAvgVolume - stock.avgVolume) / stock.avgVolume > 0.1;

    if (capChanged || volChanged) {
      updated.push({
        ticker: stock.ticker,
        oldMarketCapBln: stock.marketCapBln,
        newMarketCapBln: Math.round(newMarketCapBln * 10) / 10,
        oldAvgVolume: stock.avgVolume,
        newAvgVolume: newAvgVolume,
      });
    } else {
      unchanged++;
    }
  }

  return { updated, potentiallyDelisted, unchanged };
}
```

### Snapshot Archive
```typescript
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

async function archiveSnapshot(universePath: string): Promise<string> {
  const snapshotDir = resolve('data/universe-snapshots');
  await mkdir(snapshotDir, { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const snapshotPath = resolve(snapshotDir, `universe-${date}.json`);
  await copyFile(universePath, snapshotPath);
  return snapshotPath;
}
```

### Staleness Check
```typescript
function checkStaleness(lastUpdated: string, thresholdDays = 30): string | null {
  const updated = new Date(lastUpdated);
  const now = new Date();
  const diffMs = now.getTime() - updated.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays > thresholdDays) {
    return `Universe data is ${diffDays} days old (last updated: ${lastUpdated}). Run 'refresh-universe' to update.`;
  }
  return null;
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Manual JSON editing | CLI-driven refresh + discovery | Phase 7 | No more manual universe.json editing |
| FMP v3 API | FMP /stable/ API | Aug 2025 | All FMP calls must use /stable/ base URL |
| Single ticker format | yahooTicker + ticker fields | Phase 7 | Cross-API compatibility for European tickers |

**Deprecated/outdated:**
- FMP v3 endpoints: deprecated since Aug 2025, project already migrated to /stable/

## Open Questions

1. **FMP screener exchange codes for XETRA/SIX**
   - What we know: FMP uses exchange codes like NYSE, NASDAQ, EURONEXT
   - What's unclear: Exact exchange code strings FMP uses for XETRA and SIX Swiss Exchange
   - Recommendation: Test with a known XETRA ticker (SAP) to verify exchange code. Likely `XETRA` or `ETR`, and `SIX` or `SWX`.

2. **FMP screener `/stable/` vs `/api/v3/` endpoint**
   - What we know: Project uses `/stable/` base for all FMP calls. FMP docs list `/stable/company-screener`.
   - What's unclear: Whether parameters differ from the v3 screener endpoint.
   - Recommendation: Use `/stable/company-screener` and test. Fall back to `/api/v3/stock-screener` if needed.

3. **Euronext sub-exchange mapping**
   - What we know: Current universe has `.PA` (Paris) tickers for Euronext.
   - What's unclear: Whether FMP discovery returns Amsterdam (`.AS`) or Brussels (`.BR`) listed stocks too.
   - Recommendation: Default to `.PA` suffix for new Euronext discoveries. Add a manual override field if needed.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^3.0.0 |
| Config file | vitest implicit (package.json scripts) |
| Quick run command | `npx vitest run tests/analysis/universe.test.ts` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| UNIV-01 | Staleness warning when universe.json >30 days old | unit | `npx vitest run tests/universe/staleness.test.ts -x` | No -- Wave 0 |
| UNIV-02 | refresh-universe updates market cap and volume via Yahoo | unit+integration | `npx vitest run tests/universe/refresh.test.ts -x` | No -- Wave 0 |
| UNIV-03 | Refresh shows diff of changes (delisted, cap shifts, volume) | unit | `npx vitest run tests/universe/refresh.test.ts -x` | No -- Wave 0 |
| UNIV-04 | Changes only applied with --apply flag | unit | `npx vitest run tests/universe/refresh.test.ts -x` | No -- Wave 0 |
| UNIV-05 | discover-stocks finds large-cap candidates via FMP screener | unit+integration | `npx vitest run tests/universe/discover.test.ts -x` | No -- Wave 0 |
| UNIV-06 | Discovered stocks filtered for Scalable Capital exchanges | unit | `npx vitest run tests/universe/discover.test.ts -x` | No -- Wave 0 |
| UNIV-07 | Universe entries include normalized yahooTicker field | unit | `npx vitest run tests/universe/ticker-map.test.ts -x` | No -- Wave 0 |
| UNIV-08 | Snapshot archived before overwriting | unit | `npx vitest run tests/universe/snapshot.test.ts -x` | No -- Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/universe/ -x`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/universe/staleness.test.ts` -- covers UNIV-01
- [ ] `tests/universe/refresh.test.ts` -- covers UNIV-02, UNIV-03, UNIV-04
- [ ] `tests/universe/discover.test.ts` -- covers UNIV-05, UNIV-06
- [ ] `tests/universe/ticker-map.test.ts` -- covers UNIV-07
- [ ] `tests/universe/snapshot.test.ts` -- covers UNIV-08

## Sources

### Primary (HIGH confidence)
- Existing codebase: `src/analysis/universe.ts`, `src/analysis/types.ts`, `src/data/yahoo.ts`, `src/data/fmp.ts` -- current universe schema, data fetching patterns, cache infrastructure
- Existing codebase: `data/universe.json` -- current 128-stock universe structure with 5 exchanges
- Existing codebase: `src/analysis/screener.ts` -- batched concurrency pattern (5 at a time)

### Secondary (MEDIUM confidence)
- [FMP Stock Screener API docs](https://site.financialmodelingprep.com/developer/docs/stable/search-company-screener) -- endpoint and parameters
- [FMP Stock Screener API (v3 reference)](https://site.financialmodelingprep.com/developer/docs/stock-screener-api) -- parameter names confirmed: marketCapMoreThan, volumeMoreThan, exchange, isActivelyTrading
- [yahoo-finance2 npm](https://www.npmjs.com/package/yahoo-finance2) -- quote method returns marketCap, averageDailyVolume3Month
- [yahoo-finance2 quote module (JSR)](https://jsr.io/@gadicc/yahoo-finance2/doc/modules/quote) -- quote method field documentation

### Tertiary (LOW confidence)
- FMP exchange code naming for XETRA/SIX -- inferred from pattern, needs runtime verification

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH -- all libraries already installed and used in project
- Architecture: HIGH -- follows existing patterns (batched fetching, Zod schemas, Commander CLI, atomic writes)
- Pitfalls: HIGH -- based on direct codebase analysis (ticker formats visible in universe.json)
- FMP screener API params: MEDIUM -- confirmed via multiple sources but /stable/ variant untested
- Exchange code mapping: MEDIUM -- inferred from existing universe.json patterns

**Research date:** 2026-03-16
**Valid until:** 2026-04-16 (stable domain, well-established APIs)
