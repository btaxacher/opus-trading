import type { InsiderActivity } from '../analysis/insider.js';
import type { FMPInsiderTrade } from '../data/fmp.js';
import type { NAVResult, NAVPositionDetail } from '../portfolio/nav.js';
import type { ChartResult } from '../data/types.js';
import type {
  FilteredUniverse,
  UniverseStock,
  WildcardStock,
  TechnicalResult,
  DetectedPattern,
  FundamentalResult,
} from '../analysis/types.js';
import type { ScreenResult } from '../analysis/screener.js';
import type { RegimeState } from '../analysis/regime.js';
import type { SentimentResult, FormattedHeadline } from '../analysis/sentiment.js';
import type { Scorecard } from '../decision/types.js';
import type { RiskCheckResult } from '../portfolio/risk.js';
import type { TradeRecord } from '../portfolio/execution.js';
import type { PortfolioState } from '../portfolio/types.js';
import type { MetricResult, MaxDrawdownResult, BenchmarkResult } from '../analysis/performance.js';

function formatPrice(n: number): string {
  return n.toFixed(2);
}

function formatPct(n: number): string {
  return n.toFixed(1);
}

function formatVolume(n: number): string {
  return n.toLocaleString('en-US');
}

function pnlPrefix(value: number): string {
  return value >= 0 ? '+' : '';
}

function padR(s: string, width: number): string {
  return s.padEnd(width);
}

function padL(s: string, width: number): string {
  return s.padStart(width);
}

function formatPositionRow(p: NAVPositionDetail): string {
  const ticker = padR(p.ticker, 8);
  const shares = padL(String(p.shares), 8);
  const price = padL(formatPrice(p.currentPrice), 10);
  const mktVal = padL(formatPrice(p.marketValue), 12);
  const pnl = padL(`${pnlPrefix(p.pnl)}${formatPrice(p.pnl)}`, 12);
  const pnlPct = padL(`${pnlPrefix(p.pnlPct)}${formatPct(p.pnlPct)}%`, 8);
  return `  ${ticker}${shares}${price}${mktVal}${pnl}${pnlPct}`;
}

export function formatNAV(result: NAVResult): string {
  const lines: string[] = [];

  lines.push(`NAV: ${formatPrice(result.nav)} EUR | Cash: ${formatPrice(result.cash)} EUR | Invested: ${formatPrice(result.invested)} EUR`);
  lines.push('');

  if (result.positions.length === 0) {
    lines.push('  No open positions.');
  } else {
    const header =
      `  ${padR('Ticker', 8)}${padL('Shares', 8)}${padL('Price', 10)}${padL('Mkt Value', 12)}${padL('P&L', 12)}${padL('P&L%', 8)}`;
    lines.push(header);
    lines.push(`  ${'-'.repeat(58)}`);
    for (const pos of result.positions) {
      lines.push(formatPositionRow(pos));
    }
  }

  lines.push('');
  const ts = result.priceTimestamp instanceof Date
    ? result.priceTimestamp
    : new Date(result.priceTimestamp as unknown as string);
  lines.push(`As of ${ts.toISOString()}`);

  if (result.warnings.length > 0) {
    lines.push('');
    for (const warning of result.warnings) {
      lines.push(`  ⚠ ${warning}`);
    }
  }

  return lines.join('\n');
}

export function formatOHLCV(ticker: string, data: ChartResult): string {
  const lines: string[] = [];
  const quotes = data.quotes;

  if (quotes.length === 0) {
    lines.push(`${ticker}: No data available.`);
    return lines.join('\n');
  }

  const firstDate = new Date(quotes[0].date);
  const lastDate = new Date(quotes[quotes.length - 1].date);
  lines.push(`${ticker} (${data.meta.currency}) | ${firstDate.toISOString().slice(0, 10)} to ${lastDate.toISOString().slice(0, 10)}`);
  lines.push('');

  // Last 5 data points
  const recent = quotes.slice(-5);
  const header =
    `  ${padR('Date', 12)}${padL('Open', 10)}${padL('High', 10)}${padL('Low', 10)}${padL('Close', 10)}${padL('Volume', 14)}`;
  lines.push(header);
  lines.push(`  ${'-'.repeat(66)}`);

  for (const q of recent) {
    const date = padR(new Date(q.date).toISOString().slice(0, 10), 12);
    const open = padL(formatPrice(q.open), 10);
    const high = padL(formatPrice(q.high), 10);
    const low = padL(formatPrice(q.low), 10);
    const close = padL(formatPrice(q.close), 10);
    const vol = padL(formatVolume(q.volume), 14);
    lines.push(`  ${date}${open}${high}${low}${close}${vol}`);
  }

  // Summary
  const currentPrice = quotes[quotes.length - 1].close;
  const highs = quotes.map((q) => q.high);
  const lows = quotes.map((q) => q.low);
  const high52 = Math.max(...highs);
  const low52 = Math.min(...lows);

  lines.push('');
  lines.push(`Current: ${formatPrice(currentPrice)} | 52-week range: ${formatPrice(low52)} - ${formatPrice(high52)}`);

  return lines.join('\n');
}

function formatMarketCap(bln: number): string {
  return `${bln.toFixed(1)}B`;
}

function formatUniverseRow(
  stock: UniverseStock | WildcardStock,
  isWildcard: boolean,
): string {
  const ticker = padR(stock.ticker, 10);
  const sector = padR(stock.sector, 22);
  const cap = padL(formatMarketCap(stock.marketCapBln), 10);
  const vol = padL(formatVolume(stock.avgVolume), 14);
  const wc = isWildcard ? 'yes' : '';
  return `  ${ticker}${sector}${cap}${vol}  ${wc}`;
}

export function formatUniverse(universe: FilteredUniverse): string {
  const lines: string[] = [];

  lines.push(`Filtered Universe: ${universe.totalCount} stocks`);
  lines.push('');

  const header = `  ${padR('Ticker', 10)}${padR('Sector', 22)}${padL('Mkt Cap', 10)}${padL('Avg Volume', 14)}  Wildcard`;
  lines.push(header);
  lines.push(`  ${'-'.repeat(64)}`);

  for (const stock of universe.stocks) {
    lines.push(formatUniverseRow(stock, false));
  }

  for (const wc of universe.wildcards) {
    lines.push(formatUniverseRow(wc, true));
  }

  return lines.join('\n');
}

function formatPatternName(name: string): string {
  return name
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function formatPatternRow(p: DetectedPattern): string {
  const name = padR(formatPatternName(p.name), 20);
  const conf = padL(`${(p.confidence * 100).toFixed(0)}%`, 6);
  const entry = padL(formatPrice(p.entry), 10);
  const stop = padL(formatPrice(p.stopLoss), 10);
  const target = padL(formatPrice(p.target), 10);
  return `  ${name}${conf}${entry}${stop}${target}`;
}

export function formatTechnicalResult(result: TechnicalResult): string {
  const lines: string[] = [];
  const ind = result.indicators;

  // Header
  lines.push(`Technical Analysis: ${result.ticker}`);
  lines.push(`${'='.repeat(60)}`);
  lines.push('');

  // Section 1: Indicators
  lines.push('Indicators');
  lines.push(`${'-'.repeat(40)}`);
  lines.push(`  SMA 20:     ${padL(formatPrice(ind.sma20), 10)}`);
  lines.push(`  SMA 50:     ${padL(formatPrice(ind.sma50), 10)}`);
  lines.push(`  SMA 200:    ${padL(formatPrice(ind.sma200), 10)}`);
  lines.push(`  RSI (14):   ${padL(formatPct(ind.rsi), 10)}`);
  lines.push(`  MACD:       ${padL(ind.macd.macdLine.toFixed(2), 10)}`);
  lines.push(`  Signal:     ${padL(ind.macd.signalLine.toFixed(2), 10)}`);
  lines.push(`  Histogram:  ${padL(ind.macd.histogram.toFixed(2), 10)}`);
  lines.push(`  ATR (14):   ${padL(ind.atr.toFixed(2), 10)}`);
  lines.push('');

  // Section 2: Detected Patterns
  lines.push('Detected Patterns');
  lines.push(`${'-'.repeat(40)}`);
  if (result.patterns.length === 0) {
    lines.push('  No setup patterns detected');
  } else {
    const header = `  ${padR('Pattern', 20)}${padL('Conf', 6)}${padL('Entry', 10)}${padL('Stop', 10)}${padL('Target', 10)}`;
    lines.push(header);
    for (const p of result.patterns) {
      lines.push(formatPatternRow(p));
    }
  }
  lines.push('');

  // Section 3: Best Setup
  lines.push('Best Setup');
  lines.push(`${'-'.repeat(40)}`);
  if (result.bestEntry === 0) {
    lines.push('  No actionable setup');
  } else {
    lines.push(`  Entry:      ${padL(formatPrice(result.bestEntry), 10)}`);
    lines.push(`  Stop-Loss:  ${padL(formatPrice(result.bestStopLoss), 10)}`);
    lines.push(`  Target:     ${padL(formatPrice(result.bestTarget), 10)}`);
    lines.push(`  R:R Ratio:  ${padL(`${result.bestRiskRewardRatio.toFixed(1)}:1`, 10)}`);
  }
  lines.push('');

  // Section 4: Score Breakdown
  const s = result.score;
  lines.push('Score Breakdown');
  lines.push(`${'-'.repeat(40)}`);
  lines.push(`  Trend Alignment:  ${padL(`${s.trendAlignment}`, 4)} / 30`);
  lines.push(`  Momentum:         ${padL(`${s.momentum}`, 4)} / 25`);
  lines.push(`  Setup Quality:    ${padL(`${s.setupQuality}`, 4)} / 30`);
  lines.push(`  Risk/Reward:      ${padL(`${s.riskReward}`, 4)} / 15`);
  lines.push(`  ${'─'.repeat(28)}`);
  lines.push(`  TOTAL:            ${padL(`${s.total}`, 4)} / 100`);

  return lines.join('\n');
}

export function formatRegimeResult(state: RegimeState): string {
  const lines: string[] = [];

  lines.push('Market Regime Analysis');
  lines.push('='.repeat(60));
  lines.push('');

  lines.push(`Current Regime:  ${state.currentRegime} (max exposure: ${state.exposureCap}%)`);
  lines.push(`Confirmed at:    ${state.confirmedAt}`);
  lines.push('');

  if (state.pendingRegime !== null) {
    lines.push(`Pending:         ${state.pendingRegime} (day ${state.pendingDays}/3)`);
    lines.push('');
  }

  lines.push('Signals');
  lines.push('-'.repeat(40));

  const sig = state.signals;
  lines.push(`  Index vs SMA200:  ${padL(sig.indexAboveSMA200 ? 'Above' : 'Below', 10)}`);
  lines.push(`  VIX Level:        ${padL(formatPrice(sig.vixLevel), 10)}`);
  lines.push(`  Yield Spread:     ${padL(sig.yieldSpread.toFixed(2), 10)}`);
  lines.push(`  Breadth Ratio:    ${padL(sig.breadthRatio.toFixed(4), 10)}`);
  if (sig.creditSpread !== undefined) {
    lines.push(`  Credit Spread:    ${padL(sig.creditSpread.toFixed(2), 10)}  (HY OAS, FRED)`);
  }

  return lines.join('\n');
}

export function formatFundamentalResult(result: FundamentalResult): string {
  const lines: string[] = [];
  const s = result.score;

  lines.push(`Fundamental Analysis: ${result.ticker}`);
  lines.push('='.repeat(60));
  lines.push('');

  lines.push('Score Breakdown');
  lines.push('-'.repeat(40));
  lines.push(`  Quality:     ${padL(`${s.quality}`, 4)} / 40`);
  lines.push(`  Growth:      ${padL(`${s.growth}`, 4)} / 30`);
  lines.push(`  Valuation:   ${padL(`${s.valuation}`, 4)} / 30`);
  lines.push(`  ${'─'.repeat(24)}`);
  lines.push(`  TOTAL:       ${padL(`${s.total}`, 4)} / 100`);
  lines.push('');

  lines.push('Red Flags');
  lines.push('-'.repeat(40));
  if (result.redFlags.length === 0) {
    lines.push('  No red flags');
  } else {
    for (const flag of result.redFlags) {
      const icon = flag.severity === 'critical' ? 'CRITICAL' : 'WARNING';
      lines.push(`  [${icon}] ${flag.description}`);
    }
  }
  lines.push('');

  lines.push('Earnings');
  lines.push('-'.repeat(40));
  if (result.nextEarningsDate !== null) {
    lines.push(`  Next earnings: ${result.nextEarningsDate}`);
    const diffMs = new Date(result.nextEarningsDate).getTime() - Date.now();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    if (diffDays >= 0 && diffDays <= 14) {
      lines.push(`  WARNING: Earnings in ${diffDays} days`);
    }
  } else {
    lines.push('  No upcoming earnings data');
  }

  return lines.join('\n');
}

function sentimentLabel(score: number): string {
  if (score > 20) return 'Bullish';
  if (score < -20) return 'Bearish';
  return 'Neutral';
}

function formatHeadlineRow(h: FormattedHeadline): string {
  const date = padR(h.date, 12);
  const source = padR(h.source.slice(0, 16), 18);
  const sent = padR(h.sentiment, 10);
  return `  ${date}${source}${sent}${h.headline.slice(0, 60)}`;
}

export function formatSentimentResult(result: SentimentResult): string {
  const lines: string[] = [];

  lines.push(`Sentiment Analysis: ${result.ticker}`);
  lines.push('='.repeat(60));
  lines.push('');

  lines.push(`Overall Score:   ${padL(`${result.score}`, 4)} / [-100, +100]  (${sentimentLabel(result.score)})`);
  lines.push('');

  lines.push('Material Events');
  lines.push('-'.repeat(40));
  if (result.materialEvents.length === 0) {
    lines.push('  No material events');
  } else {
    for (const event of result.materialEvents) {
      lines.push(`  [${event.severity.toUpperCase()}] ${event.type}: ${event.headline.slice(0, 50)}`);
    }
  }
  lines.push('');

  lines.push(`Entry Veto:      ${result.entryVetoed ? 'VETOED - negative material event detected' : 'Clear'}`);
  lines.push('');

  lines.push('Recent Headlines');
  lines.push('-'.repeat(40));
  const recentHeadlines = result.headlines.slice(0, 5);
  if (recentHeadlines.length === 0) {
    lines.push('  No recent headlines');
  } else {
    for (const h of recentHeadlines) {
      lines.push(formatHeadlineRow(h));
    }
  }

  return lines.join('\n');
}

function decisionLabel(decision: string): string {
  return decision.toUpperCase().replace('-', ' ');
}

function formatCurrency(n: number): string {
  return `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR`;
}

export function formatScorecard(scorecard: Scorecard): string {
  const lines: string[] = [];
  const cs = scorecard.compositeScore;

  lines.push(`=== SCORECARD: ${scorecard.ticker} ===`);
  lines.push(`Sector: ${scorecard.sector}`);
  lines.push('');

  lines.push(`Composite Score: ${Math.round(cs.total)}/100 [${decisionLabel(cs.decision)}]`);
  lines.push(`  ${padR('Technical:', 16)}${padL(`${Math.round(cs.components.technical)}/100`, 8)} (weight ${cs.weights.technical.toFixed(2)})`);
  lines.push(`  ${padR('Fundamental:', 16)}${padL(`${Math.round(cs.components.fundamental)}/100`, 8)} (weight ${cs.weights.fundamental.toFixed(2)})`);
  lines.push(`  ${padR('Sentiment:', 16)}${padL(`${Math.round(cs.components.sentiment)}/100`, 8)} (weight ${cs.weights.sentiment.toFixed(2)})`);
  lines.push(`  ${padR('Regime:', 16)}${padL(`${Math.round(cs.components.regime)}/100`, 8)} (weight ${cs.weights.regime.toFixed(2)})`);
  lines.push('');

  lines.push('Trade Setup:');
  if (scorecard.entryPrice === 0) {
    lines.push('  No pattern detected — no actionable setup');
  } else {
    lines.push(`  ${padR('Entry:', 14)}${formatCurrency(scorecard.entryPrice)}`);
    lines.push(`  ${padR('Stop-Loss:', 14)}${formatCurrency(scorecard.stopLoss)}`);
    lines.push(`  ${padR('Target:', 14)}${formatCurrency(scorecard.targetPrice)}`);
    lines.push(`  ${padR('R:R Ratio:', 14)}${scorecard.riskRewardRatio.toFixed(1)}:1`);
    lines.push('');
    lines.push('Position Sizing:');
    lines.push(`  ${padR('Shares:', 14)}${scorecard.recommendedShares}`);
    lines.push(`  ${padR('Value:', 14)}${formatCurrency(scorecard.positionValue)}`);
    lines.push(`  ${padR('Risk:', 14)}${formatCurrency(scorecard.riskAmount)}`);
  }
  lines.push('');

  // Red flags
  if (scorecard.redFlags.length === 0) {
    lines.push('Red Flags: None');
  } else {
    lines.push('Red Flags:');
    for (const flag of scorecard.redFlags) {
      lines.push(`  [${flag.severity.toUpperCase()}] ${flag.description}`);
    }
  }

  // Earnings
  if (scorecard.nextEarningsDate !== null) {
    const diffMs = new Date(scorecard.nextEarningsDate).getTime() - Date.now();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    lines.push(`Earnings:  ${scorecard.nextEarningsDate} (in ${diffDays} days)`);
  } else {
    lines.push('Earnings:  No upcoming data');
  }

  if (!scorecard.entryVetoed) {
    lines.push('Entry Veto: No');
  } else if (scorecard.nextEarningsDate !== null) {
    const diffMs = new Date(scorecard.nextEarningsDate).getTime() - Date.now();
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
    if (diffDays >= 0 && diffDays <= 14) {
      lines.push(`Entry Veto: YES - earnings in ${diffDays} days`);
    } else {
      lines.push('Entry Veto: YES - material event detected');
    }
  } else {
    lines.push('Entry Veto: YES - material event detected');
  }

  // Insider Activity advisory section (optional)
  if (scorecard.insiderActivity != null && scorecard.insiderActivity.score > 0) {
    const ia = scorecard.insiderActivity;
    lines.push('');
    lines.push('Insider Activity (Advisory):');
    lines.push(`  Score:     ${ia.score}/100`);
    lines.push(`  Cluster:   ${ia.clusterDetected ? 'YES' : 'NO'}`);
    lines.push(`  Total:     $${ia.totalPurchaseValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    const recentTrades = ia.trades.slice(0, 5);
    if (recentTrades.length > 0) {
      lines.push('  Recent Insider Purchases:');
      for (const t of recentTrades) {
        lines.push(`    ${t.date}  ${t.name}  ${t.transactionType}  ${t.shares.toLocaleString('en-US')} shares  $${t.value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
      }
    }
  }

  return lines.join('\n');
}

export function formatRiskReport(results: readonly RiskCheckResult[]): string {
  const lines: string[] = [];

  lines.push('=== RISK CHECK ===');
  lines.push('');

  for (const r of results) {
    const status = r.passed ? 'PASS' : 'FAIL';
    const severityTag = !r.passed
      ? r.severity === 'circuit-breaker'
        ? '  [CIRCUIT BREAKER]'
        : r.severity === 'critical'
          ? '  [CRITICAL]'
          : '  [WARNING]'
      : '';
    lines.push(`${padR(status, 6)}${padR(r.rule, 24)}${r.description}${severityTag}`);
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  const circuitBreakers = results.filter(
    (r) => !r.passed && r.severity === 'circuit-breaker',
  ).length;

  lines.push('');
  const cbNote = circuitBreakers > 0 ? ` (${circuitBreakers} circuit breaker)` : '';
  lines.push(`Summary: ${passed} passed, ${failed} failed${cbNote}`);

  return lines.join('\n');
}

export function formatTradeConfirmation(
  trade: TradeRecord,
  slippage: number | undefined,
  updatedState: PortfolioState,
): string {
  const lines: string[] = [];

  lines.push('=== TRADE RECORDED ===');
  lines.push(`${trade.side} ${trade.shares} ${trade.ticker} @ ${formatCurrency(trade.price)}`);

  if (slippage !== undefined && trade.recommendedPrice !== undefined) {
    const sign = slippage >= 0 ? '+' : '';
    lines.push(`Slippage: ${sign}${formatCurrency(slippage)} vs recommended ${formatCurrency(trade.recommendedPrice)}`);
  }

  lines.push('');
  lines.push('Portfolio Updated:');
  lines.push(`  Cash: ${formatCurrency(updatedState.cash)}`);
  lines.push(`  Positions: ${updatedState.positions.length}`);

  return lines.join('\n');
}

export function formatReviewSummary(stats: {
  tradeCount: number;
  winRate: number;
  avgRMultiple: number;
  totalPnl: number;
}): string {
  const lines: string[] = [];
  lines.push('--- Review Stats ---');
  lines.push(`Trades: ${stats.tradeCount}`);
  lines.push(`Win Rate: ${formatPct(stats.winRate)}%`);
  lines.push(`Avg R-Multiple: ${stats.avgRMultiple.toFixed(2)}`);
  lines.push(`Total P&L: ${pnlPrefix(stats.totalPnl)}${formatPrice(stats.totalPnl)}`);
  return lines.join('\n');
}

export function formatLearningsSummary(rules: readonly { confidence: string }[]): string {
  const high = rules.filter((r) => r.confidence === 'high').length;
  const medium = rules.filter((r) => r.confidence === 'medium').length;
  const low = rules.filter((r) => r.confidence === 'low').length;

  const lines: string[] = [];
  lines.push('--- Learning Rules ---');
  lines.push(`Total rules extracted: ${rules.length}`);
  lines.push(`  High confidence: ${high}`);
  lines.push(`  Medium confidence: ${medium}`);
  lines.push(`  Low confidence: ${low}`);
  return lines.join('\n');
}

export function formatScreenResults(
  results: readonly ScreenResult[],
  topN: number,
): string {
  const lines: string[] = [];
  const shown = results.slice(0, topN);
  const total = results.length;

  lines.push(`Universe Screen: ${total} stocks analyzed, showing top ${shown.length}`);
  lines.push('');
  lines.push(
    `  ${padR('Ticker', 10)}${padR('Sector', 24)}${padL('Price', 10)}${padL('RSI', 8)}${padL('Trend', 8)}${padL('>200', 6)}${padL('Score', 8)}${padL('Signal', 10)}`,
  );
  lines.push(`  ${'-'.repeat(84)}`);

  for (const r of shown) {
    const trend = r.trendUp ? 'UP' : 'DOWN';
    const rsi = r.rsi14.toFixed(0);
    const above200 = r.aboveSma200 ? 'Y' : 'N';
    lines.push(
      `  ${padR(r.ticker, 10)}${padR(r.sector.slice(0, 22), 24)}${padL(formatPrice(r.price), 10)}${padL(rsi, 8)}${padL(trend, 8)}${padL(above200, 6)}${padL(String(r.momentumScore), 8)}${padL(r.signal, 10)}`,
    );
  }

  const strong = results.filter((r) => r.signal === 'STRONG').length;
  const moderate = results.filter((r) => r.signal === 'MODERATE').length;
  const oversold = results.filter((r) => r.signal === 'OVERSOLD').length;
  const weak = results.filter((r) => r.signal === 'WEAK').length;

  lines.push('');
  lines.push(`Signals: ${strong} STRONG, ${moderate} MODERATE, ${oversold} OVERSOLD, ${weak} WEAK`);
  lines.push('');
  lines.push('Recommended: Run `score-idea <ticker>` for top STRONG/MODERATE candidates.');

  return lines.join('\n');
}

export interface PerformanceReportData {
  readonly sharpe: MetricResult;
  readonly sortino: MetricResult;
  readonly calmar: MetricResult;
  readonly maxDD: MaxDrawdownResult;
  readonly expectancy: MetricResult;
  readonly benchmarks: readonly BenchmarkResult[];
  readonly warnings: readonly string[];
}

function formatMetricLine(label: string, result: MetricResult, suffix: string = ''): string {
  if (result.value === null) {
    return `  ${padR(label, 22)}Insufficient data: ${result.warning}`;
  }
  return `  ${padR(label, 22)}${result.value.toFixed(2)}${suffix}`;
}

export function formatPerformanceReport(data: PerformanceReportData): string {
  const lines: string[] = [];

  lines.push('=== PERFORMANCE REPORT ===');
  lines.push('');

  // Portfolio Metrics
  lines.push('Portfolio Metrics');
  lines.push('-'.repeat(60));
  lines.push(formatMetricLine('Sharpe Ratio:', data.sharpe));
  lines.push(formatMetricLine('Sortino Ratio:', data.sortino));
  lines.push(formatMetricLine('Calmar Ratio:', data.calmar));
  lines.push('');

  // Risk Metrics
  lines.push('Risk Metrics');
  lines.push('-'.repeat(60));
  if (data.maxDD.maxDrawdownPct === 0) {
    lines.push('  Max Drawdown:         0.00% (no drawdown)');
  } else {
    lines.push(`  Max Drawdown:         ${(data.maxDD.maxDrawdownPct * 100).toFixed(2)}%`);
    if (data.maxDD.peakDate && data.maxDD.troughDate) {
      lines.push(`  Peak:                 ${data.maxDD.peakNav.toFixed(2)} (${data.maxDD.peakDate})`);
      lines.push(`  Trough:               ${data.maxDD.troughNav.toFixed(2)} (${data.maxDD.troughDate})`);
    }
    lines.push(`  Recovered:            ${data.maxDD.recovered ? `Yes (${data.maxDD.recoveryDate})` : 'No'}`);
  }
  lines.push('');

  // Benchmark Comparison
  lines.push('Benchmark Comparison');
  lines.push('-'.repeat(60));
  if (data.benchmarks.length === 0) {
    lines.push('  No benchmark data available');
  } else {
    for (const bm of data.benchmarks) {
      lines.push(`  ${padR(bm.ticker, 14)}Portfolio: ${bm.portfolioReturnPct.toFixed(2)}%  Benchmark: ${bm.benchmarkReturnPct.toFixed(2)}%  Alpha: ${bm.alphaPct >= 0 ? '+' : ''}${bm.alphaPct.toFixed(2)}%  (${bm.periodDays}d)`);
    }
  }
  lines.push('');

  // Trade Statistics
  lines.push('Trade Statistics');
  lines.push('-'.repeat(60));
  lines.push(formatMetricLine('Expectancy:', data.expectancy, ' EUR'));
  lines.push('');

  // Data Gate Warnings
  if (data.warnings.length > 0) {
    lines.push('Data Gate Warnings');
    lines.push('-'.repeat(60));
    for (const w of data.warnings) {
      lines.push(`  - ${w}`);
    }
  }

  return lines.join('\n');
}

export function formatInsiderReport(
  activity: InsiderActivity,
  allTrades: readonly FMPInsiderTrade[],
): string {
  const lines: string[] = [];

  lines.push(`=== INSIDER TRADES: ${activity.ticker} ===`);
  lines.push('');
  lines.push(`Score:           ${activity.score}/100`);
  lines.push(`Cluster:         ${activity.clusterDetected ? 'YES' : 'NO'}`);
  lines.push(`Total Purchases: $${activity.totalPurchaseValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  if (activity.latestTradeDate) {
    lines.push(`Latest Trade:    ${activity.latestTradeDate}`);
  }
  lines.push('');

  if (allTrades.length === 0) {
    lines.push('  No insider trades found.');
  } else {
    lines.push(
      `  ${padR('Date', 12)}${padR('Name', 24)}${padR('Type', 14)}${padL('Shares', 10)}${padL('Value', 14)}`,
    );
    lines.push(`  ${'-'.repeat(74)}`);
    for (const t of allTrades) {
      const value = t.securitiesTransacted * t.price;
      lines.push(
        `  ${padR(t.transactionDate, 12)}${padR(t.reportingName.slice(0, 22), 24)}${padR(t.transactionType, 14)}${padL(t.securitiesTransacted.toLocaleString('en-US'), 10)}${padL('$' + value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), 14)}`,
      );
    }
  }

  return lines.join('\n');
}

export function formatInsiderScanResults(
  results: readonly InsiderActivity[],
  topN: number,
): string {
  const lines: string[] = [];
  const sorted = [...results].sort((a, b) => b.score - a.score);
  const shown = sorted.slice(0, topN);

  lines.push(`Insider Scan: ${results.length} tickers with activity, showing top ${shown.length}`);
  lines.push('');
  lines.push(
    `  ${padR('Ticker', 10)}${padL('Score', 8)}${padR('Cluster', 10)}${padL('Total Value', 14)}${padR('  Latest', 12)}`,
  );
  lines.push(`  ${'-'.repeat(54)}`);

  for (const r of shown) {
    lines.push(
      `  ${padR(r.ticker, 10)}${padL(String(r.score), 8)}${padR(r.clusterDetected ? '  YES' : '  NO', 10)}${padL('$' + r.totalPurchaseValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), 14)}  ${r.latestTradeDate ?? 'N/A'}`,
    );
  }

  return lines.join('\n');
}

export function formatError(message: string): string {
  return `ERROR: ${message}`;
}
