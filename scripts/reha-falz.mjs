// Falz-Messung (B1): Unterkante „Training starten“ in allen Zuständen ohne Banner/Abfrage. Soll ≤ 780 px bei 844 px Höhe.
// Rohwerte als JSON-Zeilen + Tabelle. Exit-Code 1, wenn ein Zustand über der Grenze liegt.
import { launch, boot, rehabSeed } from './reha-visual-lib.mjs'

const LIMIT = 780
const states = []
for (const day of [1, 2]) {
  states.push({ name: `Phase 1 · Kurzblock offen`, phase: 1, day, short: 'open', load: 'none' })
  states.push({ name: `Phase 1 · Kurzblock erledigt`, phase: 1, day, short: 'done', load: 'none' })
  for (const short of ['open', 'done']) for (const load of ['waiting', 'due']) {
    states.push({ name: `Phase 2 · Kurzblock ${short === 'open' ? 'offen' : 'erledigt'} · Belastungsblock ${load === 'waiting' ? 'wartet' : 'fällig'}`, phase: 2, day, short, load })
  }
  states.push({ name: `Phase 3`, phase: 3, day, short: 'open', load: 'none' })
}

const widths = (process.env.WIDTHS ?? '390,412').split(',').map(Number)
const rows = []
for (const width of widths) {
  const b = await launch({ width })
  try {
    for (const s of states) {
      // Frische Seite je Zustand: DB löschen
      await b.goto('about:blank')
      await b.goto(`${process.env.BASE_URL ?? 'http://127.0.0.1:4174'}/`)
      await b.eval(`new Promise(r => { const q = indexedDB.deleteDatabase('SBSLinearProgression'); q.onsuccess = q.onerror = q.onblocked = () => r() })`)
      await boot(b, rehabSeed(s))
      const r = await b.eval(`(() => {
        const btn = [...document.querySelectorAll('button')].find(e => e.offsetParent && /^\\s*Training (starten|fortsetzen)/.test(e.innerText))
        if (!btn) return null
        const q = btn.getBoundingClientRect()
        const banner = !!document.querySelector('[data-testid=reha-banner],[data-testid=reha-morning]')
        return { bottom: q.bottom + scrollY, h: q.height, banner, label: btn.innerText.trim() }
      })()`)
      rows.push({ width, day: s.day === 1 ? 'A' : 'B', state: s.name, ...r, ok: r && r.bottom <= LIMIT && !r.banner })
      console.log(JSON.stringify(rows.at(-1)))
    }
  } finally { b.close() }
}
console.log('\n| Breite | Tag | Zustand | Unterkante „Training starten“ | ≤ 780 |\n|---|---|---|---|---|')
for (const r of rows) console.log(`| ${r.width} | ${r.day} | ${r.state} | ${r.bottom?.toFixed(2)} px${r.banner ? ' (Banner!)' : ''} | ${r.ok ? 'ja' : 'NEIN'} |`)
process.exit(rows.every(r => r.ok) ? 0 : 1)
