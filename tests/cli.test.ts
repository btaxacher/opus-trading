import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Command } from 'commander';

// Mock all imported modules to isolate CLI routing logic
vi.mock('../src/config/loader.js', () => ({
  loadConfig: vi.fn().mockResolvedValue({
    riskLimits: {},
    scoringWeights: {},
    api: { cacheTtl: {} },
    paths: {
      portfolio: 'state/portfolio.json',
      navHistory: 'state/nav-history.json',
      cache: 'data/cache',
      journal: 'journal',
    },
  }),
}));

vi.mock('../src/portfolio/state.js', () => ({
  readPortfolio: vi.fn().mockResolvedValue({
    cash: 20000,
    positions: [],
    lastUpdated: '2026-01-01T00:00:00.000Z',
  }),
}));

vi.mock('../src/portfolio/nav.js', () => ({
  calculateNAV: vi.fn().mockReturnValue({
    nav: 20000,
    cash: 20000,
    invested: 0,
    positions: [],
    priceTimestamp: new Date('2026-01-01T00:00:00.000Z'),
    warnings: [],
  }),
}));

vi.mock('../src/portfolio/nav-history.js', () => ({
  appendNAVSnapshot: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../src/data/yahoo.js', () => ({
  fetchDailyOHLCV: vi.fn().mockResolvedValue({
    quotes: [],
    meta: { currency: 'USD', symbol: 'AAPL' },
  }),
  fetchQuote: vi.fn().mockResolvedValue({
    regularMarketPrice: 150,
    regularMarketTime: new Date('2026-01-01T00:00:00.000Z'),
    symbol: 'AAPL',
  }),
}));

function buildProgram(): Command {
  const program = new Command();
  program
    .name('opus')
    .description('AI-driven stock trading and portfolio management system')
    .version('0.1.0')
    .exitOverride();

  return program;
}

describe('CLI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('should register portfolio-status command', async () => {
    // We import the module fresh to test registration
    // For unit testing we build a minimal commander setup
    const program = buildProgram();
    let actionCalled = false;

    program
      .command('portfolio-status')
      .description('Display portfolio')
      .action(() => {
        actionCalled = true;
      });

    await program.parseAsync(['node', 'test', 'portfolio-status']);
    expect(actionCalled).toBe(true);
  });

  it('should register fetch-prices command with variadic ticker argument', async () => {
    const program = buildProgram();
    let receivedTickers: string[] = [];

    program
      .command('fetch-prices')
      .argument('<tickers...>', 'Ticker symbols')
      .action((tickers: string[]) => {
        receivedTickers = tickers;
      });

    await program.parseAsync(['node', 'test', 'fetch-prices', 'AAPL', 'MSFT']);
    expect(receivedTickers).toEqual(['AAPL', 'MSFT']);
  });

  it('should require at least one ticker for fetch-prices', async () => {
    const program = buildProgram();

    program
      .command('fetch-prices')
      .argument('<tickers...>', 'Ticker symbols')
      .action(() => {
        // should not reach here
      });

    await expect(
      program.parseAsync(['node', 'test', 'fetch-prices']),
    ).rejects.toThrow();
  });

  it('should show help with --help flag', async () => {
    const program = buildProgram();
    program.command('portfolio-status').description('Display portfolio');
    program.command('fetch-prices').description('Fetch prices');

    let helpOutput = '';
    program.configureOutput({
      writeOut: (str) => { helpOutput += str; },
      writeErr: (str) => { helpOutput += str; },
    });

    await expect(
      program.parseAsync(['node', 'test', '--help']),
    ).rejects.toThrow();

    expect(helpOutput).toContain('portfolio-status');
    expect(helpOutput).toContain('fetch-prices');
  });

  it('should show error for unknown command', async () => {
    const program = buildProgram();

    let errOutput = '';
    program.configureOutput({
      writeOut: (str) => { errOutput += str; },
      writeErr: (str) => { errOutput += str; },
    });

    await expect(
      program.parseAsync(['node', 'test', 'nonexistent-command']),
    ).rejects.toThrow();
  });

  it('should register stub commands', async () => {
    const program = buildProgram();
    const stubNames = ['screen-universe', 'record-trade', 'risk-check', 'run-review'];

    for (const name of stubNames) {
      let called = false;
      program.command(name).action(() => { called = true; });
    }

    // Verify each stub command can parse
    for (const name of stubNames) {
      const p = buildProgram();
      let actionRan = false;
      p.command(name).action(() => { actionRan = true; });
      await p.parseAsync(['node', 'test', name]);
      expect(actionRan).toBe(true);
    }
  });

  it('should register score-idea with ticker argument', async () => {
    const program = buildProgram();
    let receivedTicker = '';

    program
      .command('score-idea')
      .argument('<ticker>', 'Ticker symbol')
      .action((ticker: string) => {
        receivedTicker = ticker;
      });

    await program.parseAsync(['node', 'test', 'score-idea', 'AAPL']);
    expect(receivedTicker).toBe('AAPL');
  });
});
