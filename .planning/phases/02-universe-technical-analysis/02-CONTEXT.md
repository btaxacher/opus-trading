# Phase 2: Universe & Technical Analysis - Context

**Gathered:** 2026-03-15
**Status:** Ready for planning

<domain>
## Phase Boundary

Filter a tradeable stock universe from the Scalable Capital investable set and compute technical scores (0-100) with entry/stop/target levels and setup pattern recognition for any stock. Fundamental scoring, regime classification, and sentiment are separate phases.

</domain>

<decisions>
## Implementation Decisions

### Universe source & maintenance
- Static JSON file with Scalable Capital-available tickers, sector, market cap, exchange
- Filter: Market Cap > 5 Mrd EUR, Avg Volume > 500K
- Refreshed manually (edit JSON) — no scraping needed for MVP
- 5 wildcard slots stored in separate section of same file with rationale field

### Technical indicators
- SMA(20, 50, 200), RSI(14), MACD(12,26,9), ATR(14) — all computed from cached Yahoo OHLCV data
- Pure TypeScript computation, no external TA library (indicators are straightforward math)

### Setup pattern detection
- 4 patterns equally weighted: Pullback-to-SMA, Breakout, Mean-Reversion, Gap-and-Go
- Each pattern outputs confidence level and specific entry/stop/target levels
- Pattern-dependent stop placement (ATR-based): typically 1.5-2× ATR below entry
- Target based on R:R minimum 2:1

### Technical score formula
- Trend alignment (SMA stacking): 30 points
- Momentum (RSI zone, MACD signal): 25 points
- Setup quality (pattern match confidence): 30 points
- Risk/Reward ratio: 15 points
- Score 0-100, higher = stronger technical setup

### CLI output
- `opus universe` — compact table: Ticker | Sector | Market Cap | Volume | Wildcard?
- `opus score-idea AAPL` — detailed scorecard: all indicators, setup detected, entry/stop/target, R:R, technical score with breakdown

### Claude's Discretion
- Exact pattern detection thresholds (e.g., how close to SMA for "pullback")
- ATR multiplier fine-tuning for stop/target per pattern
- Universe JSON file structure and initial stock selection
- Output formatting details (colors, alignment, separators)

</decisions>

<specifics>
## Specific Ideas

No specific requirements — user trusts Claude's judgment on most efficient implementation. Keep it simple, correct, and well-tested.

</specifics>

<code_context>
## Existing Code Insights

### Reusable Assets
- `fetchDailyOHLCV(ticker, config)` — returns 1-year daily OHLCV with Zod validation and caching
- `OHLCVSchema` / `OHLCV` type — date, open, high, low, close, volume
- `getCached(dir, key, ttl, fetcher)` — file-based cache with TTL
- `formatNAV()` / `formatOHLCV()` — CLI output formatting utilities in `utils/format.ts`
- `Config` with `scoringWeights.technical: 0.35` and `paths.cache`

### Established Patterns
- Zod schemas define types, parse validates at boundary
- `loadConfig()` provides all config with defaults
- `Object.freeze()` for immutable returns
- `process.exitCode = 1` for error handling (no process.exit)
- Commander with stubCommand pattern — `screen-universe` and `score-idea` already stubbed

### Integration Points
- `cli.ts` line 83: `stubCommand('screen-universe', ...)` — replace with real implementation
- `cli.ts` line 88-92: `score-idea` stub — replace with technical scoring
- New modules: `src/analysis/universe.ts`, `src/analysis/technical.ts`, `src/analysis/indicators.ts`
- Universe data: `data/universe.json` (static stock list)

</code_context>

<deferred>
## Deferred Ideas

None — discussion stayed within phase scope

</deferred>

---

*Phase: 02-universe-technical-analysis*
*Context gathered: 2026-03-15*
