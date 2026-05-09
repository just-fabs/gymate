# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # Start dev server at http://localhost:5173
npm run build     # Production build to dist/
npm run preview   # Preview production build locally
```

No lint or test commands are configured.

## Architecture

This is a **mobile-first PWA** for tracking the Stronger By Science (SBS) Linear Progression strength training program. It runs fully offline using local IndexedDB storage.

**Stack:** React 18 + Vite, Dexie.js (IndexedDB), Tailwind CSS, Chart.js

### Data Layer (`src/db/database.js`)

Dexie.js schema with three tables:
- `exercises` — lift definitions with Training Max (TM) values; 18 exercises pre-seeded
- `workoutLogs` — completed/pending sessions with per-exercise logs (sets, RIR, notes)
- `appState` — key-value store for frequency, currentWeek/Day, barbell weight, plate counts

`calcWeight(exercise, intensity)` computes working weight from TM × intensity.

### Business Logic (`src/logic/`)

- **`autoregulation.js`** — Core SBS algorithm. `calculateNewTrainingMax()` adjusts TM −5% to +3% based on sets completed vs. target and RIR vs. target. `completeWorkout()` finalizes the session, updates all TMs, and advances the week/day counter.
- **`warmup.js`** — Generates 5 standardized warm-up sets (bar only → 50% → 80% → 90% → 110% of working weight).
- **`plateCalculator.js`** — Greedy algorithm to distribute weight across available plates per side. Defines plate colors for barbell visualization.

### Navigation & Screens

`App.jsx` manages screen navigation via a `currentScreen` state string. `BottomNav.jsx` drives the 5-tab layout (Home, Workout, History, Progress, Settings).

Screens in `src/screens/`: `Dashboard`, `Workout`, `Verlauf` (history), `Fortschritt` (progress charts), `Einstellungen` (settings).

### Key Component: `WorkoutCard.jsx`

The main interaction surface during active workouts. Features exclusive active-card behavior (only one card expanded at a time), stepper inputs for sets/RIR, expandable warm-up tracker, barbell plate visualization, and notes field.

### Autoregulation Table

| Situation | TM Adjustment |
|---|---|
| 2+ sets under target | −5% |
| 1 set under target OR RIR under target | −2% |
| Set goal + RIR exactly on target | ±0% |
| RIR 1 over target | +1% |
| RIR 2 over target | +2% |
| RIR 3+ over target | +3% |

### PWA Setup

Service Worker registered in `src/main.jsx` loading `/sw.js`. Manifest at `public/manifest.json`. To install as Android PWA: build → host `dist/` → open in Chrome → "Add to Home screen".
