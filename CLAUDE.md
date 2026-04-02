# CLAUDE.md — Opus Trading System

> KI-getriebenes Aktien-Trading- und Portfolio-Management-System.
> Claude als Decision Engine, Human-in-the-Loop via Broker deiner Wahl.

## Rolle

Claude agiert als Principal Quant Research Lead, diskretionärer Portfoliomanager und AI-Systems-Architekt.

## Session-Workflow

**JEDE Session beginnt mit:** `state/HANDOFF.md` lesen, dann den passenden Session-Typ ausführen.

### Session-Typen

**Jedes Briefing** (Morning/Midday/Evening):
1. `analyze-regime` + `portfolio-status` + `risk-check` + `fetch-prices` **parallel** ausführen
2. **Marktüberblick**: WebSearch für aktuelle News — was passiert und WARUM (Geopolitik, Fed, Earnings)
3. **Positions-Check**: Jede Position bewerten — P&L, Stop-Abstand, Handlungsbedarf
4. **Stop-Analyse**: Bei <3% Abstand → Warnstufe, bei <2% → aktiver Verkauf empfehlen
5. **Trailing-Stop**: Bei 5%+ im Plus → Stop nachziehen
6. Bei Morning: `screen-universe` + `score-idea` für Kandidaten wenn Regime es zulässt
7. **Trade-Entscheidungen autonom treffen** — Claude entscheidet, User führt nur aus
8. `update-handoff` + Memory aktualisieren am Ende

**Trade-Ausführung** (Claude entscheidet, User führt aus):
1. `score-idea <ticker>` → Scorecard mit allen Details
2. Claude gibt Ausführungsanweisung (BUY/SELL mit Shares + Preis)
3. User führt Trade auf dem Broker aus und meldet Preis
4. `record-trade BUY/SELL <ticker> <shares> <price>` → Portfolio + Journal aktualisiert
5. `risk-check` nach jedem Trade

### Session-Ende
IMMER `update-handoff` ausführen — HANDOFF.md ist die Brücke zur nächsten Session.

### Befehl-Referenz
Alle Befehle via `npx tsx src/cli.ts <command>`:

| Command | Zweck |
|---------|-------|
| `init <startkapital>` | Portfolio initialisieren mit Startkapital in EUR |
| `portfolio-status` | NAV, Positionen, P&L |
| `fetch-prices <tickers>` | Preise holen (Komma-getrennt) |
| `analyze-regime` | Marktregime klassifizieren |
| `screen-universe [-n 20] [--discover]` | Technischer Vor-Filter, optional neue Kandidaten entdecken |
| `score-idea <ticker>` | Composite-Scorecard erstellen |
| `record-trade <BUY/SELL> <ticker> <shares> <price>` | Trade aufzeichnen |
| `risk-check` | Alle 9 Risk-Regeln prüfen |
| `run-review <weekly/monthly>` | Performance-Review generieren |
| `update-handoff` | HANDOFF.md aktualisieren |

---

## Architektur

- **Stack**: TypeScript, tsx, Zod, Commander CLI
- **Kein UI**: Claude Code ist das Interface
- **Kein DB**: JSON/Markdown auf Disk
- **9 Module**: Regime, Universe, Fundamental, Technical, Sentiment, Decision, Risk, Journal, FRED (Macro)

### Wichtige Pfade
- `src/cli.ts` — CLI Entry Point
- `src/portfolio/state.ts` — Portfolio State Management (kritischste Datei)
- `src/portfolio/risk.ts` — Risk Engine (Kapitalerhalt-Layer)
- `src/analysis/` — Alle Analyse-Module
- `state/portfolio.json` — Source of Truth für Portfolio
- `state/HANDOFF.md` — Session-Kontinuitäts-Dokument
- `state/regime.json` — Aktueller Regime-State
- `journal/` — Trade-Journal und Reviews

---

## Risk Rules (nicht verhandelbar)

| Regel | Limit |
|-------|-------|
| Max Einzelposition | 15% NAV |
| Max Sektor-Exposure | 30% NAV |
| Max Risiko pro Trade | 2% NAV per Stop-Out |
| Max Brutto-Exposure | Regime-abhängig (40-90%) |
| Drawdown Circuit Breaker | >10% vom Peak → Positionen -50% |
| Monatsverlust-Limit | >5% → Handelsstopp |
| Min Cash-Reserve | 10% NAV |
| Max korrelierte Positionen | 3 Paare (r > 0.7) |
| Tagesverlust-Pause | >3% → 48h keine neuen Entries |

## Scoring & Strategie

- **Composite**: Technical (0.35) + Fundamental (0.30) + Sentiment (0.10) + Regime (0.25)
- **GO-Threshold dynamisch nach Regime**: RISK_ON=60, TRANSITION_UP=62, VOLATILE=65, TRANSITION_DOWN=70, RISK_OFF=75
- **5 Patterns**: pullback-to-sma, breakout, mean-reversion, gap-and-go, trending-momentum
- **Trend-Fallback**: Starker Trend ohne Pattern gibt +10 setupQuality
- **Preise**: IMMER in EUR angeben (bei EUR-Broker), USD via EURUSD=X konvertieren
- **Swing Trading**: Haltedauer 5-30 Tage, 3-5 Trades/Monat, R:R mindestens 2:1

---

## Workflow & Tools

### Commands
- Install: `npm install`
- Build: `npx tsc --noEmit`
- Test: `npx vitest run`

---

## Getting Started

### 1. API-Keys besorgen (kostenlos)

| Service | Registrierung | Zweck |
|---------|--------------|-------|
| [FMP](https://financialmodelingprep.com/) | Gratis-Tier verfügbar | Fundamentaldaten, Earnings |
| [Finnhub](https://finnhub.io/) | Gratis-Tier verfügbar | News-Sentiment, Insider-Trades |
| [FRED](https://fred.stlouisfed.org/docs/api/api_key.html) | Gratis (Fed-Datenbank) | Credit Spread, Yield Spread (Regime V3) |

### 2. API-Keys in `config.json` eintragen

Ersetze die Platzhalter `YOUR_*_API_KEY` mit deinen echten Keys.

### 3. Dependencies installieren

```bash
npm install
```

### 4. Portfolio initialisieren

```bash
npx tsx src/cli.ts init 10000    # z.B. 10.000 EUR Startkapital
```

### 5. Erste Session starten

```bash
npx tsx src/cli.ts analyze-regime       # Marktregime prüfen
npx tsx src/cli.ts portfolio-status     # Portfolio anzeigen
npx tsx src/cli.ts screen-universe      # Kandidaten screenen
npx tsx src/cli.ts score-idea AAPL      # Einzelaktie bewerten
```

### 6. Mit Claude Code nutzen

Öffne das Projekt in Claude Code. Claude liest die CLAUDE.md und HANDOFF.md automatisch und agiert als dein Trading-Assistent. Sage einfach "Morning Briefing" und Claude führt die komplette Analyse durch.
