# Phase 5: Journal, Learning Loop & Session Continuity - Research

**Researched:** 2026-03-15
**Domain:** Trade journaling, statistical pattern extraction, session state management
**Confidence:** HIGH

## Summary

Phase 5 completes the Opus Trading v1 by adding three capabilities: (1) automatic trade journal entries on position open/close, (2) periodic performance reviews with statistical pattern extraction, and (3) seamless session continuity via HANDOFF.md automation.

The existing codebase provides all necessary hooks. `record-trade` in `cli.ts` already persists trades to `state/trade-history.json` and the `TradeRecord` schema captures ticker, side, shares, price, sector, timestamp, and slippage. The `Scorecard` type from `decision/types.ts` carries thesis-level data (composite score, setup type, entry/stop/target, R:R ratio). The journal module at `src/journal/` exists as an empty directory. File I/O patterns are well-established: `write-file-atomic` for atomic writes, Zod for validation, `readJsonFile`/`writeJsonFile` utilities in `src/utils/fs.ts`.

**Primary recommendation:** Build pure functions for journal entry creation, review generation, and learning extraction. Hook journal writes into the existing `record-trade` CLI flow. Store journal entries as individual JSON files in `journal/trades/`, reviews as Markdown in `journal/reviews/`, and learnings in `state/learnings.json`. HANDOFF.md generation reuses existing portfolio state, NAV, and regime data.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| JRNL-01 | Trade journal entry on position open and close | Hook into record-trade CLI; create JournalEntry type with open/close lifecycle |
| JRNL-02 | Journal entry contains thesis, setup type, scores, holding duration, P&L | Scorecard type has all scores; TradeRecord has price/timestamp; compute P&L from entry vs exit |
| JRNL-03 | Weekly performance reviews as Markdown | Aggregate closed journal entries by week; compute win rate, avg R-multiple |
| JRNL-04 | Monthly reviews with statistics (win rate, avg R-multiple, sector attribution) | Group by month; sector from Position type; R-multiple from (exit - entry) / (entry - stop) |
| LERN-01 | Extract patterns after 20+ closed trades | Filter closedTrades.length >= 20; group by setup type and regime |
| LERN-02 | Store extracted rules in learnings.json | Zod schema for LearningRule; atomic write to state/learnings.json |
| LERN-03 | Rule changes require min 20 trades per category + statistical significance | Per-category count check; chi-squared or binomial significance test |
| LERN-04 | Flag low-confidence conclusions explicitly | Confidence field on LearningRule; threshold-based flagging |
| SESS-01 | HANDOFF.md auto-updated at session end | CLI command `update-handoff`; reads portfolio, NAV, regime, pending orders |
| SESS-02 | HANDOFF.md contains NAV, positions, P&L, regime, last actions, open items, priorities | Template-based Markdown generation from existing state files |
| SESS-03 | Session start always reads HANDOFF.md first | CLI `session-start` command or documentation convention (Claude reads HANDOFF.md) |
</phase_requirements>

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| zod | ^3.24 | Schema validation for journal entries, learnings | Already used throughout project |
| write-file-atomic | ^7.0 | Atomic file writes for journal/learning persistence | Already used throughout project |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| (none needed) | - | - | All dependencies already in project |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Individual JSON files per trade | Single trades.json array | Individual files safer (no read-modify-write race), easier to browse, but more files on disk. Individual files win for journal use case. |
| Chi-squared significance | Simple confidence intervals | Chi-squared more rigorous but overkill for 20-50 trades. Use simple proportion-based confidence instead. |

**Installation:**
```bash
# No new dependencies needed
```

## Architecture Patterns

### Recommended Project Structure
```
src/journal/
  types.ts          # JournalEntry, LearningRule, ReviewStats Zod schemas
  journal.ts        # createOpenEntry, closeEntry, readEntry, listEntries
  review.ts         # generateWeeklyReview, generateMonthlyReview
  learning.ts       # extractPatterns, readLearnings, writeLearnings
  handoff.ts        # generateHandoff, readHandoff
journal/
  trades/           # Individual journal entry files: {id}.json
  reviews/          # Markdown review files: weekly-2026-W12.md, monthly-2026-03.md
state/
  learnings.json    # Extracted learning rules
  HANDOFF.md        # Session continuity (already exists)
```

### Pattern 1: Journal Entry Lifecycle (Open + Close)
**What:** A journal entry is created when a BUY trade is recorded (open). It is updated/closed when a SELL trade fully closes the position.
**When to use:** Every record-trade CLI invocation.
**Example:**
```typescript
// On BUY: create journal entry
interface JournalEntry {
  readonly id: string;           // Same as trade ID
  readonly ticker: string;
  readonly sector: string;
  readonly openDate: string;     // ISO datetime
  readonly closeDate: string | null;
  readonly side: 'LONG';        // System only does buys per Phase 4 decision
  readonly shares: number;
  readonly entryPrice: number;
  readonly exitPrice: number | null;
  readonly stopLoss: number;
  readonly targetPrice: number;
  readonly compositeScore: number;
  readonly technicalScore: number;
  readonly fundamentalScore: number;
  readonly sentimentScore: number;
  readonly regimeScore: number;
  readonly regime: string;       // RISK_ON, RISK_OFF, etc.
  readonly setupType: string;    // pullback-to-sma, breakout, etc.
  readonly thesis: string;       // Generated reasoning
  readonly expectedHoldingDays: number;
  readonly actualHoldingDays: number | null;
  readonly pnl: number | null;
  readonly pnlPct: number | null;
  readonly rMultiple: number | null;  // (exit - entry) / (entry - stop)
  readonly slippage: number | null;
  readonly status: 'open' | 'closed';
}
```

### Pattern 2: R-Multiple Calculation
**What:** The core performance metric. Measures profit/loss in units of initial risk.
**When to use:** On trade close.
**Example:**
```typescript
function computeRMultiple(
  entryPrice: number,
  exitPrice: number,
  stopLoss: number,
): number {
  const riskPerShare = Math.abs(entryPrice - stopLoss);
  if (riskPerShare === 0) return 0;
  return (exitPrice - entryPrice) / riskPerShare;
}
```

### Pattern 3: Statistical Significance for Learnings
**What:** Before storing a learning rule, verify it has enough data and the result is not random noise.
**When to use:** Pattern extraction after 20+ trades per category.
**Example:**
```typescript
// Wilson score interval for proportions (win rate)
// If lower bound of 95% CI > 50%, the edge is statistically significant
function wilsonLowerBound(wins: number, total: number, z: number = 1.96): number {
  if (total === 0) return 0;
  const phat = wins / total;
  const denominator = 1 + (z * z) / total;
  const center = phat + (z * z) / (2 * total);
  const spread = z * Math.sqrt((phat * (1 - phat) + (z * z) / (4 * total)) / total);
  return (center - spread) / denominator;
}

interface LearningRule {
  readonly id: string;
  readonly category: string;     // 'setup_type' | 'regime' | 'sector'
  readonly key: string;          // e.g., 'breakout', 'RISK_ON', 'Technology'
  readonly metric: string;       // 'win_rate' | 'avg_r_multiple'
  readonly value: number;
  readonly sampleSize: number;
  readonly confidence: 'high' | 'medium' | 'low';
  readonly description: string;
  readonly updatedAt: string;
}
```

### Pattern 4: HANDOFF.md Template Generation
**What:** Generate structured Markdown from portfolio state, NAV, regime, and recent activity.
**When to use:** `update-handoff` CLI command at session end.
**Example:**
```typescript
function generateHandoff(
  nav: NAVResult,
  regimeState: RegimeState,
  recentTrades: readonly TradeRecord[],
  pendingOrders: readonly PendingOrder[],
  openJournalEntries: readonly JournalEntry[],
): string {
  // Template-based Markdown generation
  const lines: string[] = [];
  lines.push('# Opus Trading -- Session Handoff');
  lines.push(`> Letzte Aktualisierung: ${new Date().toISOString().slice(0, 10)}`);
  // ... sections for NAV, positions, regime, actions, open items, priorities
  return lines.join('\n');
}
```

### Anti-Patterns to Avoid
- **Coupling journal write to trade execution logic:** Keep journal as a side-effect called AFTER portfolio state is updated, not mixed into applyTrade.
- **Storing all journal entries in one file:** Use individual files per entry to avoid read-modify-write races and keep entries browsable.
- **Premature pattern extraction:** Do NOT extract patterns with fewer than 20 trades per category. The system must enforce this minimum strictly.
- **Over-engineering statistical tests:** Wilson score interval is sufficient for win rate significance. No need for full hypothesis testing frameworks.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Atomic file writes | Custom temp-file-rename | write-file-atomic (already in project) | Handles edge cases on Windows |
| Schema validation | Manual type checks | Zod schemas (already in project) | Consistent with rest of codebase |
| UUID generation | Custom ID generator | crypto.randomUUID() (already used in project) | Built-in, cryptographically random |
| Date formatting | Custom date utils | ISO string slicing (project pattern) | Consistent with existing code |

**Key insight:** This phase is 100% about data structure design and file I/O patterns that already exist in the project. No new libraries needed. The complexity is in the domain logic (R-multiples, statistical significance, review aggregation), not in the infrastructure.

## Common Pitfalls

### Pitfall 1: Journal Entry Not Created on Partial Position Close
**What goes wrong:** If a user sells 50 of 100 shares, the system might not create a proper close entry or might close the entire journal entry.
**Why it happens:** The execution module supports partial sells (applySellTrade reduces shares).
**How to avoid:** Track journal entries per trade, not per position. Each BUY creates an open entry. Each SELL creates a close event proportional to shares sold. If position reduces but does not close entirely, create a partial-close journal entry.
**Warning signs:** P&L calculations are wrong for partial exits.

### Pitfall 2: Missing Scorecard Data at Journal Creation Time
**What goes wrong:** When `record-trade` is called, the user may not have run `score-idea` first, so there is no cached scorecard.
**Why it happens:** The CLI flow does not enforce score-idea before record-trade.
**How to avoid:** Make scorecard data optional in journal entries. If no scorecard was cached, store what is available from the trade record (price, shares, sector) and mark scores as null. The journal entry is still valid without full scoring data.
**Warning signs:** Null scores in journal entries for manually entered trades.

### Pitfall 3: R-Multiple Division by Zero
**What goes wrong:** If entry price equals stop loss, R-multiple calculation divides by zero.
**Why it happens:** Edge case in technical analysis or manually entered trades without proper stop.
**How to avoid:** Guard with `if (riskPerShare === 0) return 0` (same pattern as Phase 2 zero-ATR guard).
**Warning signs:** NaN or Infinity in review statistics.

### Pitfall 4: Stale HANDOFF.md After Crash
**What goes wrong:** If the session crashes before update-handoff runs, HANDOFF.md is stale.
**Why it happens:** HANDOFF.md is updated at session end, not continuously.
**How to avoid:** This is acceptable per design (human-in-the-loop system). Document that HANDOFF.md may be stale if previous session ended abnormally. The portfolio.json is always up-to-date since trades update it atomically.
**Warning signs:** HANDOFF.md timestamp significantly older than last trade timestamp.

### Pitfall 5: Learning Rules Based on Insufficient Data
**What goes wrong:** System extracts "breakout win rate is 80%" from 5 trades, leading to overconfidence.
**Why it happens:** No minimum sample size enforcement.
**How to avoid:** Enforce 20-trade minimum per category (LERN-03). Flag anything with <30 trades as "low confidence". Use Wilson score interval to determine if a result is statistically distinguishable from random.
**Warning signs:** High-confidence rules with small sample sizes.

## Code Examples

### Connecting Journal to Record-Trade Flow
```typescript
// In cli.ts record-trade action, AFTER portfolio state is written:

// Create journal entry for BUY
if (trade.side === 'BUY') {
  try {
    const entry = createOpenEntry(trade, scorecard);  // scorecard may be null
    await writeJournalEntry(config.paths.journal, entry);
  } catch {
    // Journal write is best-effort, don't fail the trade
  }
}

// Close journal entry for SELL (full or partial)
if (trade.side === 'SELL') {
  try {
    const openEntry = await findOpenEntry(config.paths.journal, trade.ticker);
    if (openEntry) {
      const closedEntry = closeEntry(openEntry, trade);
      await writeJournalEntry(config.paths.journal, closedEntry);
    }
  } catch {
    // Journal close is best-effort
  }
}
```

### Weekly Review Generation
```typescript
function generateWeeklyReview(
  entries: readonly JournalEntry[],
  weekStart: string,  // ISO date string
  weekEnd: string,
): string {
  const closed = entries.filter(
    (e) => e.status === 'closed' && e.closeDate !== null
      && e.closeDate >= weekStart && e.closeDate <= weekEnd,
  );

  const wins = closed.filter((e) => (e.pnl ?? 0) > 0);
  const winRate = closed.length > 0 ? (wins.length / closed.length) * 100 : 0;
  const avgR = closed.length > 0
    ? closed.reduce((sum, e) => sum + (e.rMultiple ?? 0), 0) / closed.length
    : 0;
  const totalPnl = closed.reduce((sum, e) => sum + (e.pnl ?? 0), 0);

  const lines: string[] = [];
  lines.push(`# Weekly Review: ${weekStart} to ${weekEnd}`);
  lines.push('');
  lines.push(`| Metric | Value |`);
  lines.push(`|--------|-------|`);
  lines.push(`| Trades Closed | ${closed.length} |`);
  lines.push(`| Win Rate | ${winRate.toFixed(1)}% |`);
  lines.push(`| Avg R-Multiple | ${avgR.toFixed(2)} |`);
  lines.push(`| Total P&L | ${totalPnl.toFixed(2)} EUR |`);
  // ... sector breakdown, per-trade details
  return lines.join('\n');
}
```

### Learning Extraction
```typescript
function extractPatterns(
  closedEntries: readonly JournalEntry[],
  minSampleSize: number = 20,
): readonly LearningRule[] {
  const rules: LearningRule[] = [];

  // Group by setup type
  const bySetup = groupBy(closedEntries, (e) => e.setupType);
  for (const [setupType, trades] of Object.entries(bySetup)) {
    if (trades.length < minSampleSize) continue;

    const wins = trades.filter((t) => (t.pnl ?? 0) > 0);
    const winRate = wins.length / trades.length;
    const avgR = trades.reduce((s, t) => s + (t.rMultiple ?? 0), 0) / trades.length;
    const lowerBound = wilsonLowerBound(wins.length, trades.length);

    rules.push({
      id: crypto.randomUUID(),
      category: 'setup_type',
      key: setupType,
      metric: 'win_rate',
      value: winRate,
      sampleSize: trades.length,
      confidence: lowerBound > 0.5 ? 'high' : trades.length >= 30 ? 'medium' : 'low',
      description: `${setupType}: ${(winRate * 100).toFixed(0)}% win rate (n=${trades.length}), avg R=${avgR.toFixed(2)}`,
      updatedAt: new Date().toISOString(),
    });
  }

  // Same pattern for regime, sector groupings...
  return rules;
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Single JSON array for journal | Individual files per entry | Project convention | Safer, no read-modify-write races |
| Manual HANDOFF.md editing | Auto-generated from state | This phase | Eliminates human error in handoff |
| Gut-feel pattern recognition | Statistical significance checks | This phase | Prevents overfitting on small samples |

## Open Questions

1. **Scorecard caching between score-idea and record-trade**
   - What we know: score-idea outputs to console, record-trade does not read scorecard
   - What's unclear: Should we cache the last scorecard to disk so record-trade can attach it to journal entries?
   - Recommendation: Cache last scorecard per ticker in `state/last-scorecard-{ticker}.json` with short TTL (1 hour). On record-trade BUY, read cached scorecard if available. If stale or missing, create journal entry without scores.

2. **Partial position close journal handling**
   - What we know: applySellTrade supports partial sells
   - What's unclear: Should a partial sell create a new "partial close" journal entry or update the existing open entry?
   - Recommendation: Create a separate "partial close" journal entry with proportional P&L. Keep the original open entry as-is until fully closed. This preserves audit trail.

3. **Session start read-HANDOFF enforcement**
   - What we know: CLAUDE.md says "Jede Session beginnt mit: HANDOFF.md lesen"
   - What's unclear: Is this enforced in code or just a convention for Claude?
   - Recommendation: It is a Claude convention, not code-enforced. SESS-03 is satisfied by documenting this in CLAUDE.md and making HANDOFF.md content comprehensive enough that Claude can reconstruct context.

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Framework | vitest ^3.0.0 |
| Config file | vitest.config.ts |
| Quick run command | `npx vitest run tests/journal/` |
| Full suite command | `npx vitest run` |

### Phase Requirements to Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| JRNL-01 | Create journal entry on open/close | unit | `npx vitest run tests/journal/journal.test.ts -t "create"` | Wave 0 |
| JRNL-02 | Entry contains thesis, scores, P&L | unit | `npx vitest run tests/journal/journal.test.ts -t "contains"` | Wave 0 |
| JRNL-03 | Weekly review generation | unit | `npx vitest run tests/journal/review.test.ts -t "weekly"` | Wave 0 |
| JRNL-04 | Monthly review with stats | unit | `npx vitest run tests/journal/review.test.ts -t "monthly"` | Wave 0 |
| LERN-01 | Extract patterns after 20+ trades | unit | `npx vitest run tests/journal/learning.test.ts -t "extract"` | Wave 0 |
| LERN-02 | Store rules in learnings.json | unit | `npx vitest run tests/journal/learning.test.ts -t "store"` | Wave 0 |
| LERN-03 | Min 20 trades + significance | unit | `npx vitest run tests/journal/learning.test.ts -t "minimum"` | Wave 0 |
| LERN-04 | Flag low-confidence | unit | `npx vitest run tests/journal/learning.test.ts -t "confidence"` | Wave 0 |
| SESS-01 | HANDOFF.md auto-update | unit | `npx vitest run tests/journal/handoff.test.ts -t "generate"` | Wave 0 |
| SESS-02 | HANDOFF.md contains required sections | unit | `npx vitest run tests/journal/handoff.test.ts -t "sections"` | Wave 0 |
| SESS-03 | Session start reads HANDOFF | manual-only | N/A (Claude convention) | N/A |

### Sampling Rate
- **Per task commit:** `npx vitest run tests/journal/`
- **Per wave merge:** `npx vitest run`
- **Phase gate:** Full suite green before `/gsd:verify-work`

### Wave 0 Gaps
- [ ] `tests/journal/journal.test.ts` -- covers JRNL-01, JRNL-02
- [ ] `tests/journal/review.test.ts` -- covers JRNL-03, JRNL-04
- [ ] `tests/journal/learning.test.ts` -- covers LERN-01, LERN-02, LERN-03, LERN-04
- [ ] `tests/journal/handoff.test.ts` -- covers SESS-01, SESS-02

## Sources

### Primary (HIGH confidence)
- Project codebase analysis: src/portfolio/execution.ts, src/decision/types.ts, src/config/schema.ts
- Project codebase analysis: src/cli.ts (record-trade flow, existing stub for run-review)
- Project codebase analysis: src/utils/fs.ts (readJsonFile, writeJsonFile patterns)
- Project codebase analysis: src/portfolio/pending-orders.ts (file I/O pattern)

### Secondary (MEDIUM confidence)
- Wilson score interval: standard statistical method for proportion confidence intervals
- R-multiple: standard trading performance metric (Van Tharp methodology)

### Tertiary (LOW confidence)
- None

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - No new dependencies, all patterns established in prior phases
- Architecture: HIGH - Journal/review/learning structure follows existing module patterns exactly
- Pitfalls: HIGH - All pitfalls identified from actual codebase analysis (partial sells, missing scorecard, division by zero)

**Research date:** 2026-03-15
**Valid until:** 2026-04-15 (stable domain, no external API changes)
