/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      colors: {
        primary: '#f97316',
        'primary-dark': '#ea580c',
        ground: '#0e0d0c',
        surface: { DEFAULT: '#181716', 2: '#181716', 3: '#252321' },
        raised: '#252321',
        active: '#2c2a28',
        rule: '#1f1d1c',
        control: '#4a4744',
        ring: '#7a7773',
        muted: '#b4b4b4',
        faint: '#949494',
        positive: '#3fc07a',
        negative: '#e5566f',
      }
    }
  },
  plugins: []
}
