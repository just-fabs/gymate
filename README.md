# Gymate
 
Gymate ist ein Trainings-Tracker fürs Krafttraining, gebaut als Web-App (PWA) fürs Handy. Er plant jede Einheit, rechnet Arbeitsgewichte und Hantelscheiben aus und passt die Trainingsmaxima nach jedem Training automatisch an.
 
Alle Daten bleiben auf dem Gerät (IndexedDB im Browser). Es gibt kein Backend und kein Konto. Nach dem ersten Laden funktioniert die App auch offline.
 
## Inhalt
 
- [Funktionen](#funktionen)
- [Screenshots](#screenshots)
- [Voraussetzungen](#voraussetzungen)
- [Schnellstart](#schnellstart)
- [Auf dem Handy installieren](#auf-dem-handy-installieren)
- [Autoregulation](#autoregulation)
- [Reha-Modus](#reha-modus)
- [Projektstruktur](#projektstruktur)
- [Entwicklung](#entwicklung)
 
## Funktionen
 
**Programme**
 
- **SBS Linear Progression** (Stronger By Science), 3 bis 6 Tage pro Woche
- **Push / Pull / Legs**
- **Ganzkörper** mit zwei Tagen (A/B)
 
Alle drei teilen sich die Übungen. Trainingsmaxima, Rekorde und Verlauf gelten deshalb programmübergreifend.
 
**Im Training**
 
- Arbeitsgewicht aus Trainingsmaximum × Intensität, auf die nutzbare Gewichtsstufe gerundet
- Hantelscheibenrechner mit Grafik der Stange, passend zu den eigenen Scheiben
- Aufwärmsätze (leere Stange, 50 %, 80 %, 90 %, 110 % des Arbeitsgewichts) mit Scheibenbelegung
- Satz- und RIR-Erfassung, Pausentimer mit Vibration, Cardio-Aufwärmtimer
- Übungen vor dem Start tauschen, innerhalb derselben Muskelgruppe oder Übungsfamilie. Die Auswahl merkt sich die App pro Tag.
- Anleitung zu jeder Übung: Zielmuskeln auf einer Körpergrafik, animierte Bewegung, Ausführung, Tipps und ein YouTube-Video, das erst auf Tippen lädt
- Einheit pausieren, überspringen oder vorzeitig abschließen
- Einheiten nachträglich eintragen, wenn das Handy im Gym nicht dabei war
 
**Nach dem Training**
 
- Zusammenfassung mit neuen Trainingsmaxima, Rekorden (geschätztes 1RM), Kalorienschätzung und Fortschritt zu eigenen Zielen
- Deload-Vorschlag, wenn ein Hauptlift dreimal in Folge zurückgestuft wurde
- Verlauf als Kalender oder Liste, Diagramme pro Übung
 
**Daten**
 
- Backup als JSON-Datei exportieren und wieder einspielen
- Hinweis, wenn das letzte Backup älter als 7 Tage ist; auf Wunsch automatisches Backup nach jeder Einheit
 
## Screenshots
 
### Trainingscockpit

<img width="365" height="815" alt="image" src="https://github.com/user-attachments/assets/e3368978-e313-4b70-9da0-b4242449d8df" />

 
### Einstellungen für Hantelscheibenrechner und Ersatzübungen
 
<img width="358" height="814" alt="image" src="https://github.com/user-attachments/assets/3050825a-b0fb-4d08-b155-bbbf9973bff1" />

<img width="358" height="814" alt="image" src="https://github.com/user-attachments/assets/4a2433f6-1da4-4de2-b6a9-81033b1a2334" />
 
### Fortschrittstracker
 
<img width="365" height="815" alt="image" src="https://github.com/user-attachments/assets/ebc6e1a6-fd8d-415c-ac96-bb45ef6b6ff0" />

 
## Voraussetzungen
 
- Node.js 20.19 oder neuer bzw. 22.12 oder neuer (Vorgabe von Vite)
- npm
 
## Schnellstart
 
```bash
# 1. Abhängigkeiten installieren
npm install
 
# 2. Dev-Server starten
npm run dev
# → http://localhost:5173
 
# 3. Tests ausführen
npm test
 
# 4. Produktions-Build
npm run build
# → Ergebnis im Ordner dist/
```
 
`npm run preview` zeigt den fertigen Build lokal an.
 
## Auf dem Handy installieren
 
Die App läuft als PWA. Ein Service Worker hält sie offline verfügbar.
 
1. `npm run build` ausführen.
2. Den Ordner `dist/` auf einem Webserver bereitstellen, z. B. per Netlify (Konfiguration liegt in `netlify.toml`) oder lokal mit `npx serve dist`.
3. Die Adresse in Chrome auf dem Android-Handy öffnen.
4. Menü (drei Punkte oben rechts) → **Zum Startbildschirm hinzufügen**.
 
Nach der Installation gibt es per langem Druck auf das App-Symbol den Kurzbefehl **Reha heute**, sofern der Reha-Modus aktiv ist.
 
## Autoregulation
 
Nach jeder Einheit passt Gymate das Trainingsmaximum (TM) jeder Übung an, gemessen am Satzziel und am RIR (Wiederholungen in Reserve) im letzten Satz.
 
**Haupt- und Variationsübungen:**
 
| Situation | TM-Anpassung |
|---|---|
| 2 oder mehr Sätze unter Ziel | −5 % |
| 1 Satz unter Ziel oder RIR unter Ziel | −2 % |
| Satzziel erreicht, RIR genau auf Ziel | ±0 % |
| RIR 1 über Ziel | +1 % |
| RIR 2 über Ziel | +2 % |
| RIR 3 oder mehr über Ziel | +3 % |
 
**Zusatzübungen:** +2,5 kg bei RIR 2 oder mehr über Ziel, +1,25 kg bei RIR 1 über Ziel. Sie werden nie zurückgestuft.
 
## Reha-Modus
 
Für das Training mit Beschwerden lässt sich ein Reha-Modus zuschalten. Er läuft im Ganzkörper-Programm. Hinterlegt sind Protokolle für:
 
- Unterer Rücken
- Nackenversteifung
- Bizepssehne (lange Sehne)
- Infraspinatus
- Ellenbogen (Tennisarm)
 
Jedes Protokoll hat 3 bis 4 Phasen. Pro Phase legt es fest:
 
- welche Übungen gesperrt oder ersetzt sind
- mit welcher Last und welchem RIR die übrigen laufen
- welche Kriterien für den Wechsel in die nächste Phase gelten
 
Dazu kommen ein täglicher Kurzblock mit geführtem Player, Belastungs- und Erhaltungsblöcke sowie eine Schmerzabfrage (0–10). Steigt der Schmerz, schlägt die App vor, eine Stufe zurückzugehen. Ohne Bestätigung ändert sich nichts.
 
Während der Reha bleiben die Trainingsmaxima eingefroren. Beim Wiedereinstieg steigt die Last schrittweise von einem Prozentsatz des eingefrorenen Werts zurück auf 100 %.
 
Die Protokolle sind reine Daten in `src/data/rehabProtocols.js` und `src/data/rehabTherapies.js`. Weichen Ärztin, Arzt oder Physiotherapie davon ab, werden die Werte dort geändert. Einen Editor in der App gibt es nicht.
 
> Gymate ersetzt keine ärztliche oder physiotherapeutische Behandlung. Die Protokolle sollten mit der behandelnden Fachperson abgestimmt sein.
 
## Projektstruktur
 
```
gymate/
├── public/
│   ├── manifest.json       ← PWA-Manifest inkl. Kurzbefehl „Reha heute“
│   ├── sw.js               ← Service Worker (Offline-Cache)
│   └── icon-*.png          ← App-Symbole
├── scripts/
│   ├── sync-sw-version.mjs ← koppelt den Cache-Namen im Service Worker an die Version
│   └── reha-*.mjs          ← Screenshots und Layout-Messungen der Reha-Oberflächen
├── src/
│   ├── screens/            ← Start, Training, Fortschritt, Einstellungen
│   ├── components/         ← UI-Bausteine (Stange, Pausentimer, Übungsanleitung, Reha-Ansichten …)
│   ├── logic/              ← Fachlogik ohne UI (Autoregulation, Aufwärmen, Scheiben, 1RM, Backup, Reha)
│   │   └── __tests__/      ← Tests (Vitest)
│   ├── data/               ← Übungsanleitungen und Reha-Protokolle
│   ├── db/database.js      ← Datenbankschema (Dexie.js), Startdaten und Migrationen
│   ├── App.jsx
│   ├── main.jsx
│   └── index.css
├── netlify.toml            ← Build und Sicherheits-Header für Netlify
├── CLAUDE.md               ← ausführliche Architekturnotizen
└── package.json
```
 
Technik: React 18, Vite, Dexie.js (IndexedDB), Tailwind CSS, Chart.js, Vitest.
 
## Entwicklung
 
### Tests
 
```bash
npm test
```
 
Die Tests laufen mit Vitest und einer simulierten IndexedDB (`fake-indexeddb`), ohne Browser.
 
### Release
 
```bash
npm run release
```
 
Das Skript:
 
1. führt die Tests aus,
2. erhöht die Minor-Version in `package.json` und legt einen Git-Commit mit Tag an,
3. baut die App.
 
Der Cache-Name im Service Worker folgt automatisch der Version. Installierte Apps laden so nach einem Deploy die neue Fassung.
 
### Reha-Oberflächen prüfen
 
Die Skripte in `scripts/reha-*.mjs` erzeugen Screenshots der Reha-Ansichten und prüfen, ob „Training starten“ ohne Scrollen sichtbar bleibt. Sie brauchen Node.js 22 oder neuer, einen laufenden Dev-Server und einen headless Chrome:
 
```bash
npx vite --port 4174 --strictPort
# in einem zweiten Terminal:
CHROME=/pfad/zu/chrome node scripts/reha-falz.mjs
```
 
Ohne `CHROME` nutzen die Skripte einen fest eingetragenen Pfad aus der eigenen Entwicklungsumgebung.
 
