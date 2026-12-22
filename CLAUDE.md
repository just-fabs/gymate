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

Dexie.js schema (v2, adds `[week+day]` compound index) with three tables:
- `exercises` — lift definitions; 22+5 exercises seeded. Key fields: `id`, `type` (`main`/`variation`/`accessory`), `trainingMax`, `intensity`, `repsPerSet`, `setGoal`, `lastSetRIRTarget`, `dayAssignment` (array of day numbers for SBS), `order`, `rounding`, `muscleGroup` + `isSwapOption` (accessories), `swapGroup` (main/variation lift families: `squat`/`bench`/`deadlift`/`press`/`pull`). **PPL:** `pplDays`/`pplOrder` belegen eine Übung zusätzlich im PPL-Zyklus (1=Push/2=Pull/3=Legs + Position); fehlt `pplDays` = kein fester PPL-Slot. Shared IDs → TM, e1RM-Rekorde & History automatisch zwischen SBS und PPL geteilt. Neue PPL-Homegym-Übungen: dips, pull_ups, incline_db_press, bulgarian_split_squat, wadenheben.
- `workoutLogs` — session records. Key fields: `week`, `day`, `date`, `completed`, `startedAt`, `endedAt`, `pausedAt`, `totalPausedMs`, `program` (which cycle this log belongs to, default 'sbs'), `exercises` (array of per-exercise logs with `exerciseId`, `weight`, `setsCompleted`, `rirOnLastSet`, `manuallyClosed`, `prevTrainingMax`, `newTrainingMax`)
- `appState` — key-value store. Keys: `currentWeek`, `currentDay`, `frequency`, `program` ('sbs'|'ppl'), `previousFrequency` (saved before switching to ppl, restored on return), `barbellWeight`, `plateCounts`, `deloadSuggestions`, `pauseTimerEnabled`, `pauseTimerDurations`, `lastSelections` (per-day exercise swap choices), `bodyData` (weightKg/heightCm/age/sex for calorie estimate), `weightLog` (array of {date, weightKg}, appended via weekly prompt in WorkoutSummary), `liftGoals` ({exerciseId: target e1RM kg} for main lifts), `autoBackupEnabled`, `lastBackupAt`

`calcWeight(trainingMax, intensity, rounding)` computes working weight from TM × intensity, rounded to nearest `rounding` increment.

`initDB()` seeds on first run and also runs migration-like patches on subsequent runs (adds missing exercises, backfills `muscleGroup`/`isSwapOption` on accessories, adds new appState keys).

Reactive DB access throughout uses `useLiveQuery` from `dexie-react-hooks`.

### Business Logic (`src/logic/`)

- **`autoregulation.js`** — Core session lifecycle. `calculateNewTrainingMax()` adjusts TM per the SBS algorithm (see table below); accessories never decrease TM. `completeWorkout()` updates TMs (storing `prevTrainingMax`/`newTrainingMax` on each exercise log), marks log complete, and advances week/day via `nextSlot(day, week, frequency)`. `getSwapCandidates()`/`getDaySlots(all, day, program)` power the exercise-swap system (PPL via `pplDays`/`pplOrder`, default 'sbs'); `createActiveLogWithSelections(week, day, selections, program)` builds the log and returns `null` if a day has no exercises. Also exports: `findActiveLog`, `skipWorkout`, `forceCompleteWorkout`, `checkDeloadSuggestions`, `applyDeload`.
- **`program.js`** — PPL/SBS programme constants + `dayName(day, program)` (sbs→Tag A/B/C, ppl→Push/Pull/Legs). Single source for day labels across Dashboard/Workout/History/Fortschritt.
- **`warmup.js`** — Generates 5 warm-up sets (bar only → 50% → 80% → 90% → 110% of working weight) with plate calculations per set.
- **`plateCalculator.js`** — Greedy algorithm distributing weight across available plates per side. Exports `PLATE_SIZES`, `PLATE_COLORS`, `DEFAULT_PLATE_COUNTS`, `calcPlatesPerSide`, `platesToList`.
- **`e1rm.js`** — Estimated 1RM (Epley incl. RIR). `sessionE1RM()` per log entry, `collectPRs()` finds new records in a session, `countPRs()` totals record events, `strengthGainPct()` averages main-lift e1RM growth for the summary screen.
- **`calories.js`** — Calorie estimate per session: `calcBMR()` (Mifflin-St Jeor from `appState['bodyData']`: weightKg/heightCm/age/sex) and `calcWorkoutCalories()` (MET 5.0 × BMR/24 × active hours). Shown only in WorkoutSummary.
- **`backup.js`** — `exportBackup()` (JSON download of all tables, stamps `appState['lastBackupAt']`), `daysSince()`, `backupOverdue()` (never backed up or >7 days, with ≥1 completed log). Used by Einstellungen (manual + auto toggle), Dashboard banner, and WorkoutSummary (auto-backup on "Fertig" when `autoBackupEnabled`). **`restoreLocalBackup()` uses `bulkPut`** (not `bulkAdd`) so existing appState keys are replaced without a `ConstraintError`.
- **`rehabPhaseUi.js`** (Reha Inkrement C2) — Anzeige-Logik für Phasen-Screen (`RehabPhase.jsx`: Kriterien-Zeilen, Weiter gesperrt/aktiv, Zurück, Toast „Rückgängig“ 8 s, Seite), „Reha beenden → Erhalt“ (`EndRehabSheet` in `RehabSwitch.jsx`, Standard: Erhaltungsblock an) und Zeilen der Karte „Reha heute“ (Belastungsblock wartet/fällig, Erhaltungsblock-Info). Phasen-Zeile liegt unter dem Start-Knopf (Falz, UX B3). 
- **`rehabLoadRun.js`** (Reha Inkrement C3) — Zustand des Belastungs- und Erhaltungsblocks: Haken/Satz-Kreise, Gewicht (`stepWeight`), `buildLoadRun()` (Log-Eintrag `block: 'load'|'maintenance'`, `null` ohne erledigten Satz), `once()` als Doppeltipp-Schutz beim Speichern. UI: `LoadBlock.jsx` (Container, Screen 14 + Schmerzwert + Ergebnis), `LoadBlockView.jsx` (reine Ansicht, `WeightField`, `CheckCircle`), `MaintenanceBlock.jsx` (vor der ersten Übung von GK A/B in `Workout.jsx`, Ausgang je Einheit in `appState['maintenanceByLog']`). Wochenpunkte/Serie liegen ab Phase 2 unter dem Start-Knopf (`RehabWeekRow`, Falz).
- **`rehabCheck.js` / `rehabCheckUi.js` / `RehabCheck.jsx`** (Reha Inkrement C4) — Startseite: `useRehabCheck()` liefert entweder das Rückstufungs-Banner „Eine Stufe zurück?“ (`rehabSuggestion`, geht vor) oder die Morgenabfrage (`morningPoll`) — nie beides; die Schmerzregel-Zeile entfällt, solange eines von beiden steht. Nichts ändert sich ohne Tipp: `applySuggestion` (Doppeltipp-Sperre `inflight` + „schon bearbeitet“-Prüfung) schreibt Last −10 % (`rehab.loadReductions`, gilt bis Phasenwechsel oder „Aufheben“ im Phasen-Screen; im Training als Hinweis an der Übung über `rehabReducedBy`) bzw. Phase −1; danach Toast. `GkPainCard` in `WorkoutSummary` erfasst „Schmerz beim Training“ (0–10, optional Übung) für Reha-GK-Einheiten über `recordGkPain`.
- **`equipment.js`** — `formatWeight(exercise, weight)` is the single formatter (handles `dumbbell` → "X kg/Hantel"; `bodyweight` → "Körpergewicht" / "KG + X kg"). Reuse it in UI components — do not roll a local `fmtWeight`.

### Navigation & Screens

`App.jsx` manages screen state via a `screen` string. `BottomNav.jsx` drives the 4-tab layout (Start, Training, Fortschritt, Einstellungen). Navigation between screens passes `onNavigate` callback.

Screens in `src/screens/`:
- `Dashboard` — workout preview, one-tap start (remembers last exercise selection via `lastSelections`), collapsed "Übungen anpassen" swap section, deload banner
- `Workout` — active session; workout timer, ⋯-menu (pause/resume, leave, force-complete, skip, discard), SetDashboard, per-exercise WorkoutCards. On completion renders `WorkoutSummary`.
- `Fortschritt` — merged history + progress: stats (sessions, PRs), `HistoryView` (calendar/list), lift charts, RIR overview
- `Einstellungen` — settings: frequency, barbell/plates config, pause timer durations, TM editing, JSON export/import, reset

### Key Components (`src/components/`)

- **`Icons.jsx`** — inline SVG icon set (no emoji in UI).
- **`ProgramSwitch.jsx`** — two-button SBS/PPL segment control (used in Einstellungen only; the Dashboard shows the program label but no switch).
- **`SetDashboard.jsx`** — fixed panel at top of workout screen: current set, `BarbellView` plate visualization, "Satz erledigt" button, compact pause timer with presets (vibrates on completion). Auto-expands when RIR entry is pending; shows complete button when all exercises are logged.
- **`BarbellView.jsx`** — barbell plate visualization, shared by SetDashboard and WorkoutCard.
- **`WorkoutCard.jsx`** — Per-exercise detail: sets/RIR steppers, warm-up tracker, plate calculator, manual-close, notes. Compact status row when not active.
- **`WorkoutSummary.jsx`** — post-workout screen: TM changes per exercise, e1RM record badges, calorie estimate, strength gain since first session, lift-goal progress bars (with weeks-to-goal projection via `weeklyE1RMGain`), weekly body-weight prompt (>7 days since last `weightLog` entry), auto-backup on "Fertig".
- **`WorkoutCard.jsx` "Letztes Mal" line** — active card shows the most recent completed log entry for that exercise (weight, sets, RIR, note), computed in Workout.jsx (`lastByExercise`).
- **`HistoryView.jsx`** — completed-session history as month calendar (day badges A/B/C) or list, with detail + delete.
- **`CardioWarmup.jsx`** — cardio warm-up timer shown at top of exercise list.
- **`ExerciseGuide.jsx`** — Bottom-sheet opened via the ⓘ button on `WorkoutCard`'s header: target muscles (`AnatomyFigure`), an animated movement loop (`MovementLoop`), a "Auf YouTube ansehen" search link (pre-filtered to <4 min videos), step-by-step execution cues, form tips, and a click-to-load YouTube embed (`youtube-nocookie.com`, not auto-loaded to avoid unwanted network/data use).
- **`AnatomyFigure.jsx`** — stilized SVG body (front + back view); colors primary muscles red and secondary muscles amber based on the region lists in `data/exerciseGuides.js`.
- **`MovementLoop.jsx`** — stateless SVG animation library, one component per movement pattern (`squat`, `hinge`, `bench`, `press`, `row`, `bentraise`, `pulldown`, `pullup`, `dip`, `curl`, `pushdown`, `ohext`, `raise`, `calfraise`, `facepull`, `crunch`, `legraise`). Each exercise maps to one pattern in `data/exerciseGuides.js`; `exerciseGuides.test.js` asserts every `pattern` exists in `PATTERN_NAMES`.

`src/data/exerciseGuides.js` holds the guide content for all 27 exercises (target muscles, movement pattern, steps, tips, curated `videoId`, search query) plus `youtubeSearchUrl()`. `App.jsx` has a dev-only pattern preview at `/?debug=patterns` (gated behind `import.meta.env.DEV`, tree-shaken out of production builds). The 5 PPL-only exercises use existing `MovementLoop` patterns — no new SVG components.

### Exercise Swap System

Every exercise is swappable before starting a session. Accessories swap within their `muscleGroup`; main/variation lifts swap within their `swapGroup` lift family. Swapped-in exercises use their own TM/intensity/rep scheme but keep the slot's position. The Dashboard persists choices per day in `appState['lastSelections']` so starting is one tap.

### Warm-up Auto-Completion

Warm-up checkboxes live only in Workout.jsx state (never persisted, never in stats). As soon as an exercise has ≥1 working set logged, all its warm-up sets are auto-marked done so the set guidance and RIR flow can't get stuck. Accessory exercises get no warm-up sets at all (no entry in `warmupSetsMap`) — set guidance starts directly with working sets.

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

### UI Conventions (Design „Lifeboard“)

Always dark, near-black background with a faint green shimmer (`body::before` in `src/index.css`), thin borders instead of filled areas, one accent (emerald). Tokens live in `tailwind.config.js` — never hard-code hex values in components (exceptions: `chartTheme.js`, `BarbellView`, `AnatomyFigure`, `MovementLoop`).

- **Colors carry meaning:** `primary`/`positive` green = ok, `warning` amber = attention, `negative` rose = problem. Status is never color-only — always add a word or number. `muted`/`faint`/`hint` = text levels; `rule` (divider) < `edge` (card border) < `control` (buttons, inputs). `surface`, `inner`, `raised` are translucent — overlays, menus and toasts must use the opaque `bg-sheet`.
- **Classes in `src/index.css`:** `.card`, `.card-title` (17 px + green icon), `.btn-primary` (gradient + glow, one per view), `.btn-fill` (confirm, tinted, no glow), `.btn-secondary`, `.btn-danger`, `.sel` (selected option), `.field` (inputs), `.pill` + `.pill-ok/-warn/-bad`, `.bar-track`/`.bar-fill`, `.stepper-btn`, `.label-sm`, `.value-lg`, `.num` (tabular digits).
- **Glow only** on logo, active tab, `.btn-primary`. No drop shadows.
- **Sizes:** font sizes are fixed px (`text-xs` 13, `text-sm` 14, `text-base` 15, `text-lg` 17), nothing below 12 px. Tap targets ≥ 44 px. Radii: card 16, tile 14, inner card 12, buttons/fields 10 (`rounded-ctl`).
- **Font:** Inter is bundled (`@fontsource-variable/inter`, `@font-face` in `src/index.css`). Never load fonts or styles from other hosts — the CSP in `netlify.toml` blocks them.
- **Motion:** only `transition-colors` (.15s) and bar fill (.4s); off under `prefers-reduced-motion`.
- **Layout:** breakpoint `wide` (≥ 897 px) = two columns, max 1232 px, tabs on top via `PageHeader.jsx`; below that one column, 2×2 tiles (`StatTile.jsx`) and `BottomNav`. `Dashboard` renders its start button twice (header on `wide`, below the summary on mobile), one always hidden. Focus screens (Workout, RehabPhase, LoadBlock) stay 640 px wide without tabs.
- Charts share `components/chartTheme.js`.

### PWA Setup

Service Worker registered in `src/main.jsx` loading `/sw.js`. Caching strategy: **network-first for navigations** (deploys arrive immediately, offline falls back to cached shell), cache-first only for hashed `/assets/` files and shell files. When changing the SW, bump `CACHE_NAME`. Manifest at `public/manifest.json`. To install as Android PWA: build → host `dist/` → open in Chrome → "Add to Home screen".
