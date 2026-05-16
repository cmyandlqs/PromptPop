/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        claude: {
          orange: '#D97706',
          orangeLight: '#F59E0B',
          bg: '#FAFAF9',
          surface: '#FFFFFF',
          border: '#E7E5E4',
          text: '#1C1917',
          textSecondary: '#78716C',
        }
      },
      borderRadius: {
        'lg': '18px',
        'xl': '24px',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      }
    },
  },
  plugins: [],
}
