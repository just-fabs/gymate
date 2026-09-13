// Hält den Service-Worker-Cache-Namen an der package.json-Version.
// Läuft als npm-`version`-Hook (vor dem Versions-Commit) und aus `npm run build`.
import { readFileSync, writeFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const path = 'public/sw.js'
const src = readFileSync(path, 'utf8')
const next = src.replace(/const CACHE_NAME = '[^']*'/, `const CACHE_NAME = 'sbs-pwa-v${version}'`)

if (next !== src) writeFileSync(path, next)
console.log(`sw.js CACHE_NAME → sbs-pwa-v${version}`)
