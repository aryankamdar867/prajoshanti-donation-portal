/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f0f7f2',
          100: '#dcede1',
          200: '#bbdbc6',
          300: '#8fc1a2',
          400: '#5fa07a',
          500: '#3d835c',
          600: '#2b6847',
          700: '#22543a',
          800: '#1d4330',
          900: '#183828',
          950: '#0c1f16',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(16 24 40 / 0.05)',
      },
    },
  },
  plugins: [],
};
