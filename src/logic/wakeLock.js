/**
 * Screen Wake Lock für den Reha-Player (Android/Chrome: verfügbar). Ohne API passiert nichts —
 * `supported` sagt der UI, ob sie den Hinweis „Bildschirm hält nicht von selbst an“ zeigen soll.
 * Der Lock geht verloren, sobald die Seite unsichtbar wird → bei `visibilitychange` neu anfordern.
 */
export function createWakeLock(nav = globalThis.navigator, doc = globalThis.document) {
  const supported = !!nav && 'wakeLock' in nav && !!nav.wakeLock?.request
  let sentinel = null
  let wanted = false
  let epoch = 0 // zählt jedes release()/destroy(): eine noch laufende Anfrage erkennt, dass sie überholt ist
  let pending = null

  function request() {
    wanted = true
    if (!supported) return Promise.resolve(false)
    if (sentinel && !sentinel.released) return Promise.resolve(true)
    if (pending) return pending // keine zweite Anfrage, solange eine läuft (sonst hängt der erste Lock)
    const mine = epoch
    pending = (async () => {
      try {
        const s = await nav.wakeLock.request('screen')
        // Wurde währenddessen geschlossen/freigegeben, den frisch erhaltenen Lock sofort wieder abgeben (E13-5, S3)
        if (mine !== epoch || !wanted) {
          try { await s?.release?.() } catch { /* schon frei */ }
          return false
        }
        sentinel = s
        sentinel.addEventListener?.('release', () => { if (sentinel === s) sentinel = null })
        return true
      } catch {
        sentinel = null // z. B. Energiesparmodus oder Seite gerade verdeckt — beim nächsten Sichtbarwerden erneut
        return false
      } finally {
        pending = null
      }
    })()
    return pending
  }

  function onVisibility() {
    if (wanted && doc?.visibilityState === 'visible') request()
  }
  doc?.addEventListener?.('visibilitychange', onVisibility)

  async function release() {
    wanted = false
    epoch++
    const s = sentinel
    sentinel = null
    try { await s?.release?.() } catch { /* schon freigegeben */ }
  }

  function destroy() {
    doc?.removeEventListener?.('visibilitychange', onVisibility)
    return release()
  }

  return { supported, request, release, destroy, get active() { return !!sentinel } }
}
