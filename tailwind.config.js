/** @type {import('tailwindcss').Config} */
export default {
  content: ['./client/index.html', './client/src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'monospace'],
      },
      colors: {
        vinyl: {
          950: '#0d0907',
          900: '#16100c',
          800: '#241a13',
          700: '#35261b',
        },
        brass: {
          300: '#f8d787',
          400: '#f0be52',
          500: '#d99a26',
          600: '#b07414',
        },
        cream: {
          50: '#fdf9f2',
          100: '#f7efe2',
          200: '#e8d7bd',
          300: '#cbb390',
        },
        jukebox: {
          coral: '#ff5a36',
          mint: '#38d9a9',
          amber: '#ffb703',
        },
      },
      animation: {
        'spin-slow': 'spin 5s linear infinite',
        'pulse-glow': 'pulseGlow 2.4s ease-in-out infinite',
      },
      keyframes: {
        pulseGlow: {
          '0%, 100%': { boxShadow: '0 0 20px rgba(240, 190, 82, 0.25)' },
          '50%': { boxShadow: '0 0 42px rgba(240, 190, 82, 0.55)' },
        },
      },
    },
  },
  plugins: [],
};
