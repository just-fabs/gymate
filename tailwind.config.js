/** @type {import('tailwindcss').Config} */
// Design „Lifeboard“: immer dunkel, feine Linien statt Flächen, ein Akzent in Smaragdgrün.
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      // Ab 897 px zweispaltig mit Reitern oben, darunter eine Spalte mit Reitern unten
      screens: { wide: '897px' },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      // Feste px-Größen: Grundgröße 15, Nebentext 13, nichts unter 12
      fontSize: {
        xs: ['13px', '18px'],
        sm: ['14px', '20px'],
        base: ['15px', '22px'],
        lg: ['17px', '24px'],
        xl: ['20px', '28px'],
        '2xl': ['24px', '30px'],
      },
      borderRadius: { ctl: '10px' },
      transitionDuration: { DEFAULT: '150ms' },
      colors: {
        white: '#f1f5f9',
        primary: '#34d399',
        'primary-light': '#6ee7b7',
        'primary-dark': '#047857',
        teal: '#2dd4bf',
        ground: '#05070f',
        sheet: '#0a111d', // deckend, für Sheets und Menüs über dem Inhalt
        surface: { DEFAULT: 'rgba(3,7,14,.62)', 2: 'rgba(3,7,14,.62)', 3: 'rgba(30,41,59,.5)' },
        inner: 'rgba(30,41,59,.35)',
        raised: 'rgba(30,41,59,.5)',
        active: 'rgba(30,41,59,.8)',
        rule: 'rgba(148,163,184,.12)',
        edge: 'rgba(148,163,184,.20)',
        control: 'rgba(148,163,184,.35)',
        ring: '#8b98ab',
        muted: '#cbd5e1',
        faint: '#a9b5c6',
        hint: '#8b98ab',
        positive: '#34d399',
        warning: '#fbbf24',
        negative: '#fb7185',
      },
      textColor: { warning: '#fcd34d', negative: '#fda4af' },
    }
  },
  plugins: []
}
