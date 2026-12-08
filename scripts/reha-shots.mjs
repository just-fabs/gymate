// Ist-Bilder für Reha C (412 × 844, 2×) + Tipphöhen-Messung. Aufruf: node scripts/reha-shots.mjs [name …]
// Ohne Namen laufen alle Szenarien. Ausgabe: $OUT (Standard ./shots-out) und $OUT/measure.json mit Rohwerten.
// Voraussetzung: Vite-Dev-Server auf $BASE_URL (Standard http://127.0.0.1:4174).
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { launch, boot, rehabSeed, BASE, sleep } from './reha-visual-lib.mjs'

const OUT = process.env.OUT ?? 'shots-out'
mkdirSync(OUT, { recursive: true })
const measure = {}

const fresh = async (b, opts, extra = '') => {
  await b.goto('about:blank')
  await b.goto(`${BASE}/`)
  await b.eval(`new Promise(r => { const q = indexedDB.deleteDatabase('SBSLinearProgression'); q.onsuccess = q.onerror = q.onblocked = () => r() })`)
  await boot(b, rehabSeed({ ...opts, extra }))
}
const snap = async (b, name) => { await sleep(500); await b.shot(`${OUT}/${name}.png`); console.log('Bild', name) }
const sizes = (b, selFn) => b.eval(`(() => [...(${selFn})].map(e => { const r = e.getBoundingClientRect(); return { text: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 40), h: +r.height.toFixed(2), w: +r.width.toFixed(2) } }))()`)
// Der Scroll-Container ist je nach Screen `window` oder `.screen`: alles Scrollbare bewegen
const scrollTo = (b, y) => b.eval(`(() => { const to = ${y === 'end' ? "e => e.scrollHeight" : `() => ${y}`}; window.scrollTo(0, to(document.documentElement)); for (const e of document.querySelectorAll('*')) if (e.scrollHeight > e.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(e).overflowY)) e.scrollTop = to(e) })()`)
const top = b => scrollTo(b, 0)

// GK-Einheit von gestern (für Morgenabfrage und Schmerz-Banner)
const gkLog = ({ phase = 1, pain = null, exerciseId = 'squat', hoursAgo = 20 } = {}) => `
  await db.workoutLogs.add({ week: 17, day: 1, date: new Date(now - ${hoursAgo} * H).toISOString().slice(0, 10), completed: true, program: 'gk',
    startedAt: now - ${hoursAgo + 1} * H, endedAt: now - ${hoursAgo} * H, rehab: { protocol: 'biceps_lhb', phase: ${phase} },
    exercises: [{ exerciseId: 'squat', weight: 45, setsCompleted: 3, rirOnLastSet: 2 }, { exerciseId: 'bench_press', weight: 30, setsCompleted: 3, rirOnLastSet: 2 }],
    ${pain != null ? `rehabPain: { value: ${pain}, exerciseId: ${JSON.stringify(exerciseId)}, at: now - ${hoursAgo - 1} * H },` : ''} })`

const S = {}

// ── Startseite: Falz und Karten ─────────────────────────────────────────────────────────────────────
S['c2-falz-phase1-tagA'] = async b => { await fresh(b, { phase: 1, day: 1, short: 'open' }); await snap(b, 'c2-falz-phase1-tagA') }
S['c3-falz-phase1'] = async b => { await fresh(b, { phase: 1, day: 1, short: 'open' }); await snap(b, 'c3-falz-phase1') }
for (const [file, load] of [['c2-karte-C', 'waiting'], ['c3-falz-phase2', 'waiting'], ['c2-karte-D', 'due'], ['c3-falz-phase2-D', 'due']]) {
  S[file] = async b => { await fresh(b, { phase: 2, day: 1, short: 'done', load }); await snap(b, file) }
}
for (const file of ['c2-karte-E', 'c3-falz-phase3']) S[file] = async b => { await fresh(b, { phase: 3, day: 1, short: 'open' }); await snap(b, file) }
S['c2-erhalt-status'] = async b => {
  await fresh(b, { phase: 3, day: 1, short: 'open' }, `const ui = await import('/src/logic/rehabPhaseUi.js'); await ui.endRehab({ keepMaintenance: true })`)
  await snap(b, 'c2-erhalt-status')
  measure.erhalt = await sizes(b, `document.querySelectorAll('[data-testid=reha-erhalt] button')`)
  measure.erhaltSub = await b.eval(`document.querySelector('[role=switch][aria-label="Reha-Modus"]').innerText`)
  measure.erhaltRow = await b.eval(`document.querySelector('[data-testid=reha-maint-row]').innerText`)
}
// Zusätzlich: Karte mit Kurzblock offen + Belastungsblock fällig (Falz-Grenzfall)
S['falz-grenzfall'] = async b => { await fresh(b, { phase: 2, day: 1, short: 'open', load: 'due' }); await snap(b, 'falz-grenzfall') }

// ── Phasen-Screen ───────────────────────────────────────────────────────────────────────────────────
const openPhase = async b => { await b.clickText('Phase \\d · ', { sel: '[data-testid=reha-phase-row]' }); await b.waitText('Betroffene Seite'); await top(b) }
S['c2-phase-1-offen'] = async b => {
  await fresh(b, { phase: 1, day: 1, short: 'open' }, `await rehab.setCriterion('p1_daily_pain', true)`)
  await openPhase(b); await snap(b, 'c2-phase-1-offen')
  measure.sideRow = await sizes(b, `document.querySelectorAll('[data-testid=reha-side-row]')`)
}
S['c2-phase-2-bereit'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'waiting' }, `const crit = rehab.phaseCriteria((await db.appState.get('rehab')).value); for (const c of crit) await rehab.setCriterion(c.id, true)`)
  await openPhase(b); await snap(b, 'c2-phase-2-bereit')
}
S['c2-phase-3-reha-beenden-dialog'] = async b => {
  await fresh(b, { phase: 3, day: 1, short: 'open' })
  await openPhase(b)
  await b.clickText('Reha beenden', { sel: 'button' })
  await b.waitText('Erhaltungsblock weiter vor dem Training'); await snap(b, 'c2-phase-3-reha-beenden-dialog')
}
S['c4-phase-leichter'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'waiting' }, `await (await import('/src/logic/rehab.js')).applyLoadReduction('squat', now)`)
  await openPhase(b); await scrollTo(b, 220); await snap(b, 'c4-phase-leichter')
}

// ── Belastungsblock ────────────────────────────────────────────────────────────────────────────────
const openLoad = async b => { await b.clickText('Belastungsblock', { sel: '[data-testid=reha-load-row]' }); await b.waitText('erledigt'); await top(b) }
const loadChecks = (b, n) => b.eval(`(async () => { const bs = [...document.querySelectorAll('[role=checkbox][aria-label$="erledigt"]')]; for (const e of bs.slice(0, ${n})) { e.click(); await new Promise(r => setTimeout(r, 120)) } })()`)
S['c3-belastungsblock-leer'] = async b => { await fresh(b, { phase: 2, day: 1, short: 'done', load: 'due' }); await openLoad(b); await snap(b, 'c3-belastungsblock-leer') }
S['c3-belastungsblock-frueh'] = async b => { await fresh(b, { phase: 2, day: 1, short: 'done', load: 'waiting' }); await openLoad(b); await snap(b, 'c3-belastungsblock-frueh') }
S['c3-belastungsblock-teilweise'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'due' }); await openLoad(b)
  await loadChecks(b, 3); await snap(b, 'c3-belastungsblock-teilweise')
  measure.ytw = await b.eval(`document.querySelector('[data-testid=reha-load-item-rehab_prone_ytw]')?.innerText`)
  measure.curlGuide = await b.eval(`document.querySelector('[data-testid=reha-load-item-rehab_eccentric_curl]')?.innerText`)
}
S['c3-belastungsblock-ende'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'due' }); await openLoad(b)
  await scrollTo(b, 'end'); await snap(b, 'c3-belastungsblock-ende')
}
const pickPain = async (b, n) => { await b.clickText(`^${n}$`, { sel: 'button' }) }
S['c3-belastungsblock-schmerz'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'due' }); await openLoad(b)
  await loadChecks(b, 3); await b.clickText('Block abschließen', { sel: '[data-testid=reha-load-finish]' }); await b.waitText('Schmerz'); await snap(b, 'c3-belastungsblock-schmerz')
}
S['c3-belastungsblock-ergebnis'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'due' }); await openLoad(b)
  await loadChecks(b, 3); await b.clickText('Block abschließen', { sel: '[data-testid=reha-load-finish]' }); await b.waitText('Schmerz')
  await pickPain(b, 2); await b.waitText('Teilweise gespeichert'); await snap(b, 'c3-belastungsblock-ergebnis')
}
S['c3-belastungsblock-fertig'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'due' }); await openLoad(b)
  await loadChecks(b, 7); await b.waitText('7 von 7')
  await b.clickText('Block abschließen', { sel: '[data-testid=reha-load-finish]' }); await b.waitText('Schmerz')
  await pickPain(b, 2); await b.waitText('Belastungsblock erledigt'); await snap(b, 'c3-belastungsblock-fertig')
}

// ── Banner, Toast, Morgenabfrage ──────────────────────────────────────────────────────────────────────
S['c4-morgenabfrage'] = async b => { await fresh(b, { phase: 1, day: 1, short: 'open' }, gkLog({ phase: 1 })); await b.waitText('Schulter heute Morgen'); await snap(b, 'c4-morgenabfrage') }
S['c4-banner-morgens-schlechter'] = async b => {
  await fresh(b, { phase: 1, day: 1, short: 'open' }, `${gkLog({ phase: 1 })}; await (await import('/src/logic/rehabCheck.js')).answerMorning('worse', { now })`)
  await b.waitText('Eine Stufe zurück'); await snap(b, 'c4-banner-morgens-schlechter')
  measure.bannerMorgen = await sizes(b, `document.querySelectorAll('[data-testid=reha-banner] button')`)
}
S['c4-banner-phase1'] = async b => {
  await fresh(b, { phase: 1, day: 1, short: 'open' }, gkLog({ phase: 1, pain: 5 })); await b.waitText('Eine Stufe zurück'); await snap(b, 'c4-banner-phase1')
  measure.bannerP1 = await sizes(b, `document.querySelectorAll('[data-testid=reha-banner] button')`)
}
S['c4-banner-phase1-bestaetigt'] = async b => {
  await fresh(b, { phase: 1, day: 1, short: 'open' }, gkLog({ phase: 1, pain: 5 })); await b.waitText('Eine Stufe zurück')
  await b.clickText('Übernehmen', { sel: '[data-testid=reha-banner] button' }); await b.waitText('Rückgängig'); await snap(b, 'c4-banner-phase1-bestaetigt')
  measure.toastP1 = await b.eval(`document.querySelector('[data-testid=reha-check-toast]')?.innerText`)
}
S['c4-banner-phase2'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'waiting' }, gkLog({ phase: 2, pain: 5 })); await b.waitText('Eine Stufe zurück'); await snap(b, 'c4-banner-phase2')
}
S['c4-banner-phase2-bestaetigt'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'waiting' }, gkLog({ phase: 2, pain: 5 })); await b.waitText('Eine Stufe zurück')
  await b.clickText('Stattdessen', { sel: '[data-testid=reha-banner] button' }); await b.waitText('Rückgängig'); await snap(b, 'c4-banner-phase2-bestaetigt')
  measure.toastP2 = await b.eval(`document.querySelector('[data-testid=reha-check-toast]')?.innerText`)
  // Rückgängig: Banner kommt wieder (Ende-zu-Ende gegen die Logik aus Fix A)
  await b.clickText('Rückgängig', { sel: '[data-testid=reha-check-toast] button' }); await sleep(600)
  measure.undoBannerBack = await b.eval(`!!document.querySelector('[data-testid=reha-banner]')`)
  measure.undoPhaseHeader = await b.eval(`document.querySelector('h1').innerText`)
}
S['c4-banner-allgemein-phase2'] = async b => {
  await fresh(b, { phase: 2, day: 1, short: 'done', load: 'waiting' }, gkLog({ phase: 2, pain: 5, exerciseId: null })); await b.waitText('Eine Stufe zurück'); await snap(b, 'c4-banner-allgemein-phase2')
  measure.bannerGeneral = await sizes(b, `document.querySelectorAll('[data-testid=reha-banner] button')`)
  measure.bannerGeneralText = await b.eval(`document.querySelector('[data-testid=reha-banner]').innerText`)
}

// ── Training ──────────────────────────────────────────────────────────────────────────────────────
const startTraining = async b => { await b.clickText('^Training starten', { sel: 'button' }); await sleep(2500) }
S['c3-erhaltungsblock-training'] = async b => {
  await fresh(b, { phase: 3, day: 1, short: 'open' }); await startTraining(b); await b.waitText('Erhaltungsblock'); await top(b); await snap(b, 'c3-erhaltungsblock-training')
  measure.skipButtons = await sizes(b, `[...document.querySelectorAll('button')].filter(e => /^Überspringen$/.test(e.innerText.trim()))`)
}
S['c4-training-reduziert'] = async b => {
  await fresh(b, { phase: 1, day: 1, short: 'open' }, `await (await import('/src/logic/rehab.js')).applyLoadReduction('squat', now)`)
  await startTraining(b); await b.waitText('Rückstufung'); await top(b); await snap(b, 'c4-training-reduziert')
}
// GK-Zusammenfassung: Einheit starten, alle Übungen als erledigt eintragen, Einheit beenden
const finishWorkout = async b => {
  await fresh(b, { phase: 1, day: 1, short: 'open' })
  await startTraining(b)
  await b.eval(`(async () => {
    const { db } = await import('/src/db/database.js')
    const log = (await db.workoutLogs.toArray()).find(l => !l.completed)
    log.exercises = log.exercises.map(e => ({ ...e, setsCompleted: e.setGoal ?? 3, rirOnLastSet: (e.lastSetRIRTarget ?? 2) }))
    await db.workoutLogs.put(log)
  })()`)
  await b.goto(`${BASE}/`); await sleep(1200)
  await b.clickText('^Training fortsetzen', { sel: 'button' }); await sleep(2500)
  await b.clickText('Training abschließen|Einheit abschließen|Training beenden|Abschließen', { sel: 'button' }); await sleep(1500)
  await b.waitText('Schmerz beim Training')
}
S['c4-zusammenfassung-schmerz'] = async b => {
  await finishWorkout(b)
  await b.eval(`document.querySelector('[data-testid=reha-gk-pain]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -12)`)
  await snap(b, 'c4-zusammenfassung-schmerz')
  measure.painKeys = await sizes(b, `document.querySelectorAll('[data-testid=reha-gk-pain] [aria-label="Schmerz von 0 bis 10"] button')`)
}
S['c4-zusammenfassung-schmerz-uebung'] = async b => {
  await finishWorkout(b)
  await b.clickText('^5$', { sel: '[data-testid=reha-gk-pain] button' }); await b.waitText('Bei welcher Übung')
  await b.clickText('Squat', { sel: '[aria-label="Bei welcher Übung?"] button' })
  await b.clickText('^3$', { sel: '[data-testid=reha-gk-pain] button' }) // niedrigere Zahl, dann wieder hoch: Übung bleibt (K8)
  await b.clickText('^6$', { sel: '[data-testid=reha-gk-pain] button' }); await b.waitText('Bei welcher Übung')
  measure.painPressedAfterChange = await b.eval(`[...document.querySelectorAll('[aria-label="Bei welcher Übung?"] button')].filter(e => e.getAttribute('aria-pressed') === 'true').map(e => e.innerText.trim())`)
  measure.painFeedbackText = await b.eval(`document.querySelector('[data-testid=reha-gk-pain-value]').innerText`)
  await b.eval(`document.querySelector('[data-testid=reha-gk-pain]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -12)`)
  await snap(b, 'c4-zusammenfassung-schmerz-uebung')
  measure.painRows = await sizes(b, `document.querySelectorAll('[aria-label="Bei welcher Übung?"] button')`)
  measure.painOptionNames = measure.painRows.map(r => r.text)
}

const wanted = process.argv.slice(2)
const names = wanted.length ? wanted : Object.keys(S)
let failed = 0
for (const name of names) {
  const b = await launch({ width: 412 })
  try { await S[name](b) } catch (e) { failed++; console.error('FEHLER', name, e.message); try { await b.shot(`${OUT}/_fehler-${name}.png`) } catch { /* egal */ } } finally { b.close() }
}
const prev = (() => { try { return JSON.parse(readFileSync(`${OUT}/measure.json`, 'utf8')) } catch { return {} } })()
writeFileSync(`${OUT}/measure.json`, JSON.stringify({ ...prev, ...measure }, null, 1))
console.log(JSON.stringify(measure, null, 1))
process.exit(failed ? 1 : 0)
