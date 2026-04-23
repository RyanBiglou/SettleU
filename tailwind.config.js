/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./views/**/*.ejs', './public/**/*.html'],
  theme: {
    extend: {
      colors: {
        berkeley: {
          gold:  '#FDB515',
          gold2: '#FFC72C',
          blue:  '#003262',
          blue2: '#002244',
          ink:   '#1A1A1A',
          cream: '#FFF7E0',
          stone: '#F4EAD0',
        },
      },
      fontFamily: {
        display: ['"DM Serif Display"', 'serif'],
        sans:    ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        card: '0 10px 30px -12px rgba(0, 50, 98, 0.25)',
      },
    },
  },
  plugins: [],
};
