// Hilfsbibliothek für die Sicht-/Falz-Prüfung der Reha-Oberflächen (CDP gegen headless Chrome, Node ≥ 22).
// Nutzung: Vite-Dev-Server starten (`npx vite --port 4174 --strictPort`), dann `node scripts/reha-falz.mjs`
// bzw. `node scripts/reha-shots.mjs`. Seeding läuft über die echten App-Module (dynamic import im Dev-Server),
// nicht über rohe IndexedDB-Schreibzugriffe.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:4174'
export const CHROME = process.env.CHROME
  ?? '/home/fabs/.cache/ms-playwright/chromium_headless_shell-1248/chrome-headless-shell-linux-arm64/chrome-headless-shell'
const sleep = ms => new Promise(r => setTimeout(r, ms))
export { sleep }

export async function launch({ width = 412, height = 844, port = 9333 + Math.floor(Math.random() * 500) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'reha-vis-'))
  const proc = spawn(CHROME, ['--no-sandbox', '--headless', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, 'about:blank'], { stdio: 'ignore' })
  let targets
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (targets.some(t => t.type === 'page')) break } catch { /* warten */ }
    await sleep(200)
  }
  const page = targets.find(t => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise(r => ws.addEventListener('open', r, { once: true }))
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', ev => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result) }
  })
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })) })
  await send('Page.enable')
  await send('Runtime.enable')
  const b = {
    send, width, height,
    async viewport(w = width, h = height) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true })
      await send('Emulation.setTouchEmulationEnabled', { enabled: true })
    },
    async eval(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      return r.result.value
    },
    async goto(url) { await send('Page.navigate', { url }); await sleep(1500) },
    async shot(file) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      writeFileSync(file, Buffer.from(data, 'base64'))
    },
    async waitText(re, ms = 8000) {
      const t0 = Date.now()
      while (Date.now() - t0 < ms) {
        if (await b.eval(`new RegExp(${JSON.stringify(re)}, 'm').test(document.body.innerText)`)) return true
        await sleep(150)
      }
      throw new Error(`Text nicht gefunden: ${re}`)
    },
    /** Klick auf das erste sichtbare Element (button/a/[role]) dessen Text auf `re` passt. */
    async clickText(re, { sel = 'button,a,[role=button],[role=switch]', nth = 0 } = {}) {
      const ok = await b.eval(`(() => {
        const re = new RegExp(${JSON.stringify(re)}, 'm')
        const els = [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => re.test(e.innerText || e.getAttribute('aria-label') || '') && e.getBoundingClientRect().height > 0)
        const e = els[${nth}]
        if (!e) return false
        e.scrollIntoView({ block: 'center' }); e.click(); return true
      })()`)
      if (!ok) throw new Error(`Kein Element für ${re}`)
      await sleep(350)
    },
    /** Rechteck eines Elements (CSS-Pixel, Seitenkoordinaten). */
    async rect(selOrFn) {
      return b.eval(`(() => { const e = ${selOrFn}; if (!e) return null; const r = e.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: r.right, w: r.width, h: r.height } })()`)
    },
    close() { try { ws.close() } catch { /* egal */ } proc.kill('SIGKILL'); setTimeout(() => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) } catch { /* Scratch wird bereinigt */ } }, 800) },
  }
  await b.viewport()
  return b
}

/** Frische App laden (leere DB, Schema + Seed durch initDB), dann Seed-Funktion im Seitenkontext ausführen und neu laden. */
export async function boot(b, seed = '') {
  await b.goto(`${BASE}/`)
  await b.waitText('Woche|Training|Start')
  await b.eval(`(async () => {
    const { db } = await import('/src/db/database.js')
    const rehab = await import('/src/logic/rehab.js')
    const H = 3600000
    const put = (key, value) => db.appState.put({ key, value })
    const now = Date.now()
    ${seed}
  })()`)
  await b.goto(`${BASE}/`)
  await sleep(1200)
}

/** Seed-Bausteine als Quelltext (läuft im Seitenkontext). */
export function rehabSeed({ phase = 1, day = 1, short = 'open', load = 'none', side = 'right', extra = '' } = {}) {
  return `
    await put('program', 'gk')
    await put('currentDay', ${day})
    await put('frequency', 2)
    await put('lastBackupAt', now) // kein Backup-Banner in den Bildern
    await rehab.enableRehab({ side: ${JSON.stringify(side)} })
    const cur = (await db.appState.get('rehab')).value
    await put('rehab', { ...cur, phase: ${phase}, startedAt: now - 20 * 24 * H, phaseStartedAt: now - 5 * 24 * H })
    const { rehabDay } = await import('/src/logic/rehabDay.js')
    const today = rehabDay(now)
    ${short === 'done' ? `await db.rehabLogs.add({ block: 'daily', date: today, phase: ${phase}, side: ${JSON.stringify(side)}, status: 'done', startedAt: now - 1.5 * H, finishedAt: now - 1 * H, durationSec: 600, items: [], painDuring: 2 })` : ''}
    ${load === 'waiting' ? `await db.rehabLogs.add({ block: 'load', date: today, phase: ${phase}, side: ${JSON.stringify(side)}, status: 'done', finishedAt: now - 10 * H, items: [], painDuring: 1 })` : ''}
    ${load === 'due' ? `await db.rehabLogs.add({ block: 'load', date: today, phase: ${phase}, side: ${JSON.stringify(side)}, status: 'done', finishedAt: now - 80 * H, items: [], painDuring: 1 })` : ''}
    ${extra}
  `
}
