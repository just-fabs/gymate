# SBS Linear Progression PWA

Fabian Schmidts persönlicher Trainings-Tracker basierend auf dem **Stronger By Science (SBS) Linear Progression** Programm.

## Quick Start

```bash
# 1. Abhängigkeiten installieren
npm install

# 2. Dev-Server starten
npm run dev
# → http://localhost:5173

# 3. Produktions-Build
npm run build
# → dist/ Ordner → In Chrome öffnen → "Zum Startbildschirm" hinzufügen
```

## Projektstruktur

```
sbs-pwa/
├── public/
│   ├── manifest.json        ← PWA-Manifest
│   ├── icon-192.png         ← App-Icon (ersetzen!)
│   └── icon-512.png         ← App-Icon (ersetzen!)
├── src/
│   ├── components/
│   │   ├── BottomNav.jsx    ← Navigation unten
│   │   └── WorkoutCard.jsx  ← Übungskarte mit Stepper
│   ├── db/
│   │   └── database.js      ← Dexie.js Schema + Seed-Daten (Woche 6)
│   ├── logic/
│   │   └── autoregulation.js ← SBS Algorithmus (TM-Anpassung)
│   ├── screens/
│   │   ├── Dashboard.jsx    ← Home + heutige Einheit
│   │   ├── Workout.jsx      ← Aktives Training
│   │   ├── Verlauf.jsx      ← Trainingshistorie
│   │   ├── Fortschritt.jsx  ← Charts + TM-Verlauf
│   │   └── Einstellungen.jsx ← TMs, Frequenz, Backup
│   ├── App.jsx
│   ├── main.jsx
│   └── index.css
├── index.html
├── vite.config.js
├── tailwind.config.js
└── package.json
```

## Als PWA auf Android installieren

1. `npm run build` ausführen
2. `dist/` Ordner auf einem Webserver hosten (z.B. mit `npx serve dist`)
3. In Chrome auf Android öffnen
4. Menü → "Zum Startbildschirm hinzufügen"

## Autoregulations-Logik

| Situation | TM-Anpassung |
|-----------|-------------|
| 2+ Sätze unter Ziel | −5% |
| 1 Satz unter Ziel ODER RIR unter Ziel | −2% |
| Satzziel + RIR genau auf Ziel | ±0% |
| RIR 1 über Ziel | +1% |
| RIR 2 über Ziel | +2% |
| RIR 3+ über Ziel | +3% |

## Initialer Datensatz

App startet mit **Woche 6** (Stand Februar 2026):
- Squat: TM 50 kg → 52.5 kg Arbeitsgewicht
- Bench Press: TM 50 kg → 52.5 kg
- Deadlift: TM 60 kg → 65 kg
- Push Press: TM 25 kg → 27.5 kg
