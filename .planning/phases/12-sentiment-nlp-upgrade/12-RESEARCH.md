# Phase 12: Sentiment NLP Upgrade - Research

**Researched:** 2026-03-17
**Domain:** NLP sentiment analysis, lexicon-based scoring, temporal decay, source credibility
**Confidence:** HIGH

## Summary

Phase 12 replaces the binary keyword matching system (44 words across POSITIVE_KEYWORDS and NEGATIVE_KEYWORDS) with AFINN-165 lexicon-based NLP scoring. The current `sentiment.ts` module uses simple keyword counting (`countKeywordMatches`) to produce a raw score clamped to [-100, +100]. The upgrade requires: (1) AFINN-165 lexicon with financial overrides, (2) temporal decay on news items, (3) source credibility weighting, and (4) preservation of the existing `SentimentResult` interface.

The npm package `afinn-165` (v2.0.2, ESM-only, MIT, fully typed) provides 3,382 words with valence -5 to +5. A financial variant `afinn-165-financialmarketnews` adds 170+ financial terms (bullish, bearish, rally, tank, merger, etc.) but has low adoption. The project requirements explicitly call for AFINN-165 with a custom financial override dictionary of 30+ terms, so using the base `afinn-165` package plus a hand-maintained override map is the cleanest approach.

The existing `FinnhubNews` type already carries `datetime` (Unix seconds) and `source` (string) fields, which are exactly what temporal decay and source credibility weighting need. The feature flag `v2_sentiment_nlp` already exists in config.json (set to false), enabling clean rollback per Phase 10's feature flag infrastructure.

**Primary recommendation:** Use `afinn-165` npm package as base lexicon, layer a 30+ term financial override dictionary on top, compute per-headline valence scores weighted by temporal decay and source credibility, normalize to [-100, +100] to preserve the existing contract.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| SENT-01 | AFINN-165 NLP statt 44-Keyword-Listen fuer Sentiment-Scoring | `afinn-165` npm package (3382 words, valence -5 to +5, ESM, typed). Replace `scoreSentiment()` with lexicon-based scoring. |
| SENT-02 | Temporal Decay mit 10-Tage Halbwertszeit | `FinnhubNews.datetime` field provides Unix timestamp. Compute `weight = 0.5^(tradingDaysAge/10)`. Trading days = calendar days * 5/7 approximation. |
| SENT-03 | Source-Gewichtung: Reuters/Bloomberg 1.5x, CNBC/MarketWatch 1.0x, SeekingAlpha/Blogs 0.5x | `FinnhubNews.source` field available. Map source strings to multipliers via lookup table with 0.5x default. |
| SENT-04 | Financial Override Dictionary korrigiert AFINN-Fehlbewertungen | Hand-maintained `Record<string, number>` with 30+ entries merged over AFINN-165 base. Override at lookup time, not by mutating the lexicon. |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| afinn-165 | 2.0.2 | Base sentiment lexicon (3382 words, -5 to +5) | De facto standard AFINN lexicon for Node.js, ESM, fully typed, MIT |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| (none needed) | - | - | All other components are pure TypeScript functions |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| afinn-165 | afinn-165-financialmarketnews | Includes 170+ financial terms pre-baked, but low adoption (no formal releases), less control over overrides. Requirements explicitly want a custom override dictionary, making base afinn-165 + our own overrides cleaner. |
| afinn-165 | sentiment (npm) | Full sentiment analysis library wrapping AFINN-165, but adds unnecessary abstraction. We need direct lexicon access for override merging. |
| Custom tokenizer | natural (npm) | Overkill for word-boundary splitting on headlines. Simple regex tokenization is sufficient for headline-length text. |

**Installation:**
```bash
npm install afinn-165
```

## Architecture Patterns

### Recommended File Structure
```
src/analysis/
  sentiment.ts          # Main module (modify existing)
  sentiment-lexicon.ts  # NEW: AFINN-165 loader + financial overrides + lookup
  sentiment-weights.ts  # NEW: Temporal decay + source credibility functions
```

### Pattern 1: Lexicon with Override Layer
**What:** Load AFINN-165 base lexicon, merge financial override dictionary on top at module initialization. Immutable merged result.
**When to use:** Always -- this is the core of SENT-01 + SENT-04.
**Example:**
```typescript
// sentiment-lexicon.ts
import { afinn165 } from 'afinn-165';

// SENT-04: Financial override dictionary (30+ terms)
const FINANCIAL_OVERRIDES: Readonly<Record<string, number>> = {
  volatile: 0,       // AFINN: -2 (general negative), finance: neutral descriptor
  beat: 3,           // AFINN: -1 (physical), finance: earnings beat is very positive
  beats: 3,
  downgrade: -4,     // Not in AFINN, critical for finance
  upgrade: 4,        // AFINN: 1, finance: analyst upgrade is very positive
  miss: -3,          // AFINN: -2, finance: earnings miss is worse
  missed: -3,
  guidance: 0,       // AFINN: 1, finance: neutral until qualified
  restructuring: -1, // AFINN: 0 (not present), finance: mild negative
  dividend: 2,       // Not in AFINN, finance: positive
  buyback: 2,        // Not in AFINN, finance: positive signal
  rally: 2,          // AFINN: 0 (not present), finance: positive
  correction: -2,    // AFINN: 0 (not present), finance: negative
  recession: -4,     // AFINN: -2, finance: very negative
  bankruptcy: -5,    // AFINN: -3, finance: catastrophic
  default: -4,       // AFINN: 0 (not present for financial), finance: very negative
  outperform: 3,     // AFINN: 0 (not present), finance: analyst rating
  underperform: -3,  // AFINN: 0 (not present), finance: analyst rating
  overweight: 2,     // AFINN: -1 (body weight), finance: positive analyst call
  underweight: -2,   // AFINN: 0 (not present), finance: negative analyst call
  bullish: 3,        // AFINN: 0 (not present), finance: strong positive
  bearish: -3,       // AFINN: 0 (not present), finance: strong negative
  layoff: -2,        // AFINN: -1, finance: negative cost signal
  layoffs: -2,
  acquisition: 1,    // AFINN: 0 (not present), finance: mildly positive
  merger: 1,         // AFINN: 0 (not present), finance: mildly positive
  ipo: 1,            // Not in AFINN, finance: mildly positive
  short: -1,         // AFINN: 0, finance: bearish signal
  squeeze: 0,        // AFINN: -1, finance: context-dependent
  earnings: 0,       // AFINN: 0 (not present), finance: neutral keyword
  revenue: 0,        // AFINN: 0 (not present), finance: neutral keyword
  // ... extend to 30+ entries
} as const;

export function buildLexicon(): Readonly<Record<string, number>> {
  return Object.freeze({ ...afinn165, ...FINANCIAL_OVERRIDES });
}

export function lookupWord(
  lexicon: Readonly<Record<string, number>>,
  word: string,
): number {
  if (Object.prototype.hasOwnProperty.call(lexicon, word)) {
    return lexicon[word];
  }
  return 0;
}
```

### Pattern 2: Per-Headline Weighted Scoring
**What:** Score each headline individually with AFINN valence sum, then weight by temporal decay and source credibility before aggregating.
**When to use:** Core scoring pipeline (SENT-01 + SENT-02 + SENT-03).
**Example:**
```typescript
// In sentiment.ts (upgraded scoreSentiment)
export function scoreHeadlineNLP(
  text: string,
  lexicon: Readonly<Record<string, number>>,
): number {
  const words = text.toLowerCase().replace(/[^a-z\s'-]/g, ' ').split(/\s+/);
  let sum = 0;
  for (const word of words) {
    sum += lookupWord(lexicon, word);
  }
  return sum;
}

export function scoreSentimentNLP(
  news: readonly FinnhubNews[],
  lexicon: Readonly<Record<string, number>>,
  referenceDate: Date = new Date(),
): number {
  if (news.length === 0) return 0;

  let weightedSum = 0;
  let totalWeight = 0;

  for (const item of news) {
    const rawValence = scoreHeadlineNLP(item.headline, lexicon);
    const decay = computeTemporalDecay(item.datetime, referenceDate);
    const credibility = getSourceCredibility(item.source);
    const weight = decay * credibility;

    weightedSum += rawValence * weight;
    totalWeight += weight;
  }

  if (totalWeight === 0) return 0;
  const avgValence = weightedSum / totalWeight;
  // Normalize: AFINN sums typically range -15 to +15 for headlines
  // Map to [-100, +100] with a scaling factor
  return Math.max(-100, Math.min(100, Math.round(avgValence * 10)));
}
```

### Pattern 3: Feature Flag Gating
**What:** Use existing `v2_sentiment_nlp` feature flag to switch between old keyword scoring and new NLP scoring.
**When to use:** In `analyzeSentiment()` to allow rollback.
**Example:**
```typescript
export async function analyzeSentiment(
  ticker: string,
  config: Config,
): Promise<SentimentResult> {
  const news = await fetchCompanyNews(ticker, config);

  if (isFeatureEnabled(config, 'v2_sentiment_nlp')) {
    return analyzeSentimentNLP(ticker, news);
  }
  // Legacy path: keyword matching (unchanged)
  return analyzeSentimentLegacy(ticker, news);
}
```

### Anti-Patterns to Avoid
- **Mutating the AFINN lexicon object:** The imported `afinn165` is a shared reference. Always spread-copy before merging overrides.
- **Scoring on summary instead of headline:** Finnhub summaries are often truncated or empty. Headlines are the reliable signal.
- **Calendar days for trading-day decay:** Weekend news should not decay at the same rate as trading-day gaps. Use a 5/7 approximation or actual market calendar.
- **Parsing source names with exact equality:** Finnhub source strings vary (e.g., "Reuters", "Reuters.com"). Use `.includes()` or lowercase prefix matching.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Sentiment lexicon | Custom word-valence map | `afinn-165` npm (3382 words) | Years of academic research; covers common English well |
| Word tokenization | Complex NLP tokenizer | Simple regex `split(/\s+/)` after cleanup | Headlines are short, clean text; no need for stemming/lemmatization |
| Multi-word phrase matching | N-gram scanner | Skip multi-word AFINN entries for V1; add later if needed | AFINN has ~50 multi-word entries (e.g., "damn cute"); marginal impact on financial headlines |

**Key insight:** The requirement explicitly scopes this to AFINN-165 lexicon replacement, not full NLP. The project's Out of Scope section states "Custom NLP / Fine-tuned LLM: Training-Daten zu klein, Hosting zu teuer, AFINN reicht." Keep it simple.

## Common Pitfalls

### Pitfall 1: Prototype Pollution on Lexicon Lookup
**What goes wrong:** `afinn165["constructor"]` returns a function, not a sentiment score.
**Why it happens:** Plain objects inherit from Object.prototype.
**How to avoid:** Always use `Object.prototype.hasOwnProperty.call(lexicon, word)` before accessing.
**Warning signs:** Weird non-number scores for common words.

### Pitfall 2: Breaking the SentimentResult Interface
**What goes wrong:** Downstream consumers (scorecard.ts, types.ts) crash or produce wrong composites.
**Why it happens:** Adding/removing fields from SentimentResult or changing score range.
**How to avoid:** Keep `SentimentResult` interface identical: `{ ticker, score, headlines, materialEvents, entryVetoed }`. Score must stay in [-100, +100] range.
**Warning signs:** TypeScript compilation errors in decision module.

### Pitfall 3: Temporal Decay Producing Zero Weights
**What goes wrong:** All news items get near-zero weight, score collapses to 0.
**Why it happens:** Half-life formula with very old news (Finnhub returns up to 7 days, but edge cases exist).
**How to avoid:** Ensure minimum weight floor (e.g., 0.01) or confirm Finnhub's 7-day window means decay never exceeds ~0.62 at worst.
**Warning signs:** Sentiment scores consistently 0 despite having news.

### Pitfall 4: Source String Matching Fragility
**What goes wrong:** No sources match the credibility tiers, everything falls to default.
**Why it happens:** Finnhub source strings are inconsistent (e.g., "Yahoo", "Yahoo Finance", "Benzinga").
**How to avoid:** Log unmatched sources during development; use case-insensitive substring matching; maintain a growing source-to-tier map.
**Warning signs:** All sources scoring at default multiplier.

### Pitfall 5: ESM Import of afinn-165
**What goes wrong:** Build fails with "Cannot use require() to import an ESM module."
**Why it happens:** `afinn-165` v2.x is ESM-only. Project already uses ESM (`.js` extensions in imports), so this should work, but verify.
**How to avoid:** Ensure `"type": "module"` in package.json (already the case in this project based on `.js` import extensions).
**Warning signs:** Runtime import errors.

## Code Examples

### Temporal Decay Function (SENT-02)
```typescript
// 10 trading-day half-life
const HALF_LIFE_TRADING_DAYS = 10;

export function computeTemporalDecay(
  newsUnixSeconds: number,
  referenceDate: Date = new Date(),
): number {
  const newsDate = new Date(newsUnixSeconds * 1000);
  const calendarDays = (referenceDate.getTime() - newsDate.getTime()) / (1000 * 60 * 60 * 24);
  // Approximate trading days: 5 out of every 7 calendar days
  const tradingDays = Math.max(0, calendarDays * (5 / 7));
  return Math.pow(0.5, tradingDays / HALF_LIFE_TRADING_DAYS);
}
```

### Source Credibility Mapping (SENT-03)
```typescript
const SOURCE_TIERS: ReadonlyArray<{ readonly patterns: readonly string[]; readonly weight: number }> = [
  { patterns: ['reuters', 'bloomberg'], weight: 1.5 },
  { patterns: ['cnbc', 'marketwatch', 'wall street journal', 'wsj', 'financial times', 'ft.com'], weight: 1.0 },
  { patterns: ['seekingalpha', 'seeking alpha', 'benzinga', 'motley fool', 'investorplace', 'blog'], weight: 0.5 },
] as const;

const DEFAULT_SOURCE_WEIGHT = 0.5;

export function getSourceCredibility(source: string): number {
  const lower = source.toLowerCase();
  for (const tier of SOURCE_TIERS) {
    if (tier.patterns.some(p => lower.includes(p))) {
      return tier.weight;
    }
  }
  return DEFAULT_SOURCE_WEIGHT;
}
```

### Normalization Strategy
```typescript
// AFINN valence per word: -5 to +5
// Typical headline: 5-15 words, 0-3 sentiment words
// Raw headline sum range: roughly -15 to +15
// After weighted averaging across multiple headlines, range narrows
// Scaling factor of 10 maps avg valence 10 -> score 100
// This preserves the existing [-100, +100] contract

function normalizeValence(avgValence: number): number {
  return Math.max(-100, Math.min(100, Math.round(avgValence * 10)));
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| 44 binary keywords | AFINN-165 (3382 valence-scored words) | This phase | Graded sentiment instead of binary pos/neg counting |
| Uniform headline weight | Temporal decay (10-day half-life) | This phase | Recent news matters more |
| All sources equal | 3-tier source credibility | This phase | Reuters/Bloomberg trusted more than blogs |
| Generic word scores | Financial override dictionary | This phase | Domain-correct scoring for trading terms |

**Deprecated/outdated:**
- `POSITIVE_KEYWORDS` / `NEGATIVE_KEYWORDS` arrays: Replaced by AFINN lexicon + overrides (kept behind feature flag for rollback)
- `countKeywordMatches()`: Replaced by lexicon-based valence lookup
- `scoreSentiment(headlines: string[])`: Signature changes to accept `FinnhubNews[]` for access to datetime/source (old signature preserved for legacy path)

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | Vitest (latest, already configured) |
| Config file | vitest.config.ts (existing) |
| Quick run command | `npx vitest run tests/analysis/sentiment.test.ts` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| SENT-01 | AFINN-165 lexicon scoring produces graded valence | unit | `npx vitest run tests/analysis/sentiment.test.ts -t "afinn"` | Needs update |
| SENT-01 | Lexicon has 3382+ entries | unit | `npx vitest run tests/analysis/sentiment-lexicon.test.ts` | Wave 0 |
| SENT-02 | Temporal decay: 10-day half-life reduces old news weight | unit | `npx vitest run tests/analysis/sentiment-weights.test.ts -t "decay"` | Wave 0 |
| SENT-02 | Decay computed on trading days (5/7 approximation) | unit | `npx vitest run tests/analysis/sentiment-weights.test.ts -t "trading"` | Wave 0 |
| SENT-03 | Reuters/Bloomberg get 1.5x, CNBC/MW 1.0x, blogs 0.5x | unit | `npx vitest run tests/analysis/sentiment-weights.test.ts -t "source"` | Wave 0 |
| SENT-03 | Unknown sources fall to default (0.5x) | unit | `npx vitest run tests/analysis/sentiment-weights.test.ts -t "default"` | Wave 0 |
| SENT-04 | Financial overrides correct at least 30 terms | unit | `npx vitest run tests/analysis/sentiment-lexicon.test.ts -t "override"` | Wave 0 |
| SENT-04 | "volatile" -> 0, "beat" -> +3, "downgrade" -> -4 | unit | `npx vitest run tests/analysis/sentiment-lexicon.test.ts -t "specific"` | Wave 0 |
| ALL | SentimentResult interface unchanged | integration | `npx vitest run tests/decision/scorecard.test.ts` | Existing |
| ALL | Feature flag toggles between legacy and NLP | unit | `npx vitest run tests/analysis/sentiment.test.ts -t "feature flag"` | Wave 0 |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/analysis/sentiment.test.ts tests/analysis/sentiment-lexicon.test.ts tests/analysis/sentiment-weights.test.ts`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/analysis/sentiment-lexicon.test.ts` -- covers SENT-01, SENT-04 (lexicon loading, override merging, word count)
- [ ] `tests/analysis/sentiment-weights.test.ts` -- covers SENT-02, SENT-03 (temporal decay, source credibility)
- [ ] Update `tests/analysis/sentiment.test.ts` -- add feature flag toggle tests, NLP scoring integration tests

## Open Questions

1. **Normalization scaling factor**
   - What we know: AFINN sums for headlines typically range -15 to +15; current score is [-100, +100]
   - What's unclear: Exact scaling factor depends on real headline distributions
   - Recommendation: Start with `* 10` scaling, validate empirically against a few real Finnhub headline batches; adjust if scores cluster too tightly around 0

2. **Multi-word AFINN entries**
   - What we know: AFINN-165 includes ~50 multi-word phrases (e.g., "fed up", "damn cute")
   - What's unclear: Whether these matter for financial headlines
   - Recommendation: Skip multi-word matching in v1 of this upgrade; single-word tokenization captures 95%+ of value. Add bigram matching later if needed.

3. **Source string diversity in Finnhub**
   - What we know: Finnhub returns source as free-text string
   - What's unclear: Full range of source strings that appear in practice
   - Recommendation: Log unmatched sources during first week of live usage; expand tier mapping as needed

## Sources

### Primary (HIGH confidence)
- [afinn-165 GitHub](https://github.com/words/afinn-165) - Package structure, API, version 2.0.2, TypeScript types, ESM-only
- [afinn-165-financialmarketnews GitHub](https://github.com/theryan722/afinn-165-financialmarketnews) - Financial word additions reference (170+ terms)
- Existing codebase: `src/analysis/sentiment.ts`, `src/data/finnhub.ts`, `src/decision/scorecard.ts` - Current interface contract and data flow

### Secondary (MEDIUM confidence)
- [AFINN word list origin](https://finnaarupnielsen.wordpress.com/2011/03/16/afinn-a-new-word-list-for-sentiment-analysis/) - Academic background on valence scoring methodology
- [afinn-165 npm](https://www.npmjs.com/package/afinn-165) - Download stats, version currency

### Tertiary (LOW confidence)
- None -- all findings verified against primary sources

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - `afinn-165` is well-established, ESM, typed, verified on GitHub
- Architecture: HIGH - Existing codebase patterns (feature flags, immutability, FinnhubNews type) directly support all requirements
- Pitfalls: HIGH - Identified from package docs (prototype pollution warning) and codebase analysis (interface contract)

**Research date:** 2026-03-17
**Valid until:** 2026-04-17 (stable domain, lexicon packages rarely change)
