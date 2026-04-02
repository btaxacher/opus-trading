import { Command } from 'commander';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import { loadConfig } from './config/loader.js';
import { readPortfolio, writePortfolio, initPortfolio } from './portfolio/state.js';
import { calculateNAV } from './portfolio/nav.js';
import { appendNAVSnapshot, readNAVHistory } from './portfolio/nav-history.js';
import { fetchDailyOHLCV, fetchQuote } from './data/yahoo.js';
import { fetchEURUSD, convertUSDtoEUR } from './data/fx.js';
import {
  formatNAV,
  formatOHLCV,
  formatUniverse,
  formatRegimeResult,
  formatScorecard,
  formatRiskReport,
  formatTradeConfirmation,
  formatScreenResults,
  formatError,
} from './utils/format.js';
import { loadUniverse, filterUniverse } from './analysis/universe.js';
import { screenUniverse } from './analysis/screener.js';
import { analyzeTechnical } from './analysis/technical.js';
import { analyzeRegime, readRegimeState } from './analysis/regime.js';
import { analyzeFundamental } from './analysis/fundamental.js';
import { analyzeSentiment } from './analysis/sentiment.js';
import { buildScorecard } from './decision/scorecard.js';
import { checkAllRiskLimits } from './portfolio/risk.js';
import { applyTrade, computeSlippage, TradeRecordSchema } from './portfolio/execution.js';
import type { TradeRecord } from './portfolio/execution.js';
import {
  readPendingOrders,
  writePendingOrders,
  cleanExpiredOrders,
  markOrderExecuted,
} from './portfolio/pending-orders.js';
import type { PriceMap } from './portfolio/nav.js';
import { createOpenEntry, closeEntry, writeJournalEntry, findOpenEntry, listJournalEntries } from './journal/journal.js';
import { generateWeeklyReview, generateMonthlyReview, writeReview, computeReviewStats } from './journal/review.js';
import { extractPatterns, writeLearnings } from './journal/learning.js';
import { generateHandoff } from './journal/handoff.js';
import { writeScorecardCache, readScorecardCache } from './journal/scorecard-cache.js';
import { formatReviewSummary, formatLearningsSummary, formatPerformanceReport } from './utils/format.js';
import type { PerformanceReportData } from './utils/format.js';
import {
  computeDailyReturns,
  sharpeRatio,
  sortinoRatio,
  maxDrawdown,
  calmarRatio,
  tradeExpectancy,
  computeBenchmarkComparison,
} from './analysis/performance.js';
import { navHistoryToCSV, navHistoryToJSON } from './utils/csv.js';
import { checkStaleness, computeRefreshDiff, applyRefresh, formatUniverseDiff } from './universe/refresh.js';
import { archiveSnapshot } from './universe/snapshot.js';
import { discoverStocks, formatDiscoveryResults } from './universe/discover.js';
import { fetchInsiderTrades } from './data/fmp.js';
import { computeInsiderScore } from './analysis/insider.js';
import type { InsiderActivity } from './analysis/insider.js';
import { formatInsiderReport, formatInsiderScanResults } from './utils/format.js';
import { cacheAllHistory, cacheTickerHistory, loadCachedHistory } from './data/history-cache.js';
import { runBacktest, computeHistoricalRegimeScores, replayTechnical } from './backtest/engine.js';
import { computeScoreBands, formatBacktestReport, formatPortfolioSimReport, formatWFAReport, filterSignalsByPattern, formatCalibrationReport } from './backtest/report.js';
import type { PatternCalibrationResult } from './backtest/report.js';
import { simulatePortfolio } from './backtest/portfolio-simulator.js';
import { runWalkForward } from './backtest/walk-forward.js';
import type { PortfolioSimConfig, DailySignal, PatternName, WFAConfig } from './backtest/types.js';
import { BIAS_WARNING } from './backtest/types.js';
import { isFeatureEnabled } from './utils/feature-flags.js';
import { readTrailingStops, writeTrailingStops, updateTrailingStop, initializeTrailingStop } from './portfolio/trailing-stops.js';
import { computeVixAdjustedSize, analyzeConsecutiveLosses } from './portfolio/risk-v2.js';
import type { TradeRecord as RiskV2TradeRecord } from './portfolio/risk-v2.js';
import { computeATR } from './analysis/indicators.js';
import { generateCandidates } from './optimizer/grid.js';
import { runSweep } from './optimizer/sweep.js';
import { formatOptimizerReport } from './optimizer/report.js';
import type { OptimizerConfig } from './optimizer/types.js';
import { riskResultsToAlerts, regimeChangeToAlert } from './alerts/triggers.js';
import { dispatchAlerts } from './alerts/dispatcher.js';
import type { AlertEvent } from './alerts/types.js';
import { createLogger } from './utils/logger.js';

const logger = createLogger('cli');

const program = new Command();

program
  .name('opus')
  .description('AI-driven stock trading and portfolio management system')
  .version('0.1.0');

program
  .command('init')
  .description('Initialize portfolio with starting capital (EUR)')
  .argument('<capital>', 'Starting capital in EUR (e.g. 10000)')
  .action(async (capital: string) => {
    try {
      const amount = Number(capital);
      if (Number.isNaN(amount) || amount <= 0) {
        console.error(formatError('Starting capital must be a positive number'));
        process.exitCode = 1;
        return;
      }
      const config = await loadConfig();
      const state = await initPortfolio(config.paths.portfolio, amount);
      console.log(`Portfolio initialized with ${state.cash.toLocaleString('de-DE')} EUR`);
      console.log('Run "npx tsx src/cli.ts portfolio-status" to verify.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

program
  .command('portfolio-status')
  .description('Display current portfolio holdings, cash, and NAV')
  .action(async () => {
    try {
      const config = await loadConfig();
      const portfolio = await readPortfolio(config.paths.portfolio);

      const prices: PriceMap = {};
      let latestTime = new Date();

      for (const pos of portfolio.positions) {
        const quote = await fetchQuote(pos.ticker, config);
        prices[pos.ticker] = quote.regularMarketPrice;
        latestTime = quote.regularMarketTime;
      }

      // Fetch FX rate for USD→EUR conversion
      const fxRate = await fetchEURUSD(config);
      const navResult = calculateNAV(portfolio, prices, latestTime, fxRate.rate);

      const today = new Date().toISOString().slice(0, 10);
      await appendNAVSnapshot(config.paths.navHistory, {
        date: today,
        nav: navResult.nav,
        cash: navResult.cash,
        invested: navResult.invested,
      });

      console.log(formatNAV(navResult));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

program
  .command('fetch-prices')
  .description('Fetch OHLCV price data for given tickers')
  .argument('<tickers...>', 'One or more ticker symbols')
  .action(async (tickers: string[]) => {
    try {
      const config = await loadConfig();

      for (const ticker of tickers) {
        const data = await fetchDailyOHLCV(ticker, config);
        console.log(formatOHLCV(ticker, data));
        if (tickers.indexOf(ticker) < tickers.length - 1) {
          console.log('');
        }
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

program
  .command('analyze-regime')
  .description('Classify current market regime')
  .action(async () => {
    try {
      const config = await loadConfig();

      // Read previous regime state BEFORE analysis for change detection
      const regimeStatePath = resolve('state/regime.json');
      let previousRegime: import('./analysis/regime.js').RegimeState | null = null;
      try {
        previousRegime = await readRegimeState(regimeStatePath);
      } catch {
        // No previous regime state -- first run
      }

      const result = await analyzeRegime(config);
      console.log(formatRegimeResult(result));

      // Fire alerts on regime change (fire-and-forget)
      if (isFeatureEnabled(config, 'v2_alerting')) {
        const alert = regimeChangeToAlert(result, previousRegime);
        if (alert) {
          dispatchAlerts([alert], config).catch((err: unknown) => {
            logger.error({ err }, 'Alert dispatch failed');
          });
        }
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

program
  .command('universe')
  .description('Display filtered investment universe')
  .action(async () => {
    try {
      const data = await loadUniverse();
      const universe = filterUniverse(data);
      console.log(formatUniverse(universe));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── screen-universe: technical pre-filter ────────────────────────────

program
  .command('screen-universe')
  .description('Screen universe by technical momentum (pre-filter for scoring)')
  .option('-n, --top <number>', 'Show top N results', '20')
  .option('--discover', 'Also run FMP screener to find new candidates')
  .action(async (opts: { top: string; discover?: boolean }) => {
    try {
      const config = await loadConfig();
      const data = await loadUniverse();
      const universe = filterUniverse(data);

      // Staleness check
      if (data.lastUpdated) {
        const lastUpdate = new Date(data.lastUpdated);
        const daysSince = Math.floor((Date.now() - lastUpdate.getTime()) / (1000 * 60 * 60 * 24));
        if (daysSince > 14) {
          console.log(`⚠ Universe data is ${daysSince} days old. Run \`refresh-universe --apply\` to update.\n`);
        } else if (daysSince > 7) {
          console.log(`ℹ Universe last refreshed ${daysSince} days ago.\n`);
        }
      }

      const allStocks = [
        ...universe.stocks.map((s) => ({ ticker: s.ticker, sector: s.sector })),
        ...universe.wildcards.map((s) => ({ ticker: s.ticker, sector: s.sector })),
      ];

      console.log(`Screening ${allStocks.length} stocks...`);
      const results = await screenUniverse(allStocks, config);
      console.log(formatScreenResults(results, parseInt(opts.top, 10)));

      // Optional discovery of new candidates
      if (opts.discover) {
        console.log('\nRunning FMP stock discovery...');
        const discoveryResult = await discoverStocks(config);
        console.log(formatDiscoveryResults(discoveryResult));
        if (discoveryResult.candidates.length > 0) {
          console.log('\nTo add a candidate: `add-to-universe <ticker>`');
        }
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── score-idea: composite scorecard ─────────────────────────────────

program
  .command('score-idea')
  .description('Score a trade idea with composite scorecard')
  .argument('<ticker>', 'Ticker symbol to score')
  .action(async (ticker: string) => {
    try {
      const config = await loadConfig();

      // Read regime state early to get VIX for stop widening
      const regimeStatePath = resolve('state/regime.json');
      const regimeState = await readRegimeState(regimeStatePath);
      const vixLevel = regimeState.signals.vixLevel ?? 20;

      // Technical analysis with VIX-adaptive stops
      const data = await fetchDailyOHLCV(ticker, config);
      const technicalResult = analyzeTechnical(ticker, data.quotes, undefined, vixLevel);

      // Fundamental analysis (requires FMP_API_KEY)
      let fundamentalResult = null;
      try {
        fundamentalResult = await analyzeFundamental(ticker, config);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        console.log(`Fundamental analysis: skipped (${msg})`);
      }

      // Sentiment analysis (requires FINNHUB_API_KEY)
      let sentimentResult = null;
      try {
        sentimentResult = await analyzeSentiment(ticker, config);
      } catch {
        console.log('Sentiment analysis: skipped (FINNHUB_API_KEY not configured)');
      }

      // Look up sector from universe
      let sector = 'Unknown';
      try {
        const universeData = await loadUniverse();
        const allStocks = [...universeData.stocks, ...universeData.wildcards];
        const match = allStocks.find(
          (s) => s.ticker.toUpperCase() === ticker.toUpperCase(),
        );
        if (match) {
          sector = match.sector;
        }
      } catch {
        // Universe not available, sector stays Unknown
      }

      // Compute current NAV with FX conversion
      const portfolio = await readPortfolio(config.paths.portfolio);
      const prices: PriceMap = {};
      for (const pos of portfolio.positions) {
        const quote = await fetchQuote(pos.ticker, config);
        prices[pos.ticker] = quote.regularMarketPrice;
      }
      const fxRate = await fetchEURUSD(config);
      const navResult = calculateNAV(portfolio, prices, new Date(), fxRate.rate);

      // Insider activity (advisory, graceful on failure)
      let insiderActivity: InsiderActivity | null = null;
      try {
        const insiderTrades = await fetchInsiderTrades(ticker, config);
        insiderActivity = computeInsiderScore(insiderTrades, ticker);
      } catch {
        // Insider data is advisory, never block scorecard
      }

      // Read previous decision for hysteresis (no TTL -- decision direction always relevant)
      let previousDecision: import('./decision/types.js').ScoringDecision | null = null;
      try {
        const { readPreviousDecision } = await import('./journal/scorecard-cache.js');
        previousDecision = await readPreviousDecision(resolve('state'), ticker);
      } catch {
        // Previous decision is advisory, never block scorecard
      }

      // Cash budget: available cash minus reserve (so reserve stays intact after trade)
      const reserveAmount = navResult.nav * (config.riskLimits.minCashReservePct / 100);
      const maxSpend = Math.max(0, portfolio.cash - reserveAmount);

      // Build composite scorecard (prices converted to EUR via fxRate)
      const scorecard = buildScorecard(
        ticker,
        sector,
        technicalResult,
        fundamentalResult,
        sentimentResult,
        regimeState,
        navResult.nav,
        config,
        insiderActivity,
        fxRate.rate,
        previousDecision,
        maxSpend,
      );

      // VIX-adjusted sizing (v2 risk engine)
      let vixAdjustedShares: number | null = null;
      if (isFeatureEnabled(config, 'v2_risk_engine')) {
        const vixLevel = regimeState.signals.vixLevel ?? 20;
        vixAdjustedShares = computeVixAdjustedSize(
          navResult.nav,
          config.riskLimits.maxRiskPerTradePct,
          scorecard.entryPrice,
          scorecard.stopLoss,
          config.riskLimits.maxPositionPct,
          vixLevel,
          maxSpend,
        );
      }

      console.log(formatScorecard(scorecard));

      // Display VIX-adjusted sizing when v2 enabled
      if (vixAdjustedShares !== null) {
        const finalShares = Math.min(scorecard.recommendedShares, vixAdjustedShares);
        const vixLevel = regimeState.signals.vixLevel ?? 20;
        console.log('');
        console.log('--- VIX-Adjusted Sizing (v2) ---');
        console.log(`  VIX Level: ${vixLevel.toFixed(1)}`);
        console.log(`  Base Shares: ${scorecard.recommendedShares}`);
        console.log(`  VIX-Adjusted Shares: ${vixAdjustedShares}`);
        console.log(`  Final Shares (min): ${finalShares}`);
        if (finalShares < scorecard.recommendedShares) {
          console.log(`  Note: Position reduced by VIX adjustment`);
        }
      }

      // Cache scorecard for record-trade to consume (1h TTL)
      try {
        const stateDir = resolve('state');
        await writeScorecardCache(stateDir, scorecard);
      } catch {
        // Cache write is best-effort
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── risk-check: all risk limits and circuit breakers ────────────────

program
  .command('risk-check')
  .description('Check all risk limits and circuit breakers')
  .action(async () => {
    try {
      const config = await loadConfig();
      const portfolio = await readPortfolio(config.paths.portfolio);

      // Fetch prices for all held tickers
      const usdPrices: PriceMap = {};
      let latestTime = new Date();
      for (const pos of portfolio.positions) {
        const quote = await fetchQuote(pos.ticker, config);
        usdPrices[pos.ticker] = quote.regularMarketPrice;
        latestTime = quote.regularMarketTime;
      }

      // Calculate NAV with FX conversion
      const fxRate = await fetchEURUSD(config);
      const navResult = calculateNAV(portfolio, usdPrices, latestTime, fxRate.rate);

      // Build EUR PriceMap for risk checks
      const eurPrices: PriceMap = {};
      for (const [ticker, usdPrice] of Object.entries(usdPrices)) {
        eurPrices[ticker] = convertUSDtoEUR(usdPrice, fxRate.rate);
      }

      // Read NAV history and regime state
      const navHistory = await readNAVHistory(config.paths.navHistory);
      const regimeStatePath = resolve('state/regime.json');
      const regimeState = await readRegimeState(regimeStatePath);

      // Fetch close prices for correlation check (and OHLCV for trailing stops)
      const closePrices: Record<string, number[]> = {};
      const ohlcvData: Record<string, { highs: number[]; lows: number[]; closes: number[] }> = {};
      for (const pos of portfolio.positions) {
        try {
          const ohlcv = await fetchDailyOHLCV(pos.ticker, config);
          closePrices[pos.ticker] = ohlcv.quotes.map((q) => q.close);
          ohlcvData[pos.ticker] = {
            highs: ohlcv.quotes.map((q) => q.high),
            lows: ohlcv.quotes.map((q) => q.low),
            closes: ohlcv.quotes.map((q) => q.close),
          };
        } catch {
          // Skip ticker if data unavailable
        }
      }

      // Build v2 options when feature flag enabled
      let v2Options: {
        readonly trailingStops?: readonly { ticker: string; stopLevel: number }[];
        readonly consecutiveLossResult?: import('./portfolio/types.js').ConsecutiveLossResult;
      } | undefined;

      if (isFeatureEnabled(config, 'v2_risk_engine')) {
        // Trailing stops: read, update, write back
        try {
          const trailingStopState = await readTrailingStops('state');
          const today = new Date().toISOString().slice(0, 10);
          const updatedStops = [];

          for (const pos of portfolio.positions) {
            const data = ohlcvData[pos.ticker];
            if (!data || data.closes.length < 15) continue;

            const atrArr = computeATR(data.highs, data.lows, data.closes, 14);
            if (atrArr.length === 0) continue;
            const currentATR = atrArr[atrArr.length - 1];
            const currentClose = data.closes[data.closes.length - 1];

            const existing = trailingStopState.stops.find((s) => s.ticker === pos.ticker);
            if (existing) {
              updatedStops.push(updateTrailingStop(existing, currentClose, currentATR, today));
            } else {
              updatedStops.push(
                initializeTrailingStop(pos.ticker, data.closes, currentATR, pos.entryDate, today),
              );
            }
          }

          await writeTrailingStops('state', { stops: updatedStops, lastUpdated: today });

          v2Options = {
            trailingStops: updatedStops.map((s) => ({ ticker: s.ticker, stopLevel: s.stopLevel })),
          };
        } catch {
          // Trailing stop update is best-effort
          v2Options = {};
        }

        // Consecutive loss detection
        try {
          const historyPath = resolve(config.paths.tradeHistory);
          const raw = await readFile(historyPath, 'utf-8');
          const trades = JSON.parse(raw) as RiskV2TradeRecord[];
          const lossResult = analyzeConsecutiveLosses(
            trades,
            config.riskLimits.maxRiskPerTradePct,
            new Date(),
          );
          v2Options = { ...v2Options, consecutiveLossResult: lossResult };
        } catch {
          // Trade history may not exist yet, skip consecutive loss check
        }
      }

      // Run all risk checks with EUR prices
      const results = checkAllRiskLimits(
        portfolio,
        eurPrices,
        navResult.nav,
        navHistory,
        regimeState,
        config,
        closePrices,
        v2Options,
      );

      // Clean expired pending orders
      try {
        const pendingOrders = await readPendingOrders(config.paths.pendingOrders);
        const cleaned = cleanExpiredOrders(pendingOrders);
        await writePendingOrders(config.paths.pendingOrders, cleaned);
      } catch {
        // Pending orders cleanup is best-effort
      }

      console.log(formatRiskReport(results));

      // Fire alerts for failed risk rules (fire-and-forget)
      if (isFeatureEnabled(config, 'v2_alerting')) {
        const alertEvents = riskResultsToAlerts(results);
        if (alertEvents.length > 0) {
          dispatchAlerts(alertEvents, config).catch((err: unknown) => {
            logger.error({ err }, 'Alert dispatch failed');
          });
        }
      }

      // Set exit code if circuit breaker triggered
      const hasCircuitBreaker = results.some(
        (r) => !r.passed && r.severity === 'circuit-breaker',
      );
      if (hasCircuitBreaker) {
        process.exitCode = 1;
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── record-trade: trade execution recording ─────────────────────────

program
  .command('record-trade')
  .description('Record a trade execution')
  .argument('<side>', 'BUY or SELL')
  .argument('<ticker>', 'Ticker symbol')
  .argument('<shares>', 'Number of shares')
  .argument('<price>', 'Execution price')
  .option('--sector <sector>', 'Sector override')
  .option('--recommended-price <price>', 'Recommended price for slippage calc')
  .action(
    async (
      sideArg: string,
      ticker: string,
      sharesArg: string,
      priceArg: string,
      options: { sector?: string; recommendedPrice?: string },
    ) => {
      try {
        const config = await loadConfig();

        // Parse and validate arguments
        const side = sideArg.toUpperCase();
        if (side !== 'BUY' && side !== 'SELL') {
          throw new Error(`Invalid side: ${sideArg}. Must be BUY or SELL.`);
        }

        const shares = parseInt(sharesArg, 10);
        if (isNaN(shares) || shares <= 0) {
          throw new Error(`Invalid shares: ${sharesArg}. Must be a positive integer.`);
        }

        const price = parseFloat(priceArg);
        if (isNaN(price) || price <= 0) {
          throw new Error(`Invalid price: ${priceArg}. Must be a positive number.`);
        }

        // Look up sector from universe data
        let sector = options.sector ?? null;
        if (sector === null) {
          try {
            const universeData = await loadUniverse();
            const allStocks = [...universeData.stocks, ...universeData.wildcards];
            const match = allStocks.find(
              (s) => s.ticker.toUpperCase() === ticker.toUpperCase(),
            );
            if (match) {
              sector = match.sector;
            }
          } catch {
            // Universe not available
          }
        }

        if (sector === null) {
          throw new Error(
            `Sector not found for ${ticker}. Use --sector flag to specify.`,
          );
        }

        // Parse recommended price if provided
        const recommendedPrice = options.recommendedPrice !== undefined
          ? parseFloat(options.recommendedPrice)
          : undefined;

        // Build trade record
        const trade: TradeRecord = TradeRecordSchema.parse({
          id: crypto.randomUUID(),
          ticker: ticker.toUpperCase(),
          side: side as 'BUY' | 'SELL',
          shares,
          price,
          sector,
          timestamp: new Date().toISOString(),
          recommendedPrice,
          slippage: computeSlippage(side as 'BUY' | 'SELL', price, recommendedPrice),
        });

        // Apply trade to portfolio
        const portfolio = await readPortfolio(config.paths.portfolio);
        const updatedState = applyTrade(portfolio, trade);
        await writePortfolio(config.paths.portfolio, updatedState);

        // Append trade to history file
        const historyPath = resolve(config.paths.tradeHistory);
        let tradeHistory: TradeRecord[] = [];
        try {
          const raw = await readFile(historyPath, 'utf-8');
          tradeHistory = JSON.parse(raw) as TradeRecord[];
        } catch {
          // File doesn't exist yet, start with empty array
        }
        tradeHistory = [...tradeHistory, trade];
        await writeFileAtomic(historyPath, JSON.stringify(tradeHistory, null, 2));

        // Mark matching pending order as executed (if any)
        try {
          const pendingOrders = await readPendingOrders(config.paths.pendingOrders);
          const matchingOrder = pendingOrders.find(
            (o) =>
              o.status === 'pending' &&
              o.ticker.toUpperCase() === ticker.toUpperCase() &&
              o.side === side,
          );
          if (matchingOrder) {
            const updated = markOrderExecuted(pendingOrders, matchingOrder.id);
            await writePendingOrders(config.paths.pendingOrders, updated);
          }
        } catch {
          // Pending order matching is best-effort
        }

        // Journal entry: create on BUY (with cached scorecard), close on SELL (best-effort)
        try {
          if (trade.side === 'BUY') {
            const stateDir = resolve('state');
            const cachedScorecard = await readScorecardCache(stateDir, trade.ticker);
            const entry = createOpenEntry(trade, cachedScorecard);
            await writeJournalEntry(config.paths.journal, entry);
          } else {
            const openEntry = await findOpenEntry(config.paths.journal, trade.ticker);
            if (openEntry) {
              const closedEntry = closeEntry(openEntry, trade);
              await writeJournalEntry(config.paths.journal, closedEntry);
            }
          }
        } catch {
          // Journal write is best-effort, don't fail the trade
        }

        // v2: Remove trailing stop for ticker when position fully closed
        if (
          trade.side === 'SELL' &&
          isFeatureEnabled(config, 'v2_risk_engine') &&
          !updatedState.positions.some((p) => p.ticker === trade.ticker.toUpperCase())
        ) {
          try {
            const tsState = await readTrailingStops('state');
            const filteredStops = tsState.stops.filter(
              (s) => s.ticker !== trade.ticker.toUpperCase(),
            );
            if (filteredStops.length !== tsState.stops.length) {
              await writeTrailingStops('state', {
                stops: filteredStops,
                lastUpdated: new Date().toISOString().slice(0, 10),
              });
            }
          } catch {
            // Trailing stop cleanup is best-effort
          }
        }

        // Output confirmation
        const slippage = computeSlippage(
          side as 'BUY' | 'SELL',
          price,
          recommendedPrice,
        );
        console.log(formatTradeConfirmation(trade, slippage, updatedState));
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        console.error(formatError(msg));
        process.exitCode = 1;
      }
    },
  );

// ── run-review: weekly/monthly performance review ───────────────────

program
  .command('run-review')
  .description('Run post-trade review')
  .option('--type <type>', 'Review type: weekly or monthly', 'weekly')
  .option('--year <year>', 'Year for the review')
  .option('--month <month>', 'Month for monthly review (1-12)')
  .option('--week <week>', 'Week number for weekly review')
  .action(async (options: { type: string; year?: string; month?: string; week?: string }) => {
    try {
      const config = await loadConfig();
      const entries = await listJournalEntries(config.paths.journal);

      const now = new Date();
      const year = options.year ? parseInt(options.year, 10) : now.getFullYear();
      const month = options.month ? parseInt(options.month, 10) : now.getMonth() + 1;

      let reviewContent: string;
      let reviewFilename: string;

      if (options.type === 'monthly') {
        reviewContent = generateMonthlyReview(entries, year, month);
        const monthStr = String(month).padStart(2, '0');
        reviewFilename = `monthly-${year}-${monthStr}.md`;
      } else {
        // Weekly review: compute start/end of current week (or specified)
        const weekStart = new Date(now);
        weekStart.setDate(now.getDate() - now.getDay() + 1); // Monday
        weekStart.setHours(0, 0, 0, 0);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 6);
        weekEnd.setHours(23, 59, 59, 999);

        reviewContent = generateWeeklyReview(
          entries,
          weekStart.toISOString(),
          weekEnd.toISOString(),
        );
        const weekNum = options.week ?? String(Math.ceil(
          (weekStart.getTime() - new Date(year, 0, 1).getTime()) / (7 * 86400000) + 1,
        ));
        reviewFilename = `weekly-${year}-W${String(weekNum).padStart(2, '0')}.md`;
      }

      await writeReview(config.paths.journal, reviewFilename, reviewContent);
      console.log(reviewContent);

      // Extract patterns if enough closed trades exist
      const closedEntries = entries.filter((e) => e.status === 'closed');
      if (closedEntries.length >= 20) {
        const rules = extractPatterns(entries);
        if (rules.length > 0) {
          const learningsPath = resolve('state/learnings.json');
          await writeLearnings(learningsPath, rules);
          console.log('');
          console.log(formatLearningsSummary(rules));
        }
      }

      // Print summary stats
      const stats = computeReviewStats(closedEntries);
      if (stats.tradeCount > 0) {
        console.log('');
        console.log(formatReviewSummary(stats));
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── update-handoff: generate session handoff ────────────────────────

program
  .command('update-handoff')
  .description('Generate comprehensive HANDOFF.md from current system state')
  .action(async () => {
    try {
      const config = await loadConfig();
      const portfolio = await readPortfolio(config.paths.portfolio);

      // Fetch prices for positions with FX conversion
      const usdPrices: PriceMap = {};
      for (const pos of portfolio.positions) {
        const quote = await fetchQuote(pos.ticker, config);
        usdPrices[pos.ticker] = quote.regularMarketPrice;
      }

      // Calculate NAV with FX conversion
      const fxRate = await fetchEURUSD(config);
      const navResult = calculateNAV(portfolio, usdPrices, new Date(), fxRate.rate);
      const nav = navResult.nav;
      const invested = navResult.invested;

      // Read regime state
      const regimeStatePath = resolve('state/regime.json');
      let regime = 'UNKNOWN';
      let exposureCap = 60;
      try {
        const regimeState = await readRegimeState(regimeStatePath);
        regime = regimeState.currentRegime;
        exposureCap = regimeState.exposureCap;
      } catch {
        // Regime data not available
      }

      // Read recent trades (last 5)
      const historyPath = resolve(config.paths.tradeHistory);
      let recentTrades: Array<{ ticker: string; side: string; shares: number; price: number; timestamp: string }> = [];
      try {
        const raw = await readFile(historyPath, 'utf-8');
        const allTrades = JSON.parse(raw) as TradeRecord[];
        recentTrades = allTrades.slice(-5).reverse().map((t) => ({
          ticker: t.ticker,
          side: t.side,
          shares: t.shares,
          price: t.price,
          timestamp: t.timestamp,
        }));
      } catch {
        // No trade history
      }

      // List open journal entries
      const journalEntries = await listJournalEntries(config.paths.journal);
      const openJournalEntries = journalEntries
        .filter((e) => e.status === 'open')
        .map((e) => ({
          ticker: e.ticker,
          openDate: e.openDate,
          entryPrice: e.entryPrice,
          compositeScore: e.compositeScore,
        }));

      // Read pending orders
      let pendingOrders: Array<{ ticker: string; targetPrice: number; expiresAt: string }> = [];
      try {
        const orders = await readPendingOrders(config.paths.pendingOrders);
        pendingOrders = orders
          .filter((o) => o.status === 'pending')
          .map((o) => ({
            ticker: o.ticker,
            targetPrice: o.targetPrice,
            expiresAt: o.expiresAt,
          }));
      } catch {
        // No pending orders
      }

      // Build positions data from NAV result (already in EUR)
      const positionsData = navResult.positions.map((p) => ({
        ticker: p.ticker,
        shares: p.shares,
        avgCost: portfolio.positions.find((pos) => pos.ticker === p.ticker)?.avgCost ?? 0,
        currentPrice: p.marketValue / p.shares,
        pnl: p.pnl,
        pnlPct: p.pnlPct,
      }));

      const handoffMd = generateHandoff({
        nav,
        cash: portfolio.cash,
        invested,
        positions: positionsData,
        regime,
        regimeExposureCap: exposureCap,
        recentTrades,
        openJournalEntries,
        pendingOrders,
        lastUpdated: new Date().toISOString(),
      });

      const handoffPath = resolve('state/HANDOFF.md');
      await writeFileAtomic(handoffPath, handoffMd);
      console.log('HANDOFF.md updated successfully.');
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── performance-report: comprehensive metrics report ─────────────

program
  .command('performance-report')
  .description('Display comprehensive performance metrics with benchmarks')
  .action(async () => {
    try {
      const config = await loadConfig();

      // Read NAV history
      const navHistory = await readNAVHistory(config.paths.navHistory);
      const warnings: string[] = [];

      // Compute daily returns
      const dailyReturns = computeDailyReturns(navHistory);

      // Compute metrics
      const sharpeResult = sharpeRatio(dailyReturns, config.riskFreeRate);
      const sortinoResult = sortinoRatio(dailyReturns, config.riskFreeRate);
      const calmarResult = calmarRatio(navHistory, config.riskFreeRate);
      const ddResult = maxDrawdown(navHistory);

      // Collect data gate warnings
      if (sharpeResult.warning) warnings.push(`Sharpe: ${sharpeResult.warning}`);
      if (sortinoResult.warning) warnings.push(`Sortino: ${sortinoResult.warning}`);
      if (calmarResult.warning) warnings.push(`Calmar: ${calmarResult.warning}`);

      // Trade expectancy
      let expectancyResult = tradeExpectancy([]);
      try {
        const historyPath = resolve(config.paths.tradeHistory);
        const raw = await readFile(historyPath, 'utf-8');
        const trades = JSON.parse(raw) as Array<{ pnl?: number; side: string }>;
        const closedTrades = trades
          .filter((t) => t.pnl !== undefined && t.pnl !== null)
          .map((t) => ({ pnl: t.pnl as number }));
        expectancyResult = tradeExpectancy(closedTrades);
      } catch {
        // No trade history file
      }
      if (expectancyResult.warning) warnings.push(`Expectancy: ${expectancyResult.warning}`);

      // Benchmark comparisons
      const benchmarks: import('./analysis/performance.js').BenchmarkResult[] = [];

      try {
        // S&P 500 (USD -> needs FX conversion)
        const spData = await fetchDailyOHLCV('^GSPC', config);
        const spQuotes = spData.quotes.map((q) => ({ date: q.date, close: q.close }));

        // Fetch EURUSD=X chart data for FX conversion
        let fxQuotes: { date: Date; close: number }[] | undefined;
        try {
          const fxData = await fetchDailyOHLCV('EURUSD=X', config);
          fxQuotes = fxData.quotes.map((q) => ({ date: q.date, close: q.close }));
        } catch {
          // FX data unavailable, skip conversion
        }

        const spResult = computeBenchmarkComparison(
          navHistory,
          spQuotes,
          '^GSPC',
          'USD',
          fxQuotes,
        );
        if (spResult) benchmarks.push(spResult);
      } catch {
        warnings.push('S&P 500 benchmark: data unavailable');
      }

      try {
        // MSCI World via IWDA.AS (EUR, no FX needed)
        const iwdaData = await fetchDailyOHLCV('IWDA.AS', config);
        const iwdaQuotes = iwdaData.quotes.map((q) => ({ date: q.date, close: q.close }));
        const iwdaResult = computeBenchmarkComparison(
          navHistory,
          iwdaQuotes,
          'IWDA.AS',
          'EUR',
        );
        if (iwdaResult) benchmarks.push(iwdaResult);
      } catch {
        warnings.push('MSCI World benchmark: data unavailable');
      }

      const reportData: PerformanceReportData = {
        sharpe: sharpeResult,
        sortino: sortinoResult,
        calmar: calmarResult,
        maxDD: ddResult,
        expectancy: expectancyResult,
        benchmarks,
        warnings,
      };

      console.log(formatPerformanceReport(reportData));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── export-equity: export equity curve ──────────────────────────────

program
  .command('export-equity')
  .description('Export equity curve as CSV or JSON')
  .option('--format <format>', 'Output format: csv or json', 'csv')
  .option('--output <path>', 'Output file path (default: stdout)')
  .action(async (opts: { format: string; output?: string }) => {
    try {
      const config = await loadConfig();
      const navHistory = await readNAVHistory(config.paths.navHistory);

      let content: string;
      if (opts.format === 'json') {
        content = navHistoryToJSON(navHistory);
      } else {
        content = navHistoryToCSV(navHistory);
      }

      if (opts.output) {
        await writeFileAtomic(opts.output, content);
        console.log(`Exported to ${opts.output}`);
      } else {
        console.log(content);
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── discover-stocks: find new large-cap candidates ──────────────────

program
  .command('discover-stocks')
  .description('Discover new large-cap stock candidates via FMP screener')
  .option('--limit <number>', 'Max candidates to display', '50')
  .action(async (opts: { limit: string }) => {
    try {
      const config = await loadConfig();
      const result = await discoverStocks(config);

      const displayLimit = parseInt(opts.limit, 10);
      const limitedResult = {
        ...result,
        candidates: result.candidates.slice(0, displayLimit),
      };

      console.log(formatDiscoveryResults(limitedResult));
      console.log('');
      console.log('Discovery uses FMP API. Results cached 24h.');
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── check-insider: view insider trades for a ticker ──────────────────

program
  .command('check-insider')
  .description('View recent SEC Form 4 insider trades for a ticker')
  .argument('<ticker>', 'Ticker symbol')
  .action(async (ticker: string) => {
    try {
      const config = await loadConfig();
      const trades = await fetchInsiderTrades(ticker, config);
      const activity = computeInsiderScore(trades, ticker);
      console.log(formatInsiderReport(activity, trades));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── insider-scan: scan universe for insider purchases ────────────────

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
        ...universe.stocks.map((s) => s.ticker),
        ...universe.wildcards.map((s) => s.ticker),
      ];
      console.log(`Scanning ${allTickers.length} tickers for insider activity...`);
      const results: InsiderActivity[] = [];
      for (const t of allTickers) {
        try {
          const trades = await fetchInsiderTrades(t, config);
          const activity = computeInsiderScore(trades, t);
          if (activity.score > 0) {
            results.push({ ...activity, ticker: t });
          }
        } catch {
          // Skip ticker on API error (best-effort scan)
        }
      }
      const ranked = [...results].sort((a, b) => b.score - a.score);
      console.log(formatInsiderScanResults(ranked, parseInt(opts.top, 10)));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── refresh-universe: update market cap and volume data ─────────────

program
  .command('refresh-universe')
  .description('Refresh universe market cap and volume data from Yahoo Finance')
  .option('--apply', 'Apply changes (default is dry-run)')
  .action(async (opts: { apply?: boolean }) => {
    try {
      const config = await loadConfig();
      const data = await loadUniverse();

      // Staleness check
      const stalenessWarning = checkStaleness(data.lastUpdated);
      if (stalenessWarning) {
        console.log(stalenessWarning);
        console.log('');
      }

      const allCount = data.stocks.length + data.wildcards.length;
      console.log(`Fetching quotes for ${allCount} tickers...`);

      const diff = await computeRefreshDiff(data, config);
      console.log('');
      console.log(formatUniverseDiff(diff));

      if (opts.apply) {
        const universePath = resolve('data/universe.json');
        const snapshotPath = await archiveSnapshot(universePath);
        console.log('');
        console.log(`Snapshot archived: ${snapshotPath}`);

        await applyRefresh(universePath, data, diff);
        console.log('Universe updated successfully.');
      } else {
        console.log('');
        console.log('Dry run. Use --apply to save changes.');
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── cache-history: bulk download historical OHLCV ────────────────────

program
  .command('cache-history')
  .description('Bulk download 5-year OHLCV for all universe tickers')
  .option('--force', 'Re-download all (clears permanent cache)')
  .action(async (opts: { force?: boolean }) => {
    try {
      const data = await loadUniverse();
      const universe = filterUniverse(data);

      const allTickers = [
        ...universe.stocks.map((s) => s.ticker),
        ...universe.wildcards.map((s) => s.ticker),
        '^GSPC', // S&P 500 for regime data
      ];

      console.log(`Caching ${allTickers.length} tickers (5-year OHLCV)...`);

      const result = await cacheAllHistory(
        allTickers,
        'data/backtest-cache',
        (ticker, index, total) => {
          console.log(`[${index + 1}/${total}] Cached ${ticker}`);
        },
        opts.force,
      );

      console.log('');
      console.log(`${result.cached} tickers cached, ${result.failed.length} failed`);

      if (result.failed.length > 0) {
        console.log(`Failed: ${result.failed.join(', ')}`);
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── backtest: replay technical scoring on historical data ────────────

program
  .command('backtest')
  .description('Replay technical scoring on historical data')
  .argument('<ticker>', 'Ticker symbol to backtest')
  .option('--from <date>', 'Start date YYYY-MM-DD', '2021-01-01')
  .option('--to <date>', 'End date YYYY-MM-DD', new Date().toISOString().slice(0, 10))
  .action(async (ticker: string, opts: { from: string; to: string }) => {
    try {
      // Load ticker history (auto-fetch if not cached)
      let tickerHistory = await loadCachedHistory(ticker, 'data/backtest-cache');
      if (!tickerHistory) {
        console.log(`No cache for ${ticker}, downloading...`);
        tickerHistory = await cacheTickerHistory(ticker, 'data/backtest-cache');
      }

      // Load S&P 500 history (auto-fetch if not cached)
      let spyHistory = await loadCachedHistory('^GSPC', 'data/backtest-cache');
      if (!spyHistory) {
        console.log('No cache for ^GSPC, downloading...');
        spyHistory = await cacheTickerHistory('^GSPC', 'data/backtest-cache');
      }

      // Run backtest (pure in-memory, no state writes)
      const result = runBacktest(
        { ticker, from: opts.from, to: opts.to },
        tickerHistory.quotes,
        spyHistory.quotes,
      );

      // Compute score band statistics
      const bands = computeScoreBands(result.signals);

      // Build final result with bands
      const finalResult = {
        ...result,
        bands,
      };

      // Format and print report
      console.log(formatBacktestReport(finalResult));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── backtest-portfolio: portfolio-level simulation ────────────────────

program
  .command('backtest-portfolio')
  .description('Run portfolio-level simulation on historical data')
  .option('--tickers <tickers>', 'Comma-separated ticker list')
  .option('--top <number>', 'Use top N tickers from universe', '20')
  .option('--from <date>', 'Start date YYYY-MM-DD')
  .option('--to <date>', 'End date YYYY-MM-DD')
  .option('--cash <amount>', 'Starting cash', '10000')
  .action(async (opts: { tickers?: string; top: string; from?: string; to?: string; cash: string }) => {
    try {
      const config = await loadConfig();

      // Resolve tickers
      let tickers: string[];
      if (opts.tickers) {
        tickers = opts.tickers.split(',').map((t) => t.trim().toUpperCase());
      } else {
        const data = await loadUniverse();
        const universe = filterUniverse(data);
        const allStocks = [
          ...universe.stocks.map((s) => s.ticker),
          ...universe.wildcards.map((s) => s.ticker),
        ];
        tickers = allStocks.slice(0, parseInt(opts.top, 10));
      }

      console.error(`Loading data for ${tickers.length} tickers + ^GSPC...`);

      // Load S&P 500 for regime scores
      let spyHistory = await loadCachedHistory('^GSPC', 'data/backtest-cache');
      if (!spyHistory) {
        console.error('No cache for ^GSPC, downloading...');
        spyHistory = await cacheTickerHistory('^GSPC', 'data/backtest-cache');
      }

      const regimeScores = computeHistoricalRegimeScores(spyHistory.quotes);

      // Load and replay signals for each ticker
      const tickerSignals = new Map<string, readonly DailySignal[]>();
      for (const ticker of tickers) {
        let history = await loadCachedHistory(ticker, 'data/backtest-cache');
        if (!history) {
          console.error(`No cache for ${ticker}, downloading...`);
          history = await cacheTickerHistory(ticker, 'data/backtest-cache');
        }
        const signals = replayTechnical(ticker, history.quotes, regimeScores);

        // Filter by date range if specified
        const filtered = signals.filter((s) => {
          if (opts.from && s.date < opts.from) return false;
          if (opts.to && s.date > opts.to) return false;
          return true;
        });

        if (filtered.length > 0) {
          tickerSignals.set(ticker, filtered);
        }
      }

      console.error(`Simulating with ${tickerSignals.size} tickers, ${[...tickerSignals.values()].reduce((s, v) => s + v.length, 0)} total signals...`);

      // Build simulation config
      const startingCash = parseFloat(opts.cash);
      const simConfig: PortfolioSimConfig = {
        startingCash,
        slippagePct: 0.001,
        maxRiskPerTradePct: config.riskLimits.maxRiskPerTradePct,
        maxPositionPct: config.riskLimits.maxPositionPct,
        goThreshold: 65,
        exitThreshold: 40,
        maxHoldingDays: 30,
        maxPositions: 5,
        scoringWeights: config.scoringWeights,
      };

      const result = simulatePortfolio(simConfig, tickerSignals);

      // Output formatted report to stdout
      console.log(formatPortfolioSimReport(result));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── walk-forward: walk-forward analysis ──────────────────────────────

program
  .command('walk-forward')
  .description('Run walk-forward analysis to detect overfitting')
  .option('--tickers <tickers>', 'Comma-separated ticker list')
  .option('--top <number>', 'Use top N tickers from universe', '20')
  .option('--train-days <days>', 'Training window in trading days', '504')
  .option('--test-days <days>', 'Test window in trading days', '63')
  .option('--step-days <days>', 'Step size in trading days', '63')
  .option('--cash <amount>', 'Starting cash', '10000')
  .action(async (opts: { tickers?: string; top: string; trainDays: string; testDays: string; stepDays: string; cash: string }) => {
    try {
      const config = await loadConfig();

      // Resolve tickers
      let tickers: string[];
      if (opts.tickers) {
        tickers = opts.tickers.split(',').map((t) => t.trim().toUpperCase());
      } else {
        const data = await loadUniverse();
        const universe = filterUniverse(data);
        const allStocks = [
          ...universe.stocks.map((s) => s.ticker),
          ...universe.wildcards.map((s) => s.ticker),
        ];
        tickers = allStocks.slice(0, parseInt(opts.top, 10));
      }

      console.error(`Loading data for ${tickers.length} tickers + ^GSPC...`);

      // Load S&P 500 for regime scores
      let spyHistory = await loadCachedHistory('^GSPC', 'data/backtest-cache');
      if (!spyHistory) {
        console.error('No cache for ^GSPC, downloading...');
        spyHistory = await cacheTickerHistory('^GSPC', 'data/backtest-cache');
      }

      const regimeScores = computeHistoricalRegimeScores(spyHistory.quotes);

      // Load and replay signals for each ticker
      const tickerSignals = new Map<string, readonly DailySignal[]>();
      for (const ticker of tickers) {
        let history = await loadCachedHistory(ticker, 'data/backtest-cache');
        if (!history) {
          console.error(`No cache for ${ticker}, downloading...`);
          history = await cacheTickerHistory(ticker, 'data/backtest-cache');
        }
        const signals = replayTechnical(ticker, history.quotes, regimeScores);
        if (signals.length > 0) {
          tickerSignals.set(ticker, signals);
        }
      }

      const wfaConfig: WFAConfig = {
        trainDays: parseInt(opts.trainDays, 10),
        testDays: parseInt(opts.testDays, 10),
        stepDays: parseInt(opts.stepDays, 10),
      };

      const startingCash = parseFloat(opts.cash);
      const simConfig: PortfolioSimConfig = {
        startingCash,
        slippagePct: 0.001,
        maxRiskPerTradePct: config.riskLimits.maxRiskPerTradePct,
        maxPositionPct: config.riskLimits.maxPositionPct,
        goThreshold: 65,
        exitThreshold: 40,
        maxHoldingDays: 30,
        maxPositions: 5,
        scoringWeights: config.scoringWeights,
      };

      console.error(`Running walk-forward: train=${wfaConfig.trainDays}d, test=${wfaConfig.testDays}d, step=${wfaConfig.stepDays}d...`);

      const result = runWalkForward(wfaConfig, simConfig, tickerSignals, regimeScores);

      // Output formatted report to stdout
      console.log(formatWFAReport(result));
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── calibrate-patterns: per-pattern walk-forward calibration ─────────

const ALL_PATTERNS: readonly PatternName[] = [
  'pullback-to-sma',
  'breakout',
  'mean-reversion',
  'gap-and-go',
  'trending-momentum',
];

program
  .command('calibrate-patterns')
  .description('Run per-pattern walk-forward analysis to calibrate each pattern individually')
  .option('--tickers <tickers>', 'Comma-separated ticker list')
  .option('--top <number>', 'Use top N tickers from universe', '20')
  .option('--train-days <days>', 'Training window in trading days', '504')
  .option('--test-days <days>', 'Test window in trading days', '63')
  .option('--step-days <days>', 'Step size in trading days', '63')
  .option('--cash <amount>', 'Starting cash', '100000')
  .action(async (opts: { tickers?: string; top: string; trainDays: string; testDays: string; stepDays: string; cash: string }) => {
    try {
      const config = await loadConfig();

      // Resolve tickers (same as walk-forward command)
      let tickers: string[];
      if (opts.tickers) {
        tickers = opts.tickers.split(',').map((t) => t.trim().toUpperCase());
      } else {
        const data = await loadUniverse();
        const universe = filterUniverse(data);
        const allStocks = [
          ...universe.stocks.map((s) => s.ticker),
          ...universe.wildcards.map((s) => s.ticker),
        ];
        tickers = allStocks.slice(0, parseInt(opts.top, 10));
      }

      console.error(`Loading data for ${tickers.length} tickers + ^GSPC...`);

      // Load S&P 500 for regime scores
      let spyHistory = await loadCachedHistory('^GSPC', 'data/backtest-cache');
      if (!spyHistory) {
        console.error('No cache for ^GSPC, downloading...');
        spyHistory = await cacheTickerHistory('^GSPC', 'data/backtest-cache');
      }

      const regimeScores = computeHistoricalRegimeScores(spyHistory.quotes);

      // Load and replay signals for each ticker
      const tickerSignals = new Map<string, readonly DailySignal[]>();
      for (const ticker of tickers) {
        let history = await loadCachedHistory(ticker, 'data/backtest-cache');
        if (!history) {
          console.error(`No cache for ${ticker}, downloading...`);
          history = await cacheTickerHistory(ticker, 'data/backtest-cache');
        }
        const signals = replayTechnical(ticker, history.quotes, regimeScores);
        if (signals.length > 0) {
          tickerSignals.set(ticker, signals);
        }
      }

      // Count total signals per pattern across all tickers
      const patternCounts = new Map<PatternName, number>();
      for (const p of ALL_PATTERNS) {
        patternCounts.set(p, 0);
      }
      for (const signals of tickerSignals.values()) {
        for (const s of signals) {
          if (s.pattern !== null) {
            patternCounts.set(s.pattern, (patternCounts.get(s.pattern) ?? 0) + 1);
          }
        }
      }

      const wfaConfig: WFAConfig = {
        trainDays: parseInt(opts.trainDays, 10),
        testDays: parseInt(opts.testDays, 10),
        stepDays: parseInt(opts.stepDays, 10),
      };

      const startingCash = parseFloat(opts.cash);
      const simConfig: PortfolioSimConfig = {
        startingCash,
        slippagePct: 0.001,
        maxRiskPerTradePct: config.riskLimits.maxRiskPerTradePct,
        maxPositionPct: config.riskLimits.maxPositionPct,
        goThreshold: 65,
        exitThreshold: 40,
        maxHoldingDays: 30,
        maxPositions: 5,
        scoringWeights: config.scoringWeights,
      };

      console.error(`Running per-pattern WFA: train=${wfaConfig.trainDays}d, test=${wfaConfig.testDays}d, step=${wfaConfig.stepDays}d...`);

      // Run WFA for each pattern individually
      const calibrationResults: PatternCalibrationResult[] = [];

      for (const pattern of ALL_PATTERNS) {
        const signalCount = patternCounts.get(pattern) ?? 0;
        console.error(`Calibrating ${pattern} pattern (${signalCount} signals)...`);

        const filteredSignals = filterSignalsByPattern(tickerSignals, pattern);
        const wfaResult = runWalkForward(wfaConfig, simConfig, filteredSignals, regimeScores);

        calibrationResults.push({
          pattern,
          signalCount,
          insufficientData: signalCount < 100,
          wfaResult,
        });
      }

      // Output formatted calibration report to stdout
      console.log(formatCalibrationReport(calibrationResults));
      console.log(BIAS_WARNING);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── optimize-weights: grid sweep over composite weights and GO-threshold ──

program
  .command('optimize-weights')
  .description('Grid sweep over composite weights and GO-threshold (advisory only)')
  .option('--tickers <tickers>', 'Comma-separated ticker list')
  .option('--top <number>', 'Use top N tickers from universe', '20')
  .option('--weight-step <step>', 'Weight grid step size', '0.05')
  .option('--go-min <min>', 'Minimum GO-threshold', '55')
  .option('--go-max <max>', 'Maximum GO-threshold', '75')
  .option('--go-step <step>', 'GO-threshold step size', '5')
  .option('--cash <amount>', 'Starting cash', '10000')
  .action(async (opts: {
    tickers?: string;
    top: string;
    weightStep: string;
    goMin: string;
    goMax: string;
    goStep: string;
    cash: string;
  }) => {
    try {
      // 1. Resolve tickers
      let tickers: string[];
      if (opts.tickers) {
        tickers = opts.tickers.split(',').map((t) => t.trim().toUpperCase());
      } else {
        const data = await loadUniverse();
        const universe = filterUniverse(data);
        const allStocks = [
          ...universe.stocks.map((s) => s.ticker),
          ...universe.wildcards.map((s) => s.ticker),
        ];
        tickers = allStocks.slice(0, parseInt(opts.top, 10));
      }

      console.error(`Loading data for ${tickers.length} tickers + ^GSPC...`);

      // 2. Fetch OHLCV for all tickers + ^GSPC
      let spyHistory = await loadCachedHistory('^GSPC', 'data/backtest-cache');
      if (!spyHistory) {
        console.error('No cache for ^GSPC, downloading...');
        spyHistory = await cacheTickerHistory('^GSPC', 'data/backtest-cache');
      }

      // 3. Compute regime scores
      const regimeScores = computeHistoricalRegimeScores(spyHistory.quotes);

      // 4. Replay technical signals for each ticker (ONCE, before sweep)
      const tickerSignals = new Map<string, readonly DailySignal[]>();
      for (const ticker of tickers) {
        let history = await loadCachedHistory(ticker, 'data/backtest-cache');
        if (!history) {
          console.error(`No cache for ${ticker}, downloading...`);
          history = await cacheTickerHistory(ticker, 'data/backtest-cache');
        }
        const signals = replayTechnical(ticker, history.quotes, regimeScores);
        if (signals.length > 0) {
          tickerSignals.set(ticker, signals);
        }
      }

      console.error(`Signals loaded for ${tickerSignals.size} tickers.`);

      // 5. Generate candidates
      const optimizerConfig: OptimizerConfig = {
        weightStep: parseFloat(opts.weightStep),
        goThresholdRange: {
          min: parseFloat(opts.goMin),
          max: parseFloat(opts.goMax),
          step: parseFloat(opts.goStep),
        },
      };

      const candidates = generateCandidates(optimizerConfig);
      console.error(`Generated ${candidates.length} candidates (${opts.weightStep} step, GO ${opts.goMin}-${opts.goMax} by ${opts.goStep}).`);

      // 6. Build base sim config
      const startingCash = parseFloat(opts.cash);
      const baseSimConfig = {
        startingCash,
        slippagePct: 0.001,
        maxRiskPerTradePct: 0.02,
        maxPositionPct: 0.15,
        exitThreshold: 40,
        maxHoldingDays: 30,
        maxPositions: 10,
      };

      // 7. Build WFA config
      const wfaConfig: WFAConfig = {
        trainDays: 504,
        testDays: 63,
        stepDays: 63,
      };

      // 8. Run sweep with progress callback
      console.error(`Running sweep: ${candidates.length} candidates...`);
      const result = runSweep(
        candidates,
        tickerSignals,
        baseSimConfig,
        wfaConfig,
        regimeScores,
        (completed, total) => {
          console.error(`Sweep progress: ${completed}/${total} (${Math.round(100 * completed / total)}%)`);
        },
      );

      // 9. Format and print report to stdout
      const report = formatOptimizerReport(result);
      console.log(report);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

// ── test-alerts: send test alert to all configured channels ─────────

program
  .command('test-alerts')
  .description('Send a test alert to all configured channels')
  .action(async () => {
    try {
      const config = await loadConfig();
      const testEvent: AlertEvent = {
        type: 'regime-change',
        severity: 'info',
        title: 'Test Alert',
        description: 'This is a test alert from Opus Trading system.',
        fields: [{ name: 'Status', value: 'Configuration verified' }],
        timestamp: new Date().toISOString(),
      };
      const results = await dispatchAlerts([testEvent], config);
      for (const r of results) {
        console.log(`${r.transport}: ${r.success ? 'OK' : 'FAILED'} ${r.error ?? ''}`);
      }
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error(formatError(msg));
      process.exitCode = 1;
    }
  });

program.parseAsync(process.argv);
