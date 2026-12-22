const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export const LINE = '#34d399'
export const BAR = 'rgba(52,211,153,.35)'

const font = { family: 'Inter, system-ui, sans-serif', size: 12 }

/** Gemeinsame Diagramm-Optionen: kaum sichtbares Raster, Wert beim Berühren. */
export const chartOptions = (unit = 'kg') => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: reduced() ? false : { duration: 400 },
  interaction: { mode: 'index', intersect: false },
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: '#0a111d', borderColor: 'rgba(148,163,184,.35)', borderWidth: 1,
      titleColor: '#f1f5f9', bodyColor: '#cbd5e1', titleFont: font, bodyFont: font,
      displayColors: false, padding: 10, cornerRadius: 10,
    },
  },
  scales: {
    x: { grid: { display: false }, border: { display: false }, ticks: { color: '#a9b5c6', font, maxRotation: 0, autoSkipPadding: 12 } },
    y: {
      grid: { color: 'rgba(148,163,184,.08)' }, border: { display: false },
      ticks: { color: '#a9b5c6', font, maxTicksLimit: 6, callback: v => `${v.toLocaleString('de-DE')} ${unit}` },
    },
  },
})

/** Eine grüne Linie, 2 px, nur der letzte Punkt sichtbar. */
export const lineStyle = {
  borderColor: LINE, borderWidth: 2, fill: false, tension: 0.25, pointBackgroundColor: LINE,
  pointRadius: ctx => (ctx.dataIndex === ctx.dataset.data.length - 1 ? 4 : 0), pointHoverRadius: 5,
}
