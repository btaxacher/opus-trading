// ── Handoff Data Interface ──────────────────────────────────────────

export interface HandoffPositionData {
  readonly ticker: string;
  readonly shares: number;
  readonly avgCost: number;
  readonly currentPrice: number;
  readonly pnl: number;
  readonly pnlPct: number;
}

export interface HandoffTradeData {
  readonly ticker: string;
  readonly side: string;
  readonly shares: number;
  readonly price: number;
  readonly timestamp: string;
}

export interface HandoffJournalEntry {
  readonly ticker: string;
  readonly openDate: string;
  readonly entryPrice: number;
  readonly compositeScore: number | null;
}

export interface HandoffPendingOrder {
  readonly ticker: string;
  readonly targetPrice: number;
  readonly expiresAt: string;
}

export interface HandoffData {
  readonly nav: number;
  readonly cash: number;
  readonly invested: number;
  readonly positions: readonly HandoffPositionData[];
  readonly regime: string;
  readonly regimeExposureCap: number;
  readonly recentTrades: readonly HandoffTradeData[];
  readonly openJournalEntries: readonly HandoffJournalEntry[];
  readonly pendingOrders: readonly HandoffPendingOrder[];
  readonly lastUpdated: string;
}

// ── Helpers ─────────────────────────────────────────────────────────

function formatNum(n: number, decimals: number = 2): string {
  return n.toFixed(decimals);
}

function pnlSign(n: number): string {
  return n >= 0 ? '+' : '';
}

// ── Generator ───────────────────────────────────────────────────────

/**
 * Generate HANDOFF.md Markdown from current system state.
 *
 * Sections follow SESS-02 requirements:
 * NAV, Positionen, P&L, Regime, letzte Aktionen, offene Punkte, Prioritaten
 */
export function generateHandoff(data: HandoffData): string {
  const lines: string[] = [];

  // Title
  lines.push('# Opus Trading -- Session Handoff');
  lines.push('');
  lines.push(`> Letzte Aktualisierung: ${data.lastUpdated}`);
  lines.push('');

  // Portfolio summary
  lines.push('## Portfolio-Zusammenfassung');
  lines.push('');
  lines.push(`| Metrik | Wert |`);
  lines.push(`|--------|------|`);
  lines.push(`| NAV | ${formatNum(data.nav)} EUR |`);
  lines.push(`| Cash | ${formatNum(data.cash)} EUR |`);
  lines.push(`| Investiert | ${formatNum(data.invested)} EUR |`);
  lines.push('');

  // Positions
  lines.push('## Offene Positionen');
  lines.push('');

  if (data.positions.length === 0) {
    lines.push('Keine offenen Positionen.');
  } else {
    lines.push('| Ticker | Shares | Avg Cost | Current | P&L | P&L% |');
    lines.push('|--------|--------|----------|---------|-----|------|');
    for (const pos of data.positions) {
      lines.push(
        `| ${pos.ticker} | ${pos.shares} | ${formatNum(pos.avgCost)} | ${formatNum(pos.currentPrice)} | ${pnlSign(pos.pnl)}${formatNum(pos.pnl)} | ${pnlSign(pos.pnlPct)}${formatNum(pos.pnlPct, 1)}% |`,
      );
    }
  }
  lines.push('');

  // Regime
  lines.push('## Regime-Status');
  lines.push('');
  lines.push(`Aktuelles Regime: **${data.regime}** (Max Exposure: ${data.regimeExposureCap}%)`);
  lines.push('');

  // Recent actions
  lines.push('## Letzte Aktionen');
  lines.push('');

  if (data.recentTrades.length === 0) {
    lines.push('Keine aktuellen Trades.');
  } else {
    for (const trade of data.recentTrades) {
      const date = trade.timestamp.slice(0, 10);
      lines.push(`- ${date}: ${trade.side} ${trade.shares}x ${trade.ticker} @ ${formatNum(trade.price)}`);
    }
  }
  lines.push('');

  // Open items
  lines.push('## Offene Punkte');
  lines.push('');

  if (data.openJournalEntries.length === 0 && data.pendingOrders.length === 0) {
    lines.push('Keine offenen Punkte.');
  } else {
    if (data.openJournalEntries.length > 0) {
      lines.push('**Offene Journal-Eintraege:**');
      for (const entry of data.openJournalEntries) {
        const score = entry.compositeScore !== null ? ` (Score: ${entry.compositeScore})` : '';
        lines.push(`- ${entry.ticker} seit ${entry.openDate.slice(0, 10)}, Entry @ ${formatNum(entry.entryPrice)}${score}`);
      }
    }

    if (data.pendingOrders.length > 0) {
      lines.push('');
      lines.push('**Pending Orders:**');
      for (const order of data.pendingOrders) {
        lines.push(`- ${order.ticker} Target @ ${formatNum(order.targetPrice)}, expires ${order.expiresAt.slice(0, 10)}`);
      }
    }
  }
  lines.push('');

  // Priorities
  lines.push('## Prioritaten');
  lines.push('');
  lines.push('<!-- Priorities werden kontextabhaengig von Claude gefuellt -->');
  lines.push('');

  return lines.join('\n');
}
