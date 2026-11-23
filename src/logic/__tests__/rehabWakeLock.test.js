import { describe, it, expect, vi } from 'vitest'
import { createWakeLock } from '../wakeLock'
import { cue, vibrate, CUES } from '../rehabCues'

function fakeDoc() {
  const handlers = {}
  return {
    visibilityState: 'visible',
    addEventListener: (t, fn) => { (handlers[t] ??= new Set()).add(fn) },
    removeEventListener: (t, fn) => handlers[t]?.delete(fn),
    fire(t) { handlers[t]?.forEach(fn => fn()) },
    count: t => handlers[t]?.size ?? 0,
  }
}
function fakeNav() {
  const sentinels = []
  return {
    sentinels,
    wakeLock: {
      request: vi.fn(async () => {
        const s = { released: false, release: vi.fn(async function () { this.released = true; this.onrelease?.() }), addEventListener(_, fn) { this.onrelease = fn } }
        sentinels.push(s)
        return s
      }),
    },
  }
}

describe('Screen Wake Lock', () => {
  it('fordert den Lock an und gibt ihn frei', async () => {
    const nav = fakeNav(), doc = fakeDoc()
    const wl = createWakeLock(nav, doc)
    expect(wl.supported).toBe(true)
    expect(await wl.request()).toBe(true)
    expect(nav.wakeLock.request).toHaveBeenCalledWith('screen')
    expect(wl.active).toBe(true)
    await wl.release()
    expect(nav.sentinels[0].release).toHaveBeenCalled()
    expect(wl.active).toBe(false)
  })

  it('fordert nicht doppelt an, solange der Lock aktiv ist', async () => {
    const nav = fakeNav(), wl = createWakeLock(nav, fakeDoc())
    await wl.request(); await wl.request()
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(1)
  })

  it('verliert die Seite den Lock (unsichtbar), wird er bei visibilitychange → sichtbar neu angefordert', async () => {
    const nav = fakeNav(), doc = fakeDoc()
    const wl = createWakeLock(nav, doc)
    await wl.request()
    // Browser gibt den Lock beim Verbergen frei
    nav.sentinels[0].released = true; nav.sentinels[0].onrelease()
    doc.visibilityState = 'hidden'; doc.fire('visibilitychange')
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(1) // hidden: nichts
    doc.visibilityState = 'visible'; doc.fire('visibilitychange')
    await vi.waitFor(() => expect(nav.wakeLock.request).toHaveBeenCalledTimes(2))
    expect(wl.active).toBe(true)
  })

  it('nach release() oder destroy() wird nichts mehr neu angefordert', async () => {
    const nav = fakeNav(), doc = fakeDoc()
    const wl = createWakeLock(nav, doc)
    await wl.request(); await wl.release()
    doc.fire('visibilitychange')
    expect(nav.wakeLock.request).toHaveBeenCalledTimes(1)
    await wl.destroy()
    expect(doc.count('visibilitychange')).toBe(0)
  })

  it('Fallback ohne API: kein Fehler, supported=false (UI zeigt den Hinweis)', async () => {
    const wl = createWakeLock({}, fakeDoc())
    expect(wl.supported).toBe(false)
    expect(await wl.request()).toBe(false)
    await expect(wl.release()).resolves.toBeUndefined()
  })

  it('verweigert der Browser (Energiesparmodus), bleibt der Player nutzbar', async () => {
    const nav = { wakeLock: { request: vi.fn(async () => { throw new Error('NotAllowedError') }) } }
    const wl = createWakeLock(nav, fakeDoc())
    expect(await wl.request()).toBe(false)
    expect(wl.active).toBe(false)
  })
})

describe('Signale (Ton + Vibration) dürfen den Ablauf nie blockieren', () => {
  it('ohne AudioContext und ohne navigator.vibrate: kein Fehler', () => {
    expect(cue('setEnd')).toBe(false)
    expect(cue('blockEnd', { sound: false })).toBe(false)
    expect(vibrate(100)).toBe(false)
  })
  it('Vibrationsmuster laut Spec: Satzende 200 ms, Blockende 400 ms, Start 80 ms', () => {
    const calls = []
    vi.stubGlobal('navigator', { vibrate: p => { calls.push(p); return true } })
    try {
      cue('go'); cue('setEnd'); cue('blockEnd'); cue('tick')
      expect(calls).toEqual([80, 200, 400]) // tick vibriert nicht
    } finally { vi.unstubAllGlobals() }
  })
  it('jedes Signal hat Töne; Satzende = Doppelton, Übungsende = Dreiklang', () => {
    expect(CUES.setEnd).toHaveLength(2)
    expect(CUES.exerciseEnd).toHaveLength(3)
    for (const n of ['tick', 'softTick', 'go', 'rep', 'setEnd', 'exerciseEnd', 'blockEnd']) expect(CUES[n].length).toBeGreaterThan(0)
  })
})
