# Phase 1: Foundation & Data Layer - Research

**Researched:** 2026-03-14
**Domain:** TypeScript CLI application, file-based state management, Yahoo Finance data fetching
**Confidence:** HIGH

## Summary

Phase 1 builds the foundational layer of the Opus Trading system: a TypeScript CLI that manages portfolio state on disk, fetches market data from Yahoo Finance, validates all data with Zod schemas, and loads configuration from a central config file. The project skeleton already exists (package.json, tsconfig.json, directory structure) but contains no source files yet.

The stack is already decided: TypeScript with tsx runner, Zod for validation, Vitest for testing. The key research areas are: (1) yahoo-finance2 as the Yahoo Finance data source, (2) atomic file writes for portfolio state safety, (3) CLI subcommand routing, and (4) file-based caching with TTL.

**Primary recommendation:** Use yahoo-finance2 v3 for market data, commander for CLI routing, write-file-atomic for safe state persistence, and a simple hand-rolled file cache (Map + JSON files with timestamps) given the minimal caching requirements.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| FOUND-01 | Portfolio-State lesen/schreiben mit atomaren File-Writes | write-file-atomic library, Zod schemas for state shape, immutable state pattern |
| FOUND-02 | Aktienkurse von Yahoo Finance fetchen (Daily OHLCV, 1 Jahr) | yahoo-finance2 v3 chart() module, TypeScript types included |
| FOUND-03 | API-Responses cachen mit TTL (Preise 15min, Fundamentals 24h, News 1h) | Simple file-based cache with metadata timestamps, no external library needed |
| FOUND-04 | CLI akzeptiert Subcommands | commander v14 with TypeScript, subcommand pattern |
| FOUND-05 | Alle externen Daten mit Zod-Schemas validiert | Zod v3.24 already in dependencies, parse() for strict validation |
| FOUND-06 | NAV korrekt berechnen (Cash + Summe Positionen x Kurse) | Pure function, uses quote() from yahoo-finance2 for current prices |
| FOUND-07 | NAV-History mit taeglichen Snapshots | Append-only JSON file with daily entries, atomic writes |
| FOUND-08 | Konfiguration in zentraler Config-Datei | Single config.json validated with Zod at startup |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| typescript | ^5.7.0 | Type safety | Already in devDependencies |
| tsx | ^4.19.0 | TypeScript execution without compile step | Already in devDependencies |
| zod | ^3.24.0 | Runtime validation of all external data | Already in dependencies, project requirement |
| yahoo-finance2 | ^3.13 | Yahoo Finance market data (quotes, charts, history) | De-facto standard for Yahoo Finance in Node.js, 3.13.2 latest, TypeScript types included |
| commander | ^14.0 | CLI subcommand routing | Most popular Node.js CLI framework, TypeScript support, lightweight |
| write-file-atomic | ^7.0 | Atomic file writes for state safety | npm-maintained, write-then-rename pattern, cross-platform |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| @commander-js/extra-typings | ^14.0 | Stronger TypeScript inference for commander | Optional, improves DX for typed options |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| commander | No framework (manual process.argv) | Commander adds ~30KB but handles edge cases, help text, error messages |
| commander | citty / oclif | citty is newer/smaller but less documented; oclif is overkill for 8 commands |
| write-file-atomic | Manual fs.writeFile + fs.rename | write-file-atomic handles edge cases (concurrent writes, temp file cleanup) |
| yahoo-finance2 | Direct HTTP to Yahoo | yahoo-finance2 handles crumb/cookie auth, rate limiting, response parsing |
| Hand-rolled cache | flat-cache / file-system-cache | For 3 TTL tiers the complexity is low enough to hand-roll; avoids dependency |

**Installation:**
```bash
npm install yahoo-finance2 commander write-file-atomic
npm install -D @types/write-file-atomic
```

## Architecture Patterns

### Recommended Project Structure
```
src/
  cli.ts                 # CLI entry point, commander setup
  config/
    schema.ts            # Zod schema for config.json
    loader.ts            # Load + validate config at startup
  portfolio/
    types.ts             # Portfolio, Position, NAVSnapshot types
    state.ts             # Read/write portfolio state (atomic)
    nav.ts               # NAV calculation (pure function)
  data/
    yahoo.ts             # Yahoo Finance API wrapper
    cache.ts             # File-based cache with TTL
    types.ts             # OHLCV, Quote types + Zod schemas
  utils/
    fs.ts                # Atomic file helpers
    format.ts            # CLI output formatting
state/
  portfolio.json         # Portfolio source of truth
  nav-history.json       # Daily NAV snapshots
  HANDOFF.md             # Session continuity
data/
  cache/                 # Cached API responses (gitignored)
config.json              # Central configuration file
```

### Pattern 1: Immutable State with Atomic Persistence
**What:** Portfolio state is always read as a frozen object, mutations create new objects, persistence uses atomic writes.
**When to use:** Every state read/write operation.
**Example:**
```typescript
// src/portfolio/types.ts
import { z } from 'zod';

const PositionSchema = z.object({
  ticker: z.string(),
  shares: z.number().positive(),
  avgCost: z.number().positive(),
  sector: z.string(),
  entryDate: z.string().datetime(),
});

const PortfolioStateSchema = z.object({
  cash: z.number().nonnegative(),
  positions: z.array(PositionSchema),
  lastUpdated: z.string().datetime(),
});

type PortfolioState = z.infer<typeof PortfolioStateSchema>;

// src/portfolio/state.ts
import { readFile } from 'node:fs/promises';
import writeFileAtomic from 'write-file-atomic';

async function readPortfolio(path: string): Promise<PortfolioState> {
  const raw = await readFile(path, 'utf-8');
  return PortfolioStateSchema.parse(JSON.parse(raw));
}

async function writePortfolio(path: string, state: PortfolioState): Promise<void> {
  PortfolioStateSchema.parse(state); // validate before writing
  await writeFileAtomic(path, JSON.stringify(state, null, 2));
}
```

### Pattern 2: Validated API Wrapper
**What:** Yahoo Finance responses pass through Zod validation before entering the system.
**When to use:** Every external data fetch.
**Example:**
```typescript
// src/data/yahoo.ts
import YahooFinance from 'yahoo-finance2';
import { z } from 'zod';

const OHLCVSchema = z.object({
  date: z.date(),
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z.number(),
});

const ChartResultSchema = z.object({
  quotes: z.array(OHLCVSchema),
  meta: z.object({
    currency: z.string(),
    symbol: z.string(),
  }),
});

async function fetchDailyOHLCV(ticker: string): Promise<z.infer<typeof ChartResultSchema>> {
  const oneYearAgo = new Date();
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

  const yahooFinance = new YahooFinance();
  const raw = await yahooFinance.chart(ticker, {
    period1: oneYearAgo,
    interval: '1d',
  });

  return ChartResultSchema.parse(raw);
}
```

### Pattern 3: File-Based Cache with TTL
**What:** Cache API responses to disk with metadata (timestamp, TTL), check freshness before fetching.
**When to use:** All external API calls.
**Example:**
```typescript
// src/data/cache.ts
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import writeFileAtomic from 'write-file-atomic';
import path from 'node:path';

interface CacheEntry<T> {
  data: T;
  cachedAt: number;  // Unix timestamp ms
  ttlMs: number;
}

const TTL = {
  PRICES: 15 * 60 * 1000,       // 15 minutes
  FUNDAMENTALS: 24 * 60 * 60 * 1000,  // 24 hours
  NEWS: 60 * 60 * 1000,          // 1 hour
} as const;

async function getCached<T>(
  cacheDir: string,
  key: string,
  ttlMs: number,
  fetcher: () => Promise<T>,
): Promise<T> {
  const filePath = path.join(cacheDir, `${key}.json`);

  if (existsSync(filePath)) {
    const raw = JSON.parse(await readFile(filePath, 'utf-8')) as CacheEntry<T>;
    if (Date.now() - raw.cachedAt < raw.ttlMs) {
      return raw.data;
    }
  }

  const data = await fetcher();
  await mkdir(path.dirname(filePath), { recursive: true });
  const entry: CacheEntry<T> = { data, cachedAt: Date.now(), ttlMs };
  await writeFileAtomic(filePath, JSON.stringify(entry, null, 2));
  return data;
}
```

### Pattern 4: CLI with Commander Subcommands
**What:** Single entry point dispatching to subcommand handlers.
**When to use:** CLI setup.
**Example:**
```typescript
// src/cli.ts
import { Command } from 'commander';
import { loadConfig } from './config/loader.js';

const program = new Command();

program
  .name('opus')
  .description('AI-driven stock trading system')
  .version('0.1.0');

program
  .command('portfolio-status')
  .description('Display current holdings, cash balance, and NAV')
  .action(async () => {
    const config = await loadConfig();
    // ... handler logic
  });

program
  .command('fetch-prices')
  .argument('<tickers...>', 'Stock tickers to fetch')
  .action(async (tickers: string[]) => {
    const config = await loadConfig();
    // ... handler logic
  });

program.parseAsync(process.argv);
```

### Anti-Patterns to Avoid
- **Mutable state object:** Never modify the portfolio object in-place. Always create a new object and write it atomically.
- **Unvalidated external data:** Never use Yahoo Finance response data without Zod.parse() first. Yahoo's API returns inconsistent shapes.
- **Synchronous file I/O in CLI:** Always use async/await for file operations. The CLI should never block.
- **Global mutable cache:** Cache should be file-based, not in-memory Map, because the CLI process is short-lived (starts and exits per command).
- **Catching and swallowing yahoo-finance2 errors:** Always surface API errors clearly. Yahoo's API breaks periodically; the user needs to know.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Atomic file writes | Manual write-to-temp + rename | write-file-atomic | Handles concurrent writes, temp cleanup, Windows edge cases |
| Yahoo Finance API | Raw HTTP + cookie/crumb management | yahoo-finance2 | Cookie/crumb auth is fragile, changes frequently, library handles it |
| CLI parsing | Manual process.argv parsing | commander | Help text, error handling, type coercion, subcommand nesting |
| Zod schema validation | Manual if/typeof checks | zod (already chosen) | Type inference, composable schemas, clear error messages |

**Key insight:** The CLI is short-lived (run command, exit), so in-memory caching is useless. File-based caching is simple enough to hand-roll for 3 TTL tiers. But file writing safety and Yahoo API auth are genuinely complex -- use libraries.

## Common Pitfalls

### Pitfall 1: Yahoo Finance API Instability
**What goes wrong:** Yahoo periodically changes their API, breaking crumb/cookie auth. yahoo-finance2 has had multiple issues (#764, #633) with "Invalid Crumb" errors.
**Why it happens:** Yahoo does not provide an official API. The community reverse-engineers it.
**How to avoid:** Pin yahoo-finance2 to a working version. Wrap all Yahoo calls in try-catch with clear error messages. Design the system to degrade gracefully when Yahoo is down (show cached data with staleness warning).
**Warning signs:** Sudden `FailedYahooValidationError` or HTTP 401/403 from Yahoo.

### Pitfall 2: JSON File Corruption on Crash
**What goes wrong:** Writing portfolio.json with fs.writeFile can produce a truncated file if the process crashes mid-write (CTRL+C, power loss).
**Why it happens:** fs.writeFile is not atomic -- it truncates the file before writing.
**How to avoid:** Use write-file-atomic for ALL state file writes. It writes to a temp file first, then renames atomically.
**Warning signs:** portfolio.json contains partial JSON or is empty after a crash.

### Pitfall 3: Zod Validation Too Strict or Too Loose
**What goes wrong:** Yahoo Finance returns slightly different shapes for different tickers (missing fields, null values, extra fields). Overly strict schemas reject valid data; overly loose schemas let corrupt data through.
**Why it happens:** Yahoo's API is not documented and returns inconsistent data.
**How to avoid:** Use z.object().passthrough() for raw API responses initially, then map to strict internal types. Use .optional() and .nullable() for fields that Yahoo sometimes omits. Test with multiple tickers including non-US stocks.
**Warning signs:** Validation errors that only happen with specific tickers or after market close.

### Pitfall 4: Cache Key Collisions
**What goes wrong:** Cache files for "AAPL" quote vs "AAPL" chart overwrite each other.
**Why it happens:** Using only the ticker as the cache key without the data type.
**How to avoid:** Use composite cache keys: `${type}-${ticker}` (e.g., `chart-AAPL.json`, `quote-AAPL.json`).
**Warning signs:** Getting chart data when you asked for a quote, or vice versa.

### Pitfall 5: ESM Import Issues
**What goes wrong:** Module resolution errors when importing yahoo-finance2 or write-file-atomic in an ESM project.
**Why it happens:** The project uses `"type": "module"` in package.json but some libraries may not fully support ESM.
**How to avoid:** yahoo-finance2 v3 supports ESM. write-file-atomic v7 likely supports ESM (npm-maintained, recent version). Test imports early. If issues arise, use dynamic `import()` or check for default export patterns.
**Warning signs:** `ERR_REQUIRE_ESM` or `SyntaxError: Cannot use import statement` errors.

### Pitfall 6: NAV Calculation with Stale Prices
**What goes wrong:** NAV is calculated using cached prices from hours ago, giving a misleading portfolio value.
**Why it happens:** Cache TTL is 15 minutes, but the user may run portfolio-status after hours.
**How to avoid:** Display the price timestamp alongside NAV. Show "as of HH:MM" in the output. Distinguish between market hours and after-hours pricing.
**Warning signs:** NAV does not change between commands run minutes apart.

## Code Examples

### Config Schema and Loader
```typescript
// src/config/schema.ts
import { z } from 'zod';

export const ConfigSchema = z.object({
  riskLimits: z.object({
    maxPositionPct: z.number().default(10),
    maxSectorPct: z.number().default(30),
    maxRiskPerTradePct: z.number().default(2),
    maxGrossExposurePct: z.number().default(90),
    drawdownCircuitBreakerPct: z.number().default(10),
    monthlyLossLimitPct: z.number().default(5),
    minCashReservePct: z.number().default(20),
  }),
  scoringWeights: z.object({
    fundamental: z.number().default(0.30),
    technical: z.number().default(0.35),
    sentiment: z.number().default(0.10),
    regime: z.number().default(0.25),
  }),
  api: z.object({
    cacheTtl: z.object({
      pricesMs: z.number().default(15 * 60 * 1000),
      fundamentalsMs: z.number().default(24 * 60 * 60 * 1000),
      newsMs: z.number().default(60 * 60 * 1000),
    }),
  }),
  paths: z.object({
    portfolio: z.string().default('state/portfolio.json'),
    navHistory: z.string().default('state/nav-history.json'),
    cache: z.string().default('data/cache'),
    journal: z.string().default('journal'),
  }),
});

export type Config = z.infer<typeof ConfigSchema>;

// src/config/loader.ts
import { readFile } from 'node:fs/promises';
import { ConfigSchema, type Config } from './schema.js';

export async function loadConfig(configPath = 'config.json'): Promise<Config> {
  const raw = await readFile(configPath, 'utf-8');
  return ConfigSchema.parse(JSON.parse(raw));
}
```

### NAV Calculation (Pure Function)
```typescript
// src/portfolio/nav.ts
import type { PortfolioState } from './types.js';

interface PriceMap {
  [ticker: string]: number;
}

interface NAVResult {
  nav: number;
  cash: number;
  invested: number;
  positions: Array<{
    ticker: string;
    shares: number;
    currentPrice: number;
    marketValue: number;
    pnl: number;
    pnlPct: number;
  }>;
  priceTimestamp: Date;
}

export function calculateNAV(
  state: Readonly<PortfolioState>,
  prices: Readonly<PriceMap>,
  priceTimestamp: Date,
): NAVResult {
  const positions = state.positions.map((pos) => {
    const currentPrice = prices[pos.ticker];
    if (currentPrice === undefined) {
      throw new Error(`No price available for ${pos.ticker}`);
    }
    const marketValue = pos.shares * currentPrice;
    const costBasis = pos.shares * pos.avgCost;
    return {
      ticker: pos.ticker,
      shares: pos.shares,
      currentPrice,
      marketValue,
      pnl: marketValue - costBasis,
      pnlPct: ((marketValue - costBasis) / costBasis) * 100,
    };
  });

  const invested = positions.reduce((sum, p) => sum + p.marketValue, 0);
  return {
    nav: state.cash + invested,
    cash: state.cash,
    invested,
    positions,
    priceTimestamp,
  };
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| yahoo-finance (v1, unmaintained) | yahoo-finance2 v3 | 2023 | v3 uses new Yahoo endpoints, handles crumb auth |
| Manual process.argv | commander v14 | Stable | Subcommands, help, types out of the box |
| fs.writeFileSync for state | write-file-atomic | Standard practice | Prevents data corruption |
| Class-based Yahoo wrapper | new YahooFinance() instance in v3 | yahoo-finance2 v3 | v3 requires instantiation vs v2 static methods |

**Deprecated/outdated:**
- yahoo-finance (v1): Unmaintained, uses old Yahoo API endpoints
- yahoo-finance2 v2: Superseded by v3 with new instance-based API

## Open Questions

1. **write-file-atomic ESM compatibility**
   - What we know: v7.0.1 is current, npm-maintained, examples show CJS require()
   - What's unclear: Whether it exports ESM properly for `"type": "module"` projects
   - Recommendation: Test import early in Wave 0. Fallback: dynamic import or manual write-rename pattern.

2. **yahoo-finance2 v3 instance API**
   - What we know: v3 uses `new YahooFinance()` instead of static methods
   - What's unclear: Exact constructor options, error types, rate limiting behavior
   - Recommendation: Test with a simple chart() call in Wave 0 to verify API shape matches docs.

3. **Yahoo Finance reliability for German market hours**
   - What we know: Works for US stocks. Project uses Scalable Capital (German broker).
   - What's unclear: Whether German/European tickers work reliably, delayed quotes timing
   - Recommendation: Test with European tickers (e.g., SAP.DE) early.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest 3.x |
| Config file | None yet -- Wave 0 must create vitest.config.ts |
| Quick run command | `npx vitest run --reporter=verbose` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| FOUND-01 | Read/write portfolio state atomically | unit | `npx vitest run tests/portfolio/state.test.ts -t "state"` | No -- Wave 0 |
| FOUND-02 | Fetch Yahoo Finance OHLCV data | integration | `npx vitest run tests/data/yahoo.test.ts -t "yahoo"` | No -- Wave 0 |
| FOUND-03 | Cache with TTL (15min/24h/1h) | unit | `npx vitest run tests/data/cache.test.ts -t "cache"` | No -- Wave 0 |
| FOUND-04 | CLI subcommands dispatch | unit | `npx vitest run tests/cli.test.ts -t "cli"` | No -- Wave 0 |
| FOUND-05 | Zod validation rejects bad data | unit | `npx vitest run tests/data/validation.test.ts -t "validation"` | No -- Wave 0 |
| FOUND-06 | NAV = Cash + sum(shares * price) | unit | `npx vitest run tests/portfolio/nav.test.ts -t "nav"` | No -- Wave 0 |
| FOUND-07 | NAV history appended daily | unit | `npx vitest run tests/portfolio/nav-history.test.ts -t "history"` | No -- Wave 0 |
| FOUND-08 | Config loaded and validated at startup | unit | `npx vitest run tests/config/loader.test.ts -t "config"` | No -- Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run --reporter=verbose`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `vitest.config.ts` -- Vitest configuration file
- [ ] `tests/portfolio/state.test.ts` -- covers FOUND-01
- [ ] `tests/data/yahoo.test.ts` -- covers FOUND-02 (with mocked HTTP)
- [ ] `tests/data/cache.test.ts` -- covers FOUND-03
- [ ] `tests/cli.test.ts` -- covers FOUND-04
- [ ] `tests/data/validation.test.ts` -- covers FOUND-05
- [ ] `tests/portfolio/nav.test.ts` -- covers FOUND-06
- [ ] `tests/portfolio/nav-history.test.ts` -- covers FOUND-07
- [ ] `tests/config/loader.test.ts` -- covers FOUND-08

## Sources

### Primary (HIGH confidence)
- [yahoo-finance2 on JSR](https://jsr.io/@gadicc/yahoo-finance2/doc) - v3.13.2, available modules, multi-platform support
- [yahoo-finance2 GitHub](https://github.com/gadicc/yahoo-finance2) - API usage, TypeScript types, chart module
- [write-file-atomic GitHub](https://github.com/npm/write-file-atomic) - v7.0.1, atomic write pattern, API
- [commander.js GitHub](https://github.com/tj/commander.js/) - v14.0.3, TypeScript support, subcommands
- [Vitest docs](https://vitest.dev/config/) - Configuration, setup files

### Secondary (MEDIUM confidence)
- [yahoo-finance2 npm](https://www.npmjs.com/package/yahoo-finance2) - Version info, weekly downloads
- [commander npm](https://www.npmjs.com/package/commander) - v14 requires Node v20+

### Tertiary (LOW confidence)
- yahoo-finance2 v3 instance API (`new YahooFinance()`) -- based on JSR docs, not personally verified
- write-file-atomic ESM support in v7 -- not confirmed from package.json

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - All libraries are well-established, actively maintained, TypeScript-native
- Architecture: HIGH - File-based state with atomic writes is a proven pattern for CLI tools
- Pitfalls: HIGH - Yahoo Finance instability is well-documented, atomic write necessity is well-known
- Validation: HIGH - Vitest already configured in package.json, testing patterns are standard

**Research date:** 2026-03-14
**Valid until:** 2026-04-14 (30 days -- stack is stable)
