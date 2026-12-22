// Erzeugt die App-Icons aus einer SVG-Vorlage (Logo wie im PageHeader): node scripts/make-icons.mjs
// Braucht Playwright (nur lokal, keine Projekt-Abhängigkeit). Motiv liegt in der maskable-Schutzzone (Kreis, 80 %).
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)('playwright')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="g" cx="0" cy="0" r="1"><stop offset="0" stop-color="#10b981" stop-opacity=".38"/><stop offset="1" stop-color="#10b981" stop-opacity="0"/></radialGradient>
    <g id="bar" fill="none" stroke="#34d399" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="M2 12h3M19 12h3M8 12h8"/><rect x="5" y="6.5" width="3" height="11" rx="1"/><rect x="16" y="6.5" width="3" height="11" rx="1"/>
    </g>
  </defs>
  <rect width="512" height="512" fill="#05070f"/><rect width="512" height="512" fill="url(#g)"/>
  <g transform="translate(256 256) scale(15.5) translate(-12 -12)">
    <use href="#bar" opacity=".55" style="filter:blur(1px)"/><use href="#bar"/>
  </g>
</svg>`

const browser = await chromium.launch()
for (const size of [192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`)
  await page.screenshot({ path: new URL(`../public/icon-${size}.png`, import.meta.url).pathname })
}
await browser.close()
