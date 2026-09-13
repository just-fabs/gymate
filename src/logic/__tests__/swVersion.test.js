import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

// Bricht, wenn der Sync-Schritt (scripts/sync-sw-version.mjs) beim Release vergessen wurde:
// ohne Cache-Bump sammeln sich alte Service-Worker-Caches an.
describe('Service-Worker-Cache trägt die App-Version', () => {
  it('CACHE_NAME entspricht der package.json-Version', () => {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
    const sw = readFileSync('public/sw.js', 'utf8')
    expect(sw).toContain(`const CACHE_NAME = 'sbs-pwa-v${version}'`)
  })
})
