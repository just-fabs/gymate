/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        primary: '#6366f1',
        'primary-dark': '#4f46e5',
        surface: '#1e1e2e',
        'surface-2': '#2a2a3e',
        'surface-3': '#363650',
      }
    }
  },
  plugins: []
}
