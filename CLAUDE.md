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

This is a **mobile-first PWA** for tracking the Stronger By Science (SBS) Linear Progression strength training program. It runs fully offline using local IndexedDB storage. The UI is in **German**.

**Stack:** React 18 + Vite, Dexie.js (IndexedDB), Tailwind CSS, Chart.js

### Data Layer (`src/db/database.js`)

Dexie.js schema with three tables:
- `exercises` — lift definitions; 22 exercises seeded. Key fields: `id`, `type` (`main`/`variation`/`accessory`), `trainingMax`, `intensity`, `repsPerSet`, `setGoal`, `lastSetRIRTarget`, `dayAssignment` (array of day numbers), `order`, `rounding`, `muscleGroup` (accessories), `isSwapOption` (accessories)
- `workoutLogs` — session records. Key fields: `week`, `day`, `date`, `completed`, `startedAt`, `endedAt`, `pausedAt`, `totalPausedMs`, `exercises` (array of per-exercise logs with `exerciseId`, `weight`, `setsCompleted`, `rirOnLastSet`, `manuallyClosed`, `newTrainingMax`)
- `appState` — key-value store. Keys: `currentWeek`, `currentDay`, `frequency`, `barbellWeight`, `plateCounts`, `deloadSuggestions`, `pauseTimerEnabled`, `pauseTimerDurations`

`calcWeight(trainingMax, intensity, rounding)` computes working weight from TM × intensity, rounded to nearest `rounding` increment.

`initDB()` seeds on first run and also runs migration-like patches on subsequent runs (adds missing exercises, backfills `muscleGroup`/`isSwapOption` on accessories, adds new appState keys).

Reactive DB access throughout uses `useLiveQuery` from `dexie-react-hooks`.

### Business Logic (`src/logic/`)

- **`autoregulation.js`** — Core session lifecycle. `calculateNewTrainingMax()` adjusts TM per the SBS algorithm (see table below); accessories never decrease TM. `completeWorkout()` updates TMs, marks log complete, and advances week/day. Also exports: `getOrCreateActiveLog`, `createActiveLogWithSelections`, `findActiveLog`, `skipWorkout`, `forceCompleteWorkout`, `checkDeloadSuggestions`, `applyDeload`.
- **`warmup.js`** — Generates 5 warm-up sets (bar only → 50% → 80% → 90% → 110% of working weight) with plate calculations per set.
- **`plateCalculator.js`** — Greedy algorithm distributing weight across available plates per side. Exports `PLATE_SIZES`, `PLATE_COLORS`, `DEFAULT_PLATE_COUNTS`, `calcPlatesPerSide`, `platesToList`.

### Navigation & Screens

`App.jsx` manages screen state via a `screen` string. `BottomNav.jsx` drives the 5-tab layout. Navigation between screens passes `onNavigate` callback.

Screens in `src/screens/`:
- `Dashboard` — workout preview, accessory selection (per muscle-group swap slots), deload banner, start/continue button
- `Workout` — active session; manages workout timer, pause/resume, PauseTimer, StickyBar, per-exercise WorkoutCards
- `Verlauf` — history of completed sessions
- `Fortschritt` — progress charts
- `Einstellungen` — settings: frequency, barbell/plates config, pause timer durations, TM editing, JSON export/import, reset

### Key Components (`src/components/`)

- **`WorkoutCard.jsx`** — Main per-exercise interaction: sets/RIR steppers, expandable warm-up tracker with checkboxes, barbell plate visualizer, manual-close button (flags `manuallyClosed` in log), notes field. Collapsed view when not active.
- **`StickyBar.jsx`** — Pinned bar at top of workout screen showing the next set to perform ("Satz erledigt" button). Auto-expands when RIR entry is needed. Mirrors pause timer state from Workout.jsx.
- **`PauseTimer.jsx`** — Controlled component; all state lives in `Workout.jsx` (lifted up). Triggers vibration on completion. Presets are the three `pauseDurations` values.
- **`CardioWarmup.jsx`** — Static cardio warm-up reminder shown at top of exercise list.

### Accessory Exercise System

Each accessory has a `muscleGroup` (e.g. `triceps`, `biceps`, `core`). Some are marked `isSwapOption: true` — these don't appear as fixed slots but are selectable alternatives. On the Dashboard, users pick one accessory per slot before starting; `createActiveLogWithSelections()` resolves the selection into the log.

### Workout Pause/Resume

`workoutLogs` tracks pause time via `pausedAt` (timestamp when paused) and `totalPausedMs` (accumulated). The elapsed workout timer in `Workout.jsx` subtracts this from wall-clock time. Pause state persists across navigation — the Dashboard detects an existing active log and resumes it.

### Deload Detection

`checkDeloadSuggestions()` (called after every `completeWorkout`) checks if any main lift has had 3 consecutive TM decreases. Suggestions stored in `appState['deloadSuggestions']` are shown as a banner on Dashboard.

### Autoregulation Table (main/variation lifts only)

| Situation | TM Adjustment |
|---|---|
| 2+ sets under target | −5% |
| 1 set under target OR RIR under target | −2% |
| Set goal + RIR exactly on target | ±0% |
| RIR 1 over target | +1% |
| RIR 2 over target | +2% |
| RIR 3+ over target | +3% |

Accessories: TM increases +2.5 kg (RIR 2+ over target) or +1.25 kg (RIR 1 over) and never decreases.

### UI Conventions

CSS utility classes defined in `src/index.css` (used everywhere): `.screen`, `.screen-content`, `.card`, `.btn-primary`, `.btn-secondary`, `.stepper-btn`, `.label-sm`, `.value-lg`, `.badge-main`, `.badge-variation`, `.badge-accessory`. Tailwind custom colors: `primary`, `primary-dark`, `surface-2`, `surface-3`.

### PWA Setup

Service Worker registered in `src/main.jsx` loading `/sw.js`. Manifest at `public/manifest.json`. To install as Android PWA: build → host `dist/` → open in Chrome → "Add to Home screen".
