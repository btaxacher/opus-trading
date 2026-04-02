import type { FMPInsiderTrade } from '../data/fmp.js';

// ── Role Weights ────────────────────────────────────────────────────

const ROLE_WEIGHTS: ReadonlyMap<string, number> = new Map([
  ['ceo', 1.0],
  ['chief executive officer', 1.0],
  ['cfo', 0.85],
  ['chief financial officer', 0.85],
  ['coo', 0.80],
  ['chief operating officer', 0.80],
  ['president', 0.80],
  ['director', 0.60],
  ['board', 0.60],
  ['evp', 0.60],
  ['executive vice president', 0.60],
  ['svp', 0.55],
  ['senior vice president', 0.55],
  ['vp', 0.50],
  ['vice president', 0.50],
  ['general counsel', 0.40],
]);

const DEFAULT_ROLE_WEIGHT = 0.3;

export function inferRoleWeight(reportingName: string): number {
  const lower = reportingName.toLowerCase();
  let maxWeight = DEFAULT_ROLE_WEIGHT;

  for (const [role, weight] of ROLE_WEIGHTS) {
    if (lower.includes(role) && weight > maxWeight) {
      maxWeight = weight;
    }
  }

  return maxWeight;
}

// ── Types ───────────────────────────────────────────────────────────

export interface InsiderTradeSummary {
  readonly date: string;
  readonly name: string;
  readonly role: string;
  readonly transactionType: string;
  readonly shares: number;
  readonly value: number;
}

export interface InsiderActivity {
  readonly ticker: string;
  readonly trades: readonly InsiderTradeSummary[];
  readonly score: number;
  readonly clusterDetected: boolean;
  readonly totalPurchaseValue: number;
  readonly totalSaleValue: number;
  readonly sellPenalty: number;
  readonly heavySellingFlag: boolean;
  readonly latestTradeDate: string | null;
}

// ── Helpers ─────────────────────────────────────────────────────────

function summarizeTrade(trade: FMPInsiderTrade): InsiderTradeSummary {
  return {
    date: trade.transactionDate,
    name: trade.reportingName,
    role: inferRoleWeight(trade.reportingName) === DEFAULT_ROLE_WEIGHT
      ? 'Other'
      : trade.reportingName,
    transactionType: trade.transactionType,
    shares: trade.securitiesTransacted,
    value: trade.securitiesTransacted * trade.price,
  };
}

function detectCluster(
  sortedTrades: readonly FMPInsiderTrade[],
  windowMs: number,
): boolean {
  if (sortedTrades.length < 3) return false;

  for (let i = 0; i <= sortedTrades.length - 3; i++) {
    const startDate = new Date(sortedTrades[i].transactionDate).getTime();
    const endDate = new Date(sortedTrades[i + 2].transactionDate).getTime();
    if (Math.abs(endDate - startDate) <= windowMs) {
      return true;
    }
  }

  return false;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function emptyActivity(ticker: string): InsiderActivity {
  return {
    ticker,
    trades: [],
    score: 0,
    clusterDetected: false,
    totalPurchaseValue: 0,
    totalSaleValue: 0,
    sellPenalty: 0,
    heavySellingFlag: false,
    latestTradeDate: null,
  };
}

// ── Main Scoring Function ───────────────────────────────────────────

export function computeInsiderScore(
  trades: readonly FMPInsiderTrade[],
  ticker: string,
  lookbackDays: number = 90,
): InsiderActivity {
  const now = Date.now();
  const lookbackMs = lookbackDays * MS_PER_DAY;
  const HEAVY_SALE_THRESHOLD = 500_000;

  // Filter by lookback window
  const recentTrades = trades.filter((t) => {
    const tradeTime = new Date(t.transactionDate).getTime();
    return (now - tradeTime) <= lookbackMs;
  });

  const purchases = recentTrades.filter((t) => t.transactionType === 'P-Purchase');
  const sales = recentTrades.filter((t) => t.transactionType === 'S-Sale');

  // Compute sell penalty
  let sellWeightedScore = 0;
  let totalSaleValue = 0;
  let heavySellingFlag = false;

  for (const trade of sales) {
    const value = trade.securitiesTransacted * trade.price;
    totalSaleValue += value;

    const roleWeight = inferRoleWeight(trade.reportingName);
    const valueFactor = Math.min(value / 100_000, 10);
    const daysSinceTrade = (now - new Date(trade.transactionDate).getTime()) / MS_PER_DAY;
    const recencyFactor = Math.max(0, 1 - daysSinceTrade / lookbackDays);

    sellWeightedScore += roleWeight * valueFactor * recencyFactor;

    // Heavy selling flag: C-suite sale > $500K
    if (roleWeight >= 0.80 && value >= HEAVY_SALE_THRESHOLD) {
      heavySellingFlag = true;
    }
  }

  const sellPenalty = Math.min(50, Math.round(sellWeightedScore * 10));

  if (purchases.length === 0 && sales.length === 0) {
    return emptyActivity(ticker);
  }

  // Sort purchases by date ascending for cluster detection
  const sorted = [...purchases].sort(
    (a, b) => new Date(a.transactionDate).getTime() - new Date(b.transactionDate).getTime(),
  );

  // Compute buy weighted score
  let buyWeightedScore = 0;
  let totalPurchaseValue = 0;

  for (const trade of sorted) {
    const value = trade.securitiesTransacted * trade.price;
    totalPurchaseValue += value;

    const roleWeight = inferRoleWeight(trade.reportingName);
    const valueFactor = Math.min(value / 100_000, 10);
    const daysSinceTrade = (now - new Date(trade.transactionDate).getTime()) / MS_PER_DAY;
    const recencyFactor = Math.max(0, 1 - daysSinceTrade / lookbackDays);

    buyWeightedScore += roleWeight * valueFactor * recencyFactor;
  }

  const rawBuyScore = Math.min(100, Math.round(buyWeightedScore * 10));
  const score = Math.max(0, rawBuyScore - sellPenalty);

  // Cluster detection: 3+ purchases within 30 days
  const clusterDetected = sorted.length >= 3
    ? detectCluster(sorted, 30 * MS_PER_DAY)
    : false;

  // Latest trade date (from all trades)
  const allSorted = [...recentTrades].sort(
    (a, b) => new Date(a.transactionDate).getTime() - new Date(b.transactionDate).getTime(),
  );
  const latestTradeDate = allSorted.length > 0
    ? allSorted[allSorted.length - 1].transactionDate
    : null;

  // Summarize all trades (buys + sells)
  const tradeSummaries = allSorted.map(summarizeTrade);

  return {
    ticker,
    trades: tradeSummaries,
    score,
    clusterDetected,
    totalPurchaseValue,
    totalSaleValue,
    sellPenalty,
    heavySellingFlag,
    latestTradeDate,
  };
}
