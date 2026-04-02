# Requirements: Opus Trading System

**Defined:** 2026-03-16
**Core Value:** Systematische, disziplinierte Investment-Entscheidungen durch Prozessdisziplin, Risikomanagement und erzwungenes Journaling

## v1.0 Requirements (Shipped)

See MILESTONES.md — 52 requirements shipped in v1.0, 31 in v1.1.

## v2.0 Requirements

Requirements for v2.0 "Smarter Trading Engine". Each maps to roadmap phases.

### Backtest Infrastructure

- [x] **BT-01**: System kann Portfolio-Simulation mit Position Sizing (2% Risk, 15% Cap) und Slippage (0.1%/Leg) auf historischen Daten ausfuehren
- [x] **BT-02**: System erzeugt Equity-Kurve mit Compound Returns und berechnet Sharpe, Sortino, Max Drawdown, Win Rate, Avg R:R pro Pattern
- [x] **BT-03**: System fuehrt Walk-Forward Analyse durch (504d Train / 63d Test, rollierend) und berechnet WFE (Walk-Forward Efficiency)
- [x] **BT-04**: System hat Feature Flags pro Phase in config.json mit v1.1-Baseline Restore in <30s
- [x] **BT-05**: System hat Pino Structured Logging mit Child-Loggern pro Modul (stderr only)

### Pattern Calibration

- [x] **PC-01**: System kann jeden der 5 Patterns einzeln backtesten mit WFA und per-Pattern Win Rate berechnen
- [x] **PC-02**: Breakout-Pattern erfordert RSI >= 55 und 3-Bar steigendes Volumen
- [x] **PC-03**: Mean-Reversion erfordert steigenden SMA200-Trend
- [x] **PC-04**: Gap-and-Go erfordert min 2% Gap
- [x] **PC-05**: Pattern-Thresholds sind injectable (optional params), nicht hardcoded

### Sentiment

- [x] **SENT-01**: System verwendet AFINN-165 NLP statt 44-Keyword-Listen fuer Sentiment-Scoring
- [x] **SENT-02**: Temporal Decay mit 10-Tage Halbwertszeit gewichtet aeltere News geringer
- [x] **SENT-03**: Source-Gewichtung: Reuters/Bloomberg 1.5x, CNBC/MarketWatch 1.0x, SeekingAlpha/Blogs 0.5x
- [x] **SENT-04**: Financial Override Dictionary korrigiert AFINN-Fehlbewertungen (volatile->0, beat->+3, downgrade->-4)

### Scoring Optimization

- [x] **OPT-01**: System fuehrt Grid-Sweep ueber Composite-Gewichte (0.05 Schritte, sum=1.0) mit OOS-Sharpe als Ziel durch
- [x] **OPT-02**: GO-Threshold wird im Bereich 55-75 mitoptimiert
- [x] **OPT-03**: Output ist advisory-only Report (nie auto-write nach config.json)
- [x] **OPT-04**: Sensitivity Surface zeigt Sharpe-Stabilitaet bei +/-0.05 Weight-Aenderung

### Regime

- [x] **REG-01**: Breadth Ratio durch besseren Indikator ersetzt (advance-decline oder ^SPXA200R)
- [x] **REG-02**: Asymmetrische Bestaetigung: RISK_OFF in 1-2d, RISK_ON in 3d
- [x] **REG-03**: Hysteresis auf GO-Threshold: +/-2 Punkte Buffer gegen Oszillation

### Fundamentals

- [x] **FUND-01**: FCF Yield (FCF/EV) als primaerer Value-Indikator in Fundamental-Scoring
- [x] **FUND-02**: Sektor-adjustierte P/E Schwellen (z-score vs Sektor-Median statt absolute Thresholds)
- [x] **FUND-03**: Insider Activity Score in Composite-Scorecard integriert (nicht mehr advisory-only)

### Risk Engine

- [x] **RISK-01**: Trailing Stop nach ATR-Chandelier-Exit (Highest High - ATR*3.0, close-only)
- [x] **RISK-02**: VIX-basiertes Volatilitaets-Sizing (VIX>30 -> Position -30%, Formel: baseSize * 20/clamp(VIX,12,40))
- [x] **RISK-03**: Consecutive Loss Check: nach 3 Verlusten Risk auf 1%, nach 5 Verlusten 48h Pause
- [x] **RISK-04**: Neue Risk Rules koennen bestehende nur TIGHTEN (Math.min), nie lockern

### Alerting & Monitoring

- [x] **ALERT-01**: Discord Webhook fuer kritische Events (Circuit Breaker, Stop-Loss <2%, Regime-Wechsel)
- [x] **ALERT-02**: Telegram Bot als optionaler zweiter Kanal
- [x] **ALERT-03**: Message Batching (Discord 30 req/min Limit)
- [x] **ALERT-04**: Fallback auf state/URGENT-ALERTS.md bei Webhook-Fehler

## Future Requirements (v2.1+)

- Tax Tracking (26,375% KESt, Verlustverrechnung, 1.000 EUR Freibetrag)
- Earnings Surprise Integration (benoetigt paid API fuer Analyst Consensus EPS)
- ML Model Training (benoetigt 200+ Trades, aktuell ~20)
- BaFin Directors' Dealings (pending German API availability)
- Walk-Forward Optimization mit Genetic Algorithm (unnecessary for 4 params)

## Out of Scope

| Feature | Reason |
|---------|--------|
| Automatische Trade-Ausfuehrung | Human-in-the-Loop ist bewusste Design-Entscheidung |
| Intraday/Sub-daily Bars | Noise bei 5-30d Haltedauer, teure Datenquellen |
| Custom NLP / Fine-tuned LLM | Training-Daten zu klein, Hosting zu teuer, AFINN reicht |
| Real-time Streaming/WebSocket | Session-basiert (3x/Tag), kein Benefit bei Swing-Trading |
| Multi-Asset (Options, Futures, Crypto) | Scalable Capital nur Aktien |
| Complex Event Processing Engine | Overkill fuer 3-5 Trades/Monat mit 9 Risk Rules |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| BT-01 | Phase 10 | Complete |
| BT-02 | Phase 10 | Complete |
| BT-03 | Phase 10 | Complete |
| BT-04 | Phase 10 | Complete |
| BT-05 | Phase 10 | Complete |
| PC-01 | Phase 11 | Complete |
| PC-02 | Phase 11 | Complete |
| PC-03 | Phase 11 | Complete |
| PC-04 | Phase 11 | Complete |
| PC-05 | Phase 11 | Complete |
| SENT-01 | Phase 12 | Complete |
| SENT-02 | Phase 12 | Complete |
| SENT-03 | Phase 12 | Complete |
| SENT-04 | Phase 12 | Complete |
| OPT-01 | Phase 15 | Complete |
| OPT-02 | Phase 15 | Complete |
| OPT-03 | Phase 15 | Complete |
| OPT-04 | Phase 15 | Complete |
| REG-01 | Phase 13 | Complete |
| REG-02 | Phase 13 | Complete |
| REG-03 | Phase 13 | Complete |
| FUND-01 | Phase 13 | Complete |
| FUND-02 | Phase 13 | Complete |
| FUND-03 | Phase 13 | Complete |
| RISK-01 | Phase 14 | Complete |
| RISK-02 | Phase 14 | Complete |
| RISK-03 | Phase 14 | Complete |
| RISK-04 | Phase 14 | Complete |
| ALERT-01 | Phase 16 | Complete |
| ALERT-02 | Phase 16 | Complete |
| ALERT-03 | Phase 16 | Complete |
| ALERT-04 | Phase 16 | Complete |

**Coverage:**
- v2.0 requirements: 32 total
- Mapped to phases: 32
- Unmapped: 0 ✓

---
*Requirements defined: 2026-03-16*
*Last updated: 2026-03-16 after initial definition*
