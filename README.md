# Opus Trading

AI-driven stock trading and portfolio management system. Uses Claude as a decision engine with human-in-the-loop execution via your broker.

## Features

- **9 Analysis Modules**: Technical, Fundamental, Sentiment, Regime, Universe, Screener, Insider, FRED Macro, Performance
- **148-Stock Universe**: Blue chips + growth stocks (US & DE markets)
- **9 Risk Rules**: Position limits, sector caps, drawdown circuit breakers, daily loss pauses
- **Composite Scoring**: Multi-factor scoring with regime-adaptive thresholds
- **5 Trade Patterns**: Pullback-to-SMA, Breakout, Mean-Reversion, Gap-and-Go, Trending-Momentum
- **Market Regime Detection**: 5 signals including VIX, yield spread, credit spread (FRED), breadth
- **Trade Journal**: Automatic trade logging, weekly/monthly reviews, pattern extraction
- **Backtesting**: Portfolio simulation, walk-forward validation, parameter optimization

## Prerequisites

- [Node.js](https://nodejs.org/) v20+
- [Claude Code](https://claude.ai/claude-code) (CLI or Desktop)
- API Keys (all free tiers available):
  - [FMP](https://financialmodelingprep.com/) — Fundamentals, earnings
  - [Finnhub](https://finnhub.io/) — News sentiment, insider trades
  - [FRED](https://fred.stlouisfed.org/docs/api/api_key.html) — Credit spread, yield spread

## Quick Start

### 1. Clone & Install

```bash
git clone https://github.com/YOUR_USERNAME/opus-trading.git
cd opus-trading
npm install
```

### 2. Configure API Keys

Edit `config.json` and replace the placeholder API keys:

```json
{
  "api": {
    "fmpApiKey": "YOUR_FMP_API_KEY",
    "finnhubApiKey": "YOUR_FINNHUB_API_KEY",
    "fredApiKey": "YOUR_FRED_API_KEY"
  }
}
```

### 3. Initialize Portfolio

```bash
npx tsx src/cli.ts init 10000    # Starting capital in EUR
```

### 4. First Session

```bash
npx tsx src/cli.ts analyze-regime       # Check market regime
npx tsx src/cli.ts portfolio-status     # View portfolio
npx tsx src/cli.ts screen-universe      # Screen for candidates
npx tsx src/cli.ts score-idea AAPL      # Score a specific stock
```

### 5. Use with Claude Code

Open the project in Claude Code. Claude reads `CLAUDE.md` and `state/HANDOFF.md` automatically and acts as your trading assistant. Just say **"Morning Briefing"** and Claude runs the complete analysis.

## Commands

| Command | Purpose |
|---------|---------|
| `init <capital>` | Initialize portfolio with starting capital (EUR) |
| `portfolio-status` | Display NAV, positions, P&L |
| `fetch-prices <tickers>` | Fetch current prices (comma-separated) |
| `analyze-regime` | Classify market regime (5 signals) |
| `screen-universe [-n 20]` | Technical pre-filter for all stocks |
| `score-idea <ticker>` | Full composite scorecard |
| `record-trade <BUY/SELL> <ticker> <shares> <price>` | Record trade execution |
| `risk-check` | Check all 9 risk rules |
| `run-review <weekly/monthly>` | Generate performance review |
| `update-handoff` | Update session handoff document |
| `backtest-portfolio` | Multi-ticker portfolio simulation |
| `walk-forward` | Walk-forward overfitting detection |
| `discover-stocks` | Find new stock candidates |
| `check-insider <ticker>` | Insider trading analysis |

All commands: `npx tsx src/cli.ts <command> --help`

## Architecture

```
src/
  cli.ts                 # CLI entry point (Commander)
  config/                # Zod-validated configuration
  data/                  # API clients (Yahoo, FMP, Finnhub, FRED, FX)
  analysis/              # Technical, fundamental, sentiment, regime analysis
  decision/              # Composite scoring & scorecard generation
  portfolio/             # State management, NAV, risk engine, execution
  journal/               # Trade journal, reviews, pattern learning
  backtest/              # Portfolio simulation, walk-forward validation
  optimizer/             # Grid search, parameter sweep
  universe/              # Stock universe management
  utils/                 # Logging, formatting, feature flags

state/                   # Portfolio state (JSON on disk)
data/universe.json       # 148-stock universe definition
journal/                 # Trade journal entries
config.json              # Configuration (API keys, risk limits, weights)
```

## Risk Rules

| Rule | Limit |
|------|-------|
| Max single position | 15% NAV |
| Max sector exposure | 30% NAV |
| Max risk per trade | 2% NAV (stop-out) |
| Max gross exposure | Regime-dependent (40-90%) |
| Drawdown circuit breaker | >10% from peak |
| Monthly loss limit | >5% trading halt |
| Min cash reserve | 10% NAV |
| Max correlated positions | 3 pairs (r > 0.7) |
| Daily loss pause | >3% no new entries for 48h |

## Development

```bash
npm install              # Install dependencies
npx tsc --noEmit         # Type check
npx vitest run           # Run tests (500+)
npx vitest               # Watch mode
```

## License

MIT
