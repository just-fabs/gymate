// Ist-Bilder „Reha-Therapien“ (rt-01 … rt-14) aus dem Dev-Server + Falz-Messung (RT-38) + 320-dp-Prüfung (RT-44).
// Aufruf: node scripts/reha-therapien-shots.mjs [name …]   (Vite-Dev-Server auf $BASE_URL, Standard http://127.0.0.1:4174)
// Ausgabe: $OUT (Standard ./shots-out) und $OUT/measure-therapien.json. Seeding über die echten App-Module.
import { mkdirSync, writeFileSync } from 'node:fs'
import { launch, boot, BASE, sleep } from './reha-visual-lib.mjs'

const OUT = process.env.OUT ?? 'shots-out'
mkdirSync(OUT, { recursive: true })
const measure = {}

const seed = (therapies = [], extra = '') => `
  await put('program', 'gk')
  await put('currentDay', 1)
  await put('frequency', 2)
  await put('lastBackupAt', now)
  ${therapies.map(t => `await rehab.startTherapy(${JSON.stringify(t)})`).join('\n  ')}
  ${extra}
`
const fresh = async (b, therapies, extra = '', w = 412, h = 844) => {
  await b.goto('about:blank')
  await b.goto(`${BASE}/`)
  await b.eval(`new Promise(r => { const q = indexedDB.deleteDatabase('SBSLinearProgression'); q.onsuccess = q.onerror = q.onblocked = () => r() })`)
  await b.viewport(w, h)
  await boot(b, seed(therapies, extra))
}
const snap = async (b, name) => { await sleep(500); await b.shot(`${OUT}/${name}.png`); console.log('Bild', name) }
const TWO = [{ protocol: 'lower_back', phase: 2 }, { protocol: 'infraspinatus', side: 'right', phase: 1 }]
const ONE = [{ protocol: 'lower_back', phase: 2 }]
const falz = async (b, key) => {
  measure[key] = await b.eval(`(() => {
    const btn = [...document.querySelectorAll('button')].find(e => e.offsetParent && /Training (starten|fortsetzen)/.test(e.innerText))
    const r = btn.getBoundingClientRect()
    const row = document.querySelector('[data-testid=reha-switch-row]').getBoundingClientRect()
    return { startBottom: +r.bottom.toFixed(1), startTop: +r.top.toFixed(1), switchRowH: +row.height.toFixed(1), vh: innerHeight, scrollW: document.documentElement.scrollWidth }
  })()`)
}
const sheetOverflow = b => b.eval(`(() => { const s = document.querySelector('[role=dialog],[role=alertdialog]'); if (!s) return null; const bad = [...s.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible').length; return { w: s.clientWidth, sw: s.scrollWidth, bad } })()`)
const smallTargets = b => b.eval(`[...document.querySelectorAll('button,[role=switch],[role=radio]')].filter(e => { const r = e.getBoundingClientRect(); return r.height > 0 && (r.height < 43.5 || r.width < 43.5) }).map(e => ({ t: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 30), w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height) }))`)

// Ansichten ohne bequemen Weg durch die Oberfläche (Schmerz-Raster nach einem fertigen Lauf): SSR-Markup der echten
// Komponente in die laufende App-Seite setzen (Styles kommen von der App).
async function ssrHtml(modulePath, exportName, props) {
  const { createServer } = await import('vite')
  const React = (await import('react')).default
  const { renderToStaticMarkup } = await import('react-dom/server')
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' })
  try {
    const mod = await vite.ssrLoadModule(modulePath)
    return renderToStaticMarkup(React.createElement(mod[exportName], props))
  } finally { await vite.close() }
}
const showHtml = (b, markup) => b.eval(`document.body.innerHTML = '<div class="fixed inset-0 z-[70] bg-ground text-white"><div class="h-full max-w-lg mx-auto">' + ${JSON.stringify(markup)} + '</div></div>'`)

const S = {}
S['rt-01-schalter-zustaende'] = async b => {
  const row = async (name, therapies, extra = '') => {
    await fresh(b, therapies, extra)
    const r = await b.eval(`(() => { const e = document.querySelector('[data-testid=reha-switch-row]').getBoundingClientRect(); return { x: 0, y: e.top - 6, width: innerWidth, height: e.height + 12, scale: 1 } })()`)
    const { data } = await b.send('Page.captureScreenshot', { format: 'png', clip: r })
    writeFileSync(`${OUT}/rt-01-${name}.png`, Buffer.from(data, 'base64'))
    measure[`rt-01-${name}`] = await b.eval(`(() => { const r = document.querySelector('[data-testid=reha-switch-row]').getBoundingClientRect(); return { h: +r.height.toFixed(1), text: document.querySelector('[data-testid=reha-switch-row]').innerText.replace(/\\n/g, ' | ') } })()`)
    console.log('Bild rt-01-' + name)
  }
  await row('A-aus', [])
  await row('B-pausiert', TWO, `await rehab.pauseAllTherapies()`)
  await row('C-eine', ONE)
  await row('D-zwei', TWO)
  await row('E-einheit-laeuft', ONE, `const a = await import('/src/logic/autoregulation.js'); const w = (await db.appState.get('currentWeek'))?.value ?? 1; const lg = await a.createActiveLogWithSelections(w, 1, {}, 'gk', (await rehab.getRehabView()))`)
  await row('F-programm', [], `await put('program', 'sbs')`)
}
S['rt-02-start-eine-therapie'] = async b => { await fresh(b, ONE); await snap(b, 'rt-02-start-eine-therapie'); await falz(b, 'rt-02') }
S['rt-03-auswahl'] = async b => { await fresh(b, ONE); await b.clickText('Therapie', { sel: '[data-testid=reha-field]' }); await snap(b, 'rt-03-auswahl') }
S['rt-04-aktivieren'] = async b => {
  await fresh(b, ONE); await b.clickText('Therapie', { sel: '[data-testid=reha-field]' })
  await b.clickText('Infraspinatus', { sel: '[data-testid=reha-row-infraspinatus]' })
  await b.clickText('Rechts', { sel: '[role=radio]' }); await snap(b, 'rt-04-aktivieren')
}
S['rt-05-auswahl-zwei-aktiv'] = async b => {
  await fresh(b, ONE); await b.clickText('Therapie', { sel: '[data-testid=reha-field]' })
  await b.clickText('Infraspinatus', { sel: '[data-testid=reha-row-infraspinatus]' })
  await b.clickText('Rechts', { sel: '[role=radio]' }); await b.clickText('starten', { sel: '.btn-primary' })
  await sleep(500)
  await b.clickText('2 Therapien', { sel: '[data-testid=reha-field]' }); await snap(b, 'rt-05-auswahl-zwei-aktiv')
  measure['rt-05-toast-ueberdeckt'] = await b.eval(`(() => { const t = document.querySelector('[role=status]'); const s = document.querySelector('[role=dialog]'); const last = [...document.querySelectorAll('[data-testid^=reha-row-]')].pop(); const foot = [...s.querySelectorAll('p')].pop(); return { toast: !!t, footBottom: foot && foot.getBoundingClientRect().bottom, toastTop: t && t.getBoundingClientRect().top, lastRowBottom: last.getBoundingClientRect().bottom } })()`)
}
S['rt-06-start-zwei-therapien'] = async b => { await fresh(b, TWO); await snap(b, 'rt-06-start-zwei-therapien'); await falz(b, 'rt-06') }
S['rt-07-heute-angepasst'] = async b => { await fresh(b, TWO); await b.clickText('gesperrt', { sel: '[data-testid=reha-locked-row]' }); await snap(b, 'rt-07-heute-angepasst') }
S['rt-08-kurzblock-zwei'] = async b => {
  await fresh(b, [{ protocol: 'lower_back', phase: 2 }, { protocol: 'infraspinatus', side: 'right', phase: 1 }])
  await b.goto(`${BASE}/?reha=today`); await b.waitText('Kurzblock'); await sleep(800); await snap(b, 'rt-08-kurzblock-zwei')
  measure['rt-08'] = await b.eval(`document.querySelector('[data-testid=reha-ready-meta]')?.innerText`)
}
S['rt-09-schmerz-zwei'] = async b => {
  await fresh(b, TWO)
  const groups = [{ key: 'Rücken', title: 'Rücken', protocols: ['lower_back'], entries: ['Unterer Rücken'] }, { key: 'Rechte Schulter', title: 'Rechte Schulter', protocols: ['infraspinatus'], entries: ['Infraspinatus'] }]
  const markup = await ssrHtml('/src/components/RehabPlayerViews.jsx', 'PainMultiView', { groups, values: { Rücken: 2 }, onChange: () => {}, onDone: () => {}, onWarn: () => {} })
  await showHtml(b, markup); await snap(b, 'rt-09-schmerz-zwei')
}
S['rt-10-phase-therapie'] = async b => { await fresh(b, TWO); await b.clickText('Rücken', { sel: '[data-testid=reha-phase-row]' }); await b.waitText('Bereit für Phase'); await snap(b, 'rt-10-phase-therapie') }
S['rt-11-beenden'] = async b => {
  await fresh(b, TWO); await b.clickText('Rücken', { sel: '[data-testid=reha-phase-row]' }); await b.waitText('Bereit für Phase')
  await b.clickText('beenden', { sel: '[data-testid=reha-end-link]' }); await snap(b, 'rt-11-beenden')
}
S['rt-12-start-zwei-320'] = async b => {
  await fresh(b, TWO, '', 320, 700); await snap(b, 'rt-12-start-zwei-320'); await falz(b, 'rt-12'); measure['rt-12-klein'] = await smallTargets(b)
}
S['rt-13-auswahl-zwei-320'] = async b => {
  await fresh(b, TWO, '', 320, 700); await b.clickText('2 Therapien', { sel: '[data-testid=reha-field]' }); await snap(b, 'rt-13-auswahl-zwei-320')
  measure['rt-13'] = { overflow: await sheetOverflow(b), klein: await smallTargets(b) }
}
S['rt-14-aktivieren-320'] = async b => {
  await fresh(b, [], '', 320, 700); await b.clickText('Reha-Modus', { sel: '[data-testid=reha-switch]' })
  await b.clickText('Ellenbogen', { sel: '[data-testid=reha-row-tennis_elbow]' }); await snap(b, 'rt-14-aktivieren-320')
  measure['rt-14'] = { overflow: await sheetOverflow(b), klein: await smallTargets(b), button: await b.eval(`document.querySelector('.btn-primary').innerText`) }
}

// RT-38: Falz mit Rückstufungs-Banner (zwei Therapien, Schmerz 5 beim Kurzblock) — Banner schiebt „Training starten“ nach unten
S['rt-38-mit-banner'] = async b => {
  await fresh(b, TWO, `
    const m = (await db.appState.get('rehabTherapies')).value
    m.lower_back.phaseStartedAt = now - 5 * 24 * H; m.infraspinatus.phaseStartedAt = now - 5 * 24 * H
    await put('rehabTherapies', m)
    const { rehabDay } = await import('/src/logic/rehabDay.js')
    await db.rehabLogs.add({ block: 'daily', date: rehabDay(now), therapies: ['lower_back', 'infraspinatus'], phase: 2, status: 'done', startedAt: now - 2 * H, finishedAt: now - H, items: [], painDuring: 5, painBy: { lower_back: 5, infraspinatus: 1 } })`)
  await snap(b, 'rt-38-mit-banner'); await falz(b, 'rt-38-banner')
  measure['rt-38-banner-text'] = await b.eval(`document.querySelector('[data-testid=reha-banner]')?.innerText.replace(/\\n/g, ' | ')`)
}

// Fabians Stand vor dem Update: alter Einzelzustand `rehab` (Bizepssehne, Phase 2, links) → muss nach dem Neustart als eine Therapie erscheinen
S['migration-bizepssehne'] = async b => {
  await fresh(b, [], `await put('rehab', { active: true, protocol: 'biceps_lhb', phase: 2, side: 'left', startedAt: now - 20 * 24 * H, phaseStartedAt: now - 5 * 24 * H, frozenTMs: { bench_press: 60, incline_db_press: 40 } })`)
  await snap(b, 'migration-bizepssehne')
  measure.migration = await b.eval(`(async () => { const { db } = await import('/src/db/database.js'); const m = (await db.appState.get('rehabTherapies'))?.value; const old = await db.appState.get('rehab'); return { alt: old === undefined ? 'entfernt' : 'noch da', therapies: Object.keys(m ?? {}), biceps: m?.biceps_lhb && { phase: m.biceps_lhb.phase, side: m.biceps_lhb.side, active: m.biceps_lhb.active }, row: document.querySelector('[data-testid=reha-switch-row]').innerText.replace(/\\n/g, ' | '), phaseRow: document.querySelector('[data-testid=reha-phase-row]')?.innerText.replace(/\\n/g, ' | ') } })()`)
}


// ─── Fix 1 (PR #12): Ist-Bilder zu RT-S2/S3/S4, B1/B2/B5, Gewichtsfeld; Messungen RT-40, RT-44 ───────────────────────────────
const tapSmall = b => smallTargets(b)
S['fix1-aktivieren-tennisarm'] = async b => {
  await fresh(b, [], ''); await b.clickText('Reha-Modus', { sel: '[data-testid=reha-switch]' })
  await b.clickText('Ellenbogen', { sel: '[data-testid=reha-row-tennis_elbow]' }); await snap(b, 'fix1-aktivieren-tennisarm')
  measure['fix1-aktivieren'] = { button: await b.eval(`document.querySelector('.btn-primary').innerText + ' / disabled=' + document.querySelector('.btn-primary').disabled`), checked: await b.eval(`[...document.querySelectorAll('[role=radio][aria-checked=true]')].map(e => e.innerText)`) }
}
S['fix1-player-ruecken'] = async b => {
  await fresh(b, [{ protocol: 'lower_back', phase: 1 }])
  await b.goto(`${BASE}/?reha=today`); await b.waitText('Kurzblock'); await sleep(600)
  await b.clickText('Los', { sel: 'button' }); await sleep(1500); await snap(b, 'fix1-player-ruecken')
  measure['fix1-player-ruecken'] = await b.eval(`document.querySelector('h1')?.innerText + ' | ' + document.querySelector('h1')?.parentElement.innerText.replace(/\\n/g, ' | ')`)
}
S['fix1-player-infra-beide'] = async b => {
  await fresh(b, [{ protocol: 'infraspinatus', side: 'both', phase: 1 }])
  await b.goto(`${BASE}/?reha=today`); await b.waitText('Kurzblock'); await sleep(600)
  measure['fix1-bereit-infra-beide'] = await b.eval(`document.querySelector('[data-testid=reha-ready-meta]')?.innerText + ' || ' + [...document.querySelectorAll('span.num')].map(e => e.innerText).join(' ; ')`)
  await b.clickText('Los', { sel: 'button' }); await sleep(1500); await snap(b, 'fix1-player-infra-beide')
  measure['fix1-player-infra-beide'] = await b.eval(`document.querySelector('h1')?.parentElement.innerText.replace(/\\n/g, ' | ')`)
}
S['fix1-banner-gesperrt'] = async b => {
  await fresh(b, [{ protocol: 'lower_back', phase: 2 }], `
    const m = (await db.appState.get('rehabTherapies')).value
    m.lower_back.phaseStartedAt = now - 5 * 24 * H
    await put('rehabTherapies', m)
    const { rehabDay } = await import('/src/logic/rehabDay.js')
    await db.rehabLogs.add({ block: 'daily', date: rehabDay(now), protocol: 'lower_back', phase: 2, status: 'done', startedAt: now - 2 * H, finishedAt: now - H, items: [], painDuring: 5 })
    const wk = (await db.appState.get('currentWeek'))?.value ?? 1
    await db.workoutLogs.add({ week: wk, day: 1, program: 'gk', date: new Date().toISOString().slice(0, 10), completed: false, startedAt: now - H, exercises: [], rehab: { protocol: 'lower_back', phase: 2 } })`)
  await sleep(600); await snap(b, 'fix1-banner-gesperrt')
  measure['fix1-banner'] = await b.eval(`document.querySelector('[data-testid=reha-banner]')?.innerText.replace(/\\n/g, ' | ') + ' || gesperrt=' + [...document.querySelectorAll('[data-testid=reha-banner] button[aria-disabled=true]')].map(e => e.innerText)`)
}
S['fix1-schmerz-training-zwei'] = async b => {
  await fresh(b, TWO)
  const markup = await ssrHtml('/src/components/RehabCheck.jsx', 'GkPainCardView', { value: 2, part: 'Rücken', entries: 'Unterer Rücken' })
    + await ssrHtml('/src/components/RehabCheck.jsx', 'GkPainCardView', { value: null, part: 'Rechte Schulter', entries: 'Infraspinatus' })
  await showHtml(b, `<div class="px-4 pt-4 space-y-3">${markup}</div>`); await snap(b, 'fix1-schmerz-training-zwei')
}
S['fix1-gewichtsfeld-infra'] = async b => {
  await fresh(b, TWO)
  const { default: _x } = {}
  const markup = await ssrHtml('/src/components/LoadBlockView.jsx', 'default', {
    rehab: { protocol: 'infraspinatus', phase: 2, side: 'right' },
    plan: [{ id: 'ifs_band_er', name: 'Band-Außenrotation', sets: 3, reps: [12, 15], tempo: '2 Sek. raus, 3 Sek. zurück', hint: 'Band auf Ellenbogenhöhe' },
      { id: 'ifs_sidelying_er', name: 'Seitlage-Außenrotation (Kurzhantel)', sets: 3, reps: [12, 12], tempo: '3 Sek. ablassen', weight: true, startKg: 1, stepKg: 0.5, hint: 'Seitlage, Ellenbogen auf der Hüfte' }],
    items: [{ id: 'ifs_band_er', sets: 3, doneSets: 0 }, { id: 'ifs_sidelying_er', sets: 3, doneSets: 0 }],
    header: 'Phase 2 · alle 2 Tage · zuletzt noch nie', early: false, guideId: null, weightKg: null,
    suggestion: { suggestedKg: null, lastKg: null, startKg: 1, stepKg: 0.5 }, startKg: 1, stepKg: 0.5,
    onBack() {}, onGuide() {}, onToggle() {}, onToggleSet() {}, onStep() {}, onAdopt() {}, onFinish() {},
  })
  await showHtml(b, markup); await snap(b, 'fix1-gewichtsfeld-infra')
  measure['fix1-gewicht'] = await b.eval(`document.querySelector('[data-testid=reha-weight]')?.innerText + ' | ' + [...document.querySelectorAll('button[aria-label^=Gewicht]')].map(e => e.getAttribute('aria-label') + ' ' + Math.round(e.getBoundingClientRect().width) + 'x' + Math.round(e.getBoundingClientRect().height))`)
}
S['fix1-phase4-nacken'] = async b => {
  await fresh(b, [{ protocol: 'neck', phase: 4 }]); await b.clickText('Nacken', { sel: '[data-testid=reha-phase-row]' }); await b.waitText('Therapie abschließen'); await snap(b, 'fix1-phase4-nacken')
  measure['fix1-phase4'] = await b.eval(`[...document.querySelectorAll('h2')].map(e => e.innerText)`)
}
// RT-40: Höhe der Morgenabfrage-Karte, eine Frage (Bizepssehne, „wie heute“) gegen zwei Körperstellen („1 von 2“)
const yesterdaySeed = therapiesMarker => `
  const m = (await db.appState.get('rehabTherapies')).value
  for (const k of Object.keys(m)) m[k].phaseStartedAt = now - 9 * 24 * H
  await put('rehabTherapies', m)
  await db.workoutLogs.add({ week: 1, day: 2, program: 'gk', completed: true, startedAt: now - 28 * H, endedAt: now - 27 * H, date: new Date(now - 27 * H).toISOString().slice(0, 10), exercises: [], rehab: ${therapiesMarker} })`
S['fix1-morgen-eine'] = async b => {
  await fresh(b, [{ protocol: 'biceps_lhb', phase: 2 }], yesterdaySeed(`{ protocol: 'biceps_lhb', phase: 2 }`)); await sleep(600)
  await snap(b, 'fix1-morgen-eine')
  measure['rt-40-eine'] = await b.eval(`(() => { const e = document.querySelector('[data-testid=reha-morning]'); const r = e?.getBoundingClientRect(); return r && { h: +r.height.toFixed(1), w: +r.width.toFixed(1), text: e.innerText.replace(/\\n/g, ' | ') } })()`)
}
S['fix1-morgen-zwei'] = async b => {
  await fresh(b, TWO, yesterdaySeed(`{ protocol: 'lower_back', phase: 2, therapies: [{ protocol: 'lower_back', phase: 2 }, { protocol: 'infraspinatus', phase: 1 }] }`)); await sleep(600)
  await snap(b, 'fix1-morgen-zwei')
  measure['rt-40-zwei'] = await b.eval(`(() => { const e = document.querySelector('[data-testid=reha-morning]'); const r = e?.getBoundingClientRect(); return r && { h: +r.height.toFixed(1), w: +r.width.toFixed(1), text: e.innerText.replace(/\\n/g, ' | ') } })()`)
}
S['fix1-morgen-nur-schulter'] = async b => {
  await fresh(b, TWO, yesterdaySeed(`{ protocol: 'infraspinatus', phase: 1 }`)); await sleep(600)
  measure['b4-nur-infra'] = await b.eval(`document.querySelector('[data-testid=reha-morning]')?.innerText.replace(/\\n/g, ' | ')`)
}
// RT-44: Tippflächen bei 320 dp über die Hauptansichten
S['fix1-320-tippflaechen'] = async b => {
  const out = {}
  await fresh(b, TWO, '', 320, 700); out.start = await tapSmall(b)
  await b.clickText('2 Therapien', { sel: '[data-testid=reha-field]' }); out.liste = await tapSmall(b)
  await fresh(b, [], '', 320, 700); await b.clickText('Reha-Modus', { sel: '[data-testid=reha-switch]' }); await b.clickText('Ellenbogen', { sel: '[data-testid=reha-row-tennis_elbow]' }); out.aktivieren = await tapSmall(b)
  await fresh(b, TWO, '', 320, 700); await b.goto(`${BASE}/?reha=today`); await b.waitText('Kurzblock'); await sleep(500); out.bereit = await tapSmall(b)
  await b.clickText('Los', { sel: 'button' }); await sleep(1500); out.player = await tapSmall(b)
  await fresh(b, TWO, '', 320, 700); await b.clickText('Rücken', { sel: '[data-testid=reha-phase-row]' }); await b.waitText('Bereit für Phase'); out.phase = await tapSmall(b)
  measure['rt-44-320'] = out
}

const names = process.argv.slice(2)
const run = names.length ? names : Object.keys(S)
const b = await launch({ width: 412, height: 844 })
try {
  for (const n of run) {
    if (!S[n]) { console.log('unbekannt', n); continue }
    try { await S[n](b) } catch (err) { console.error('FEHLER', n, err.message) }
  }
} finally {
  writeFileSync(`${OUT}/measure-therapien.json`, JSON.stringify(measure, null, 2))
  console.log(JSON.stringify(measure, null, 1))
  b.close()
}
