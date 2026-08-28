/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        primary: '#f97316',
        'primary-dark': '#ea580c',
        surface: '#1f1f1f',
        'surface-2': '#2c2c2c',
        'surface-3': '#383838',
      }
    }
  },
  plugins: []
}