# Opus Trading System

## What This Is

Ein KI-getriebenes Aktien-Trading- und Portfolio-Management-System, bei dem Claude Opus 4.6 als Entscheidungs-Engine agiert. Der Mensch führt Trades manuell auf Scalable Capital aus und meldet Ausführungsdaten zurück. Das System analysiert Märkte mit 4-Faktor-Composite-Scoring (Technical, Fundamental, Sentiment, Regime), verwaltet Risiko mit 9 automatischen Regeln und Circuit Breakern, pflegt ein Trade-Journal mit automatischer Pattern-Extraktion und ermöglicht Session-Kontinuität durch HANDOFF.md. Seit v1.1 mit EUR/USD-Korrektur, Performance-Analytics (Sharpe, Sortino, Benchmark), dynamischem Universum-Management, SEC Form 4 Insider-Signalen und historischem Backtesting.

## Core Value

Systematische, disziplinierte Investment-Entscheidungen treffen, die emotionale Fehler eliminieren und durch Prozessdisziplin, Risikomanagement und erzwungenes Journaling einen Edge gegenüber undiszipliniertem Retail-Trading erzeugen.

## Requirements

### Validated

- ✓ Portfolio-State verwalten (Holdings, Cash, NAV, History) — v1.0
- ✓ Marktdaten fetchen (Preise, Fundamentaldaten, News) — v1.0
- ✓ Marktregime klassifizieren (Risk-On/Off, Volatile, Transition) — v1.0
- ✓ Aktienuniversum filtern (125 handelbare Aktien auf Scalable Capital) — v1.0
- ✓ Technische Analyse durchführen (SMA, RSI, MACD, ATR, 4 Setups erkennen) — v1.0
- ✓ Fundamentalanalyse scoren (Quality, Growth, Valuation) — v1.0
- ✓ News/Sentiment bewerten (Material Events, Sentiment Score, Entry Veto) — v1.0
- ✓ Composite-Score berechnen und Trade-Empfehlungen ranken — v1.0
- ✓ Risk Engine: 9 Regeln, Position Sizing, Circuit Breaker — v1.0
- ✓ Trade-Execution aufzeichnen (manuelle Rückmeldung vom Operator) — v1.0
- ✓ Trade-Journal pflegen und Post-Trade-Reviews erstellen — v1.0
- ✓ Learning Loop: Patterns aus Journal extrahieren (Wilson Score) — v1.0
- ✓ Session-Handoff-System (HANDOFF.md + Scorecard Cache) — v1.0
- ✓ EUR/USD Währungskonvertierung für alle NAV-Berechnungen — v1.1
- ✓ Performance-Metriken: Sharpe, Sortino, Max Drawdown, Calmar, Trade Expectancy — v1.1
- ✓ Benchmark-Vergleich vs S&P 500 und MSCI World mit Equity-Export — v1.1
- ✓ Dynamisches Universum: Auto-Refresh, Staleness-Erkennung, Stock Discovery — v1.1
- ✓ Insider Watcher: SEC Form 4 mit Rolle-Gewichtung und Cluster-Erkennung — v1.1
- ✓ Backtesting: Historischer Replay mit Bias-Warnung und Score-Band-Statistiken — v1.1

### Active

## Current Milestone: v2.0 "Smarter Trading Engine"

**Goal:** Das Trading-System systematisch verbessern — jede Änderung durch Backtesting validiert. Backtest-Engine erweitern, Patterns kalibrieren, Sentiment auf NLP upgraden, Scoring-Gewichte optimieren, Regime und Fundamentals verbessern, Risk-Engine aufrüsten, Alerting einführen.

**Target features:**
- [ ] Backtest-Engine mit Portfolio-Simulation, Walk-Forward, Equity-Kurve
- [ ] Pattern-Kalibrierung via Backtest (Win Rate > 55%)
- [ ] Sentiment-Upgrade: AFINN NLP, Temporal Decay, Source-Gewichtung, Earnings Surprise
- [ ] Scoring-Gewichte Optimierung via Parameter-Sweep (Sharpe-Ziel)
- [ ] Regime-Verbesserung: Breadth Ratio ersetzen, Hysteresis, asymmetrische Bestätigung
- [ ] Fundamental-Erweiterung: FCF Yield, Insider in Composite, Sektor-adjustierte P/E
- [ ] Risk-Engine: Trailing Stop, Vol-Sizing, Consecutive Loss Check
- [ ] Alerting & Monitoring: Discord/Telegram Webhook, Structured Logging (Pino)

### Out of Scope

- Automatische Trade-Ausführung — Human-in-the-Loop ist bewusste Designentscheidung
- Optionen, Futures, Forex, Krypto — nur Aktien
- Tax Tracking — deferred to v2.1+
- Alerting (Stop-Loss proximity) — replaced by v2.0 Phase 8 (Discord/Telegram Webhooks)
- Eigene Web-UI oder Dashboard — Claude Code ist das Interface
- Datenbank — JSON/Markdown auf Disk reicht für Portfolio-Größe
- High-Frequency/Intraday-Scalping — Mindest-Haltedauer Stunden
- ML-Modell-Training — Zu wenig Daten, LLM-Urteil statt ML

## Context

**Shipped:** v1.1 Enhanced Analytics (2026-03-16)
**Codebase:** 8,149 LOC TypeScript (src/), 8,333 LOC tests, 519 tests passing
**Stack:** TypeScript + tsx, Zod, Yahoo Finance / FMP / Finnhub, Commander CLI
**Runtime:** Claude Code Sessions (Opus 4.6) als "Trading Desk Shifts"

- **Startkapital**: 20.000 EUR Risikokapital/Experiment
- **Broker**: Scalable Capital (gettex/xetra, Fractional Shares, keine Short-Sells)
- **Steuern Deutschland**: 26,375% Kapitalertragssteuer, 1.000 EUR Freibetrag
- **Kurzfristziel**: Selbstfinanzierung Claude Max Plan (180 EUR/Monat nach Steuern)
- **Ambitionsziel**: 20%+ p.a. (Hedge-Fund-Niveau, keine Garantie)
- **Max 3-5 Trades/Monat**: Qualität über Quantität

## Constraints

- **Broker**: Nur Aktien handelbar auf Scalable Capital (gettex/xetra)
- **Execution**: Manuelle Ausführung — keine API-Anbindung an Broker
- **Daten**: Kostenlose APIs (Yahoo Finance Free, FMP Free 250 calls/day, Finnhub Free 60 calls/min)
- **Latenz**: Tages- bis Stunden-Frequenz, kein Real-Time-Streaming
- **Kapital**: 20.000 EUR — begrenzt Position Sizing und Diversifikation
- **Steuer**: 26,375% auf alle Gewinne ab 1.000 EUR Freibetrag
- **Session-basiert**: Zustand muss zwischen Claude Code Sessions auf Disk persistiert werden

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| TypeScript + tsx als Stack | Kein Build-Step nötig, Zod für Validation | ✓ Good |
| JSON/Markdown statt DB | Einfachheit, Git-trackbar, Claude kann direkt lesen/schreiben | ✓ Good |
| Claude als Decision Engine | Claude kann Kontext synthetisieren, urteilen, begründen | ✓ Good |
| Yahoo Finance als primäre Datenquelle | Gratis, kein API-Key, zuverlässig für Daily OHLCV | ✓ Good |
| 8 modulare Analyse-Module | Separation of Concerns, testbar, einzeln verbesserbar | ✓ Good |
| Composite Score: Fund 0.30 + Tech 0.35 + Sent 0.10 + Regime 0.25 | Technical Timing hat höchste Gewichtung | ✓ Good — needs live validation |
| Wilson Score für Learning Loop | Statistische Signifikanz statt naive Mittelwerte | ✓ Good |
| Scorecard Cache (1h TTL) | Bridges score-idea → record-trade ohne Re-Fetch | ✓ Good |
| Handoff-Dokument-System | Session-Kontinuität ohne Kontext-Verlust | ✓ Good |
| Best-effort Journal Hooks | Journal-Fehler dürfen nie Trade-Recording blockieren | ✓ Good |
| Risk Engine advisory-only | Reports violations, blockiert Trade nicht automatisch | ✓ Good — deliberate design |
| FX Division (USD/EURUSD=EUR) | Marktkonvention, optional param für Backward Compat | ✓ Good |
| MetricResult { value, warning } | Progressive Data Gates für alle Ratio-Metriken | ✓ Good |
| Insider advisory-only | Kein Backtest-Daten zum Kalibrieren des Gewichts | ✓ Good — revisit nach 50+ Trades |
| Backtest 58/42 Composite | Tech/(Tech+Regime) aus Live-Gewichten abgeleitet | ✓ Good |
| Dry-run-by-default CLI | --apply Flag für Universe-Refresh Bestätigung | ✓ Good |
| Permanent TTL für Backtest-Cache | Number.MAX_SAFE_INTEGER, manueller Re-Download | ✓ Good |

---
*Last updated: 2026-03-16 after v2.0 milestone start*
