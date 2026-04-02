# Technology Stack — v2.0 Additions

**Project:** Opus Trading System v2.0 "Smarter Trading Engine"
**Researched:** 2026-03-16
**Focus:** Walk-forward backtesting, NLP sentiment, parameter optimization, trailing stops, vol-sizing, alerting, structured logging

## Baseline (Already Installed -- DO NOT Change)

| Technology | Version | Purpose |
|------------|---------|---------|
| TypeScript + tsx | ^5.7 / ^4.19 | Runtime, no build step |
| yahoo-finance2 | ^3.13.2 | OHLCV, quotes, fundamentals |
| zod | ^3.24.0 | Schema validation |
| commander | ^14.0.3 | CLI framework |
| write-file-atomic | ^7.0.1 | Safe JSON persistence |
| vitest | ^3.0.0 | Testing |

## Recommended New Dependencies for v2.0

### Production Dependencies

| Technology | Version | Purpose | Why This One |
|------------|---------|---------|--------------|
| `afinn-165` | ^2.0.2 | Base AFINN-165 wordlist (3382 words with valence scores) | ESM-native, fully typed with TypeScript, maintained by the `words` org. Pure data -- no runtime logic to audit. |
| `afinn-165-financialmarketnews` | ^3.0.0 | Financial-domain extension (+170 words like "downgrade", "buyback", "rally") | Extends base AFINN-165 with finance-specific terms. Critical for trading headlines where general-purpose wordlists miss domain jargon. |
| `pino` | ^10.3.1 | Structured JSON logging | 5x faster than Winston, async I/O, JSON-native output. Replaces scattered `console.log` calls with structured, queryable logs. Built-in TypeScript types (no `@types/` needed since v9+). |

### Dev Dependencies

| Technology | Version | Purpose | Why This One |
|------------|---------|---------|--------------|
| `pino-pretty` | ^13.1.3 | Human-readable dev log formatting | Transforms Pino JSON into colorized terminal output during development. Dev-only -- never in production path. |

### No External Dependencies Needed

These v2.0 features require ZERO new npm packages:

| Feature | Approach | Rationale |
|---------|----------|-----------|
| Walk-forward backtesting | Extend existing `src/backtest/engine.ts` with train/test window splitting | Orchestration logic over existing scoring functions -- no framework needed |
| Portfolio simulation + equity curves | New module using existing NAV/performance math | Array math on daily P&L -- trivial to implement natively |
| Parameter sweep optimization | Grid search over scoring weights with Sharpe objective | Nested loops calling existing `runBacktest()` -- no optimization library warranted for grid search |
| Trailing stops | Extension to existing `src/portfolio/risk.ts` | Track high-water-mark per position, compute trail distance from ATR -- pure arithmetic |
| Volatility-based position sizing | Extension to existing position sizing in `src/decision/scoring.ts` | ATR-based sizing: `risk_amount / (atr_multiple * atr)` -- one formula |
| Discord webhook alerting | Node.js built-in `fetch()` to Discord webhook URL | Single POST with JSON body -- adding a library for this is absurd |
| Telegram alerting | Node.js built-in `fetch()` to `api.telegram.org/bot{token}/sendMessage` | Same rationale -- one HTTP call, no library needed |

---

## Detailed Rationale Per Feature Area

### 1. AFINN-Based NLP Sentiment Analysis

**Current state:** `src/analysis/sentiment.ts` uses hand-rolled keyword lists (~30 positive, ~18 negative words) with simple counting. No valence scoring, no tokenization, no negation handling.

**Upgrade path:** Replace keyword lists with AFINN-165 wordlist (3382 words, each scored -5 to +5 for emotional valence) plus financial-domain extensions.

**Why two packages, not the `sentiment` npm package:**
- The `sentiment` npm package (v5.0.2) bundles AFINN + emoji + tokenizer into one opinionated package, but it uses CommonJS and adds emoji sentiment ranking we do not need for financial headlines.
- Using `afinn-165` + `afinn-165-financialmarketnews` directly gives us the raw wordlists as JSON maps. We keep full control over tokenization, temporal decay, and source-weighting logic. The existing `scoreSentiment()` function becomes a thin loop over the wordlist instead of keyword matching.

**Integration point:**
```typescript
// Before: hand-rolled keywords
const POSITIVE_KEYWORDS = ['beat', 'upgrade', ...]; // 14 words
const NEGATIVE_KEYWORDS = ['miss', 'downgrade', ...]; // 18 words

// After: AFINN-165 + financial extension (3500+ words with valence)
import { afinn165 } from 'afinn-165';
import { afinn165FinancialMarketNews } from 'afinn-165-financialmarketnews';

const LEXICON = { ...afinn165, ...afinn165FinancialMarketNews };
// "bankruptcy" = -3, "upgrade" = 2, "buyback" = 2, etc.
```

**Temporal decay and source weighting:** Implemented as pure TypeScript math on top of the wordlist scores. No library needed -- multiply score by `exp(-lambda * age_days)` for decay, multiply by source weight factor.

**Confidence:** HIGH -- both packages are ESM-native, TypeScript-typed, stable (no breaking changes in 3 years), and pure data (JSON maps, zero runtime dependencies).

---

### 2. Walk-Forward Backtesting with Portfolio Simulation

**Current state:** `src/backtest/engine.ts` has single-ticker replay with `replayTechnical()` producing `DailySignal[]` and `ScoreBand[]` statistics. No portfolio simulation, no equity curve, no walk-forward validation.

**What needs to be built (no new deps):**

| Component | Lines (est.) | Builds On |
|-----------|-------------|-----------|
| Walk-forward splitter (anchored/rolling windows) | ~80 | New utility |
| Multi-ticker portfolio simulator (cash, positions, fills) | ~200 | Extends `BacktestResult` types |
| Equity curve generator (daily NAV array) | ~60 | Reuses `computeDailyReturns()` from `performance.ts` |
| Drawdown overlay on equity curve | ~40 | Reuses `computeMaxDrawdown()` from `performance.ts` |
| CSV/JSON export for equity data | ~30 | Reuses existing `src/utils/csv.ts` |

**Walk-forward approach:**
```
Total period: 2022-01-01 to 2025-12-31 (4 years)
Training window: 2 years rolling
Test window: 6 months forward

Step 1: Train 2022-01 to 2023-12, Test 2024-01 to 2024-06
Step 2: Train 2022-07 to 2024-06, Test 2024-07 to 2024-12
Step 3: Train 2023-01 to 2024-12, Test 2025-01 to 2025-06
...
```

**Why no backtesting framework:** The TypeScript ecosystem has no mature backtesting framework. Python has backtrader/zipline, but we are TypeScript-only. Our backtest is simple enough (daily bars, long-only equities, no leverage) that a custom implementation is cleaner than importing a framework.

**Confidence:** HIGH -- extends existing proven engine, all data sources already available.

---

### 3. Parameter Sweep Optimization (Sharpe Objective)

**Current state:** Scoring weights are manually set in `config.json` (`tech: 0.35, fund: 0.30, sent: 0.10, regime: 0.25`). No systematic way to validate these.

**Approach:** Grid search over weight combinations, run walk-forward backtest for each, select combination maximizing out-of-sample Sharpe ratio.

**Why grid search, not a proper optimizer:**
- Parameter space is small: 4 weights that sum to 1.0, tested in 0.05 increments = ~1000 combinations
- Each backtest run takes seconds (pure in-memory array operations on cached OHLCV)
- Grid search is exhaustive, deterministic, and trivially parallelizable
- No need for scipy.optimize, genetic algorithms, or Bayesian optimization for this problem size

**Why no optimization library:**

| Library | Verdict | Reason |
|---------|---------|--------|
| `ml-optimize` | REJECT | Abandoned (last update 2019), no TS types |
| `optimization-js` | REJECT | CJS only, 0 downloads, unmaintained |
| Custom grid search | USE THIS | 50 lines of nested loops, full control, deterministic |

**Integration point:** New `src/backtest/optimizer.ts` module that:
1. Generates weight combinations (grid with step size)
2. For each combination, runs walk-forward backtest
3. Computes out-of-sample Sharpe for each
4. Returns sorted results with best weights

**Confidence:** HIGH -- trivial to implement, no external dependency warranted.

---

### 4. Trailing Stops and Volatility-Based Position Sizing

**Current state:**
- `src/portfolio/risk.ts` has fixed-percentage checks but no trailing stop logic
- Position sizing uses simple percentage-of-NAV in `computePositionSize()`
- ATR is already computed in `src/analysis/indicators.ts` (`computeATR()`)

**Trailing stops -- no new deps:**
```typescript
// Track per-position high-water-mark
interface TrailingStopState {
  readonly ticker: string;
  readonly highWaterMark: number;  // highest price since entry
  readonly trailPct: number;       // e.g., 0.08 for 8% trail
  readonly trailATRMultiple: number; // alternative: 2 * ATR
  readonly stopPrice: number;      // hwm * (1 - trailPct) or hwm - multiple * atr
}
```

**Volatility sizing -- no new deps:**
```typescript
// Kelly-lite: risk_amount / (atr_multiple * atr)
// risk_amount = NAV * maxRiskPerTradePct (2% = 400 EUR on 20k)
// atr_multiple = 2.0 (standard for swing trading)
// shares = risk_amount / (atr_multiple * atr_in_eur)
```

Both features are pure arithmetic extensions to existing risk module. ATR data is already available from the technical analysis pipeline.

**Confidence:** HIGH -- formulas are standard, ATR already computed.

---

### 5. Discord/Telegram Webhook Alerting

**Current state:** No alerting. Claude reports during session, but between sessions the system is silent.

**Approach:** Use Node.js built-in `fetch()` for both platforms. Zero dependencies.

**Discord webhook:**
```typescript
await fetch(DISCORD_WEBHOOK_URL, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    username: 'Opus Trading',
    embeds: [{ title: 'Stop Alert', description: `${ticker} within 2% of stop`, color: 0xFF0000 }]
  })
});
```

**Telegram Bot API:**
```typescript
await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ chat_id: CHAT_ID, text: message, parse_mode: 'Markdown' })
});
```

**Configuration:** Add webhook URLs and bot tokens to `config.json` under a new `alerting` key. Validate with Zod schema.

**Alert types to implement:**
- Stop-loss proximity (< 2% from stop)
- Circuit breaker triggered
- New trade signal (composite > threshold)
- Daily P&L summary

**Why no Discord.js or Telegraf:** These are full bot frameworks for handling incoming messages, commands, and interactions. We only SEND one-way alerts. A single `fetch()` call is all that is needed. Adding discord.js (49 MB installed) for a webhook POST is engineering malpractice.

**Confidence:** HIGH -- webhook APIs are stable and well-documented for both platforms.

---

### 6. Structured Logging with Pino

**Current state:** The codebase uses no logging library. Output goes to `console.log` / `console.error` in CLI commands, and structured data is written to JSON files.

**Why Pino over alternatives:**

| Logger | Speed | Size | TS Types | JSON Native | Verdict |
|--------|-------|------|----------|-------------|---------|
| Pino | 5x fastest | ~400KB | Built-in | Yes | USE THIS |
| Winston | Baseline | ~2MB | @types/ | Plugin needed | Too heavy for CLI tool |
| Bunyan | 2x slower | ~1MB | @types/ | Yes | Abandoned (last release 2019) |
| console.log | N/A | 0 | N/A | No | Current state, not structured |

**Pino is the right choice because:**
1. JSON output by default -- structured, machine-parseable, grep-friendly
2. Built-in TypeScript types since v9+ (no @types/ package needed)
3. Child loggers for contextual logging (`logger.child({ ticker: 'AAPL', phase: 'scoring' })`)
4. Async by default -- will not block the event loop during heavy backtesting
5. pino-pretty for dev, raw JSON for production/log aggregation

**Integration approach:**
```typescript
// src/utils/logger.ts
import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  transport: process.env.NODE_ENV === 'development'
    ? { target: 'pino-pretty', options: { colorize: true } }
    : undefined, // raw JSON in production
});

// Usage in modules:
const log = logger.child({ module: 'risk' });
log.warn({ ticker: 'AAPL', drawdown: 8.5 }, 'approaching circuit breaker');
```

**Rollout strategy:** Introduce Pino incrementally. New v2.0 modules use it from the start. Existing modules migrate gradually -- not a v2.0 blocker to convert all existing code.

**Confidence:** HIGH -- Pino v10.3.1 is the current stable release, widely adopted, actively maintained.

---

## Alternatives Considered

| Category | Recommended | Alternative | Why Not |
|----------|-------------|-------------|---------|
| Sentiment NLP | afinn-165 + financial extension | `sentiment` npm (v5.0.2) | CJS-only, bundles emoji scoring we do not need, less control over tokenization |
| Sentiment NLP | afinn-165 + financial extension | `afinn.ts` (GitHub) | Not published to npm, single-maintainer, no financial extension |
| Logging | Pino v10 | Winston v3 | 5x slower, larger install, no built-in TS types, JSON not default |
| Logging | Pino v10 | Bunyan | Abandoned since 2019 |
| Parameter optimization | Grid search (hand-rolled) | `optimization-js` | Unmaintained, CJS only |
| Walk-forward backtest | Custom engine | Python backtrader via child_process | Cross-language complexity, breaks tsx-only constraint |
| Discord alerts | Native fetch | `discord.js` | 49MB for a single POST call |
| Telegram alerts | Native fetch | `telegraf` / `node-telegram-bot-api` | Full bot frameworks for one-way alerts |
| Trailing stops | Extend risk.ts | External risk library | No maintained TS risk library exists |

---

## Installation

```bash
# New production dependencies (3 packages, ~500KB total)
npm install afinn-165 afinn-165-financialmarketnews pino

# New dev dependency (pretty-print for development)
npm install -D pino-pretty
```

**Total new dependency footprint:** ~500KB installed. No native modules, no build steps, all ESM-compatible.

---

## New Module File Structure

```
src/
  analysis/
    sentiment.ts          # MODIFY: Replace keyword lists with AFINN-165 lexicon
    sentiment-nlp.ts      # NEW: Tokenizer, temporal decay, source weighting
  backtest/
    engine.ts             # MODIFY: Add portfolio simulation mode
    walk-forward.ts       # NEW: Walk-forward window splitting and orchestration
    optimizer.ts          # NEW: Grid search over weight combinations
    equity-curve.ts       # NEW: Equity curve generation and export
    types.ts              # MODIFY: Add WalkForwardConfig, EquityCurve types
  portfolio/
    risk.ts               # MODIFY: Add trailing stop checks
    trailing-stop.ts      # NEW: Trailing stop state management
    vol-sizing.ts         # NEW: Volatility-based position sizing
  alerting/
    webhook.ts            # NEW: Discord + Telegram webhook sender
    alerts.ts             # NEW: Alert trigger logic (stop proximity, circuit breaker, signals)
    types.ts              # NEW: Alert types and config schema
  utils/
    logger.ts             # NEW: Pino logger factory with child logger support
```

---

## API Budget Impact

### Added by v2.0

| Feature | API | Additional Calls | Frequency |
|---------|-----|-----------------|-----------|
| Walk-forward backtest | Yahoo Finance | ~200 (multi-ticker historical data) | On-demand, heavily cached |
| Parameter sweep | None (reuses cached data) | 0 | Runs on cached OHLCV |
| NLP sentiment | Finnhub (existing) | 0 additional | Same news feed, better parsing |
| Trailing stops | Yahoo Finance (existing prices) | 0 additional | Uses already-fetched prices |
| Vol-sizing | None (uses existing ATR) | 0 additional | ATR from technical analysis |
| Alerting | Discord/Telegram | ~5-10 webhook calls/day | Only on alert triggers |

**Verdict:** Minimal API budget increase. Walk-forward backtest is the only feature needing additional Yahoo calls, and those are cached after first fetch. AFINN sentiment reuses existing Finnhub news data.

---

## Sources

- [afinn-165 npm](https://www.npmjs.com/package/afinn-165) -- v2.0.2, ESM, fully typed -- HIGH confidence
- [afinn-165-financialmarketnews npm](https://www.npmjs.com/package/afinn-165-financialmarketnews) -- v3.0.0, financial domain extension -- HIGH confidence
- [afinn-165-financialmarketnews GitHub](https://github.com/theryan722/afinn-165-financialmarketnews) -- +170 financial terms -- HIGH confidence
- [Pino npm](https://www.npmjs.com/package/pino) -- v10.3.1, latest stable -- HIGH confidence
- [Pino GitHub releases](https://github.com/pinojs/pino/releases) -- active development -- HIGH confidence
- [pino-pretty npm](https://www.npmjs.com/package/pino-pretty) -- v13.1.3, dev formatter -- HIGH confidence
- [Pino Logger Guide 2026 (SigNoz)](https://signoz.io/guides/pino-logger/) -- setup patterns -- MEDIUM confidence
- [Discord Webhooks Guide 2025](https://inventivehq.com/blog/discord-webhooks-guide/) -- payload examples -- MEDIUM confidence
- [Telegram Bot API sendMessage](https://core.telegram.org/bots/api#sendmessage) -- official docs -- HIGH confidence
- [discord-webhook-node npm](https://www.npmjs.com/package/discord-webhook-node) -- evaluated and rejected (native fetch preferred) -- LOW confidence
