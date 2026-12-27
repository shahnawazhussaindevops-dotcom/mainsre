import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 950: '#05070d', 900: '#0a0e1a', 850: '#0e1424', 800: '#131a2e', 700: '#1c2540', 600: '#2a3557' },
        mist: { 100: '#e8edf9', 200: '#c3cce0', 300: '#9aa6c2', 400: '#6e7b9a' },
        neon: { cyan: '#35e5ff', violet: '#8a7cff', green: '#37e39b', amber: '#ffc857', red: '#ff5c7c', pink: '#ff7ad9' },
      },
      fontFamily: {
        sans: ['"Space Grotesk"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      boxShadow: {
        glow: '0 0 24px -4px rgba(53,229,255,0.35)',
        glowRed: '0 0 24px -4px rgba(255,92,124,0.45)',
        glowGreen: '0 0 24px -4px rgba(55,227,155,0.35)',
      },
      keyframes: {
        fadeUp: { '0%': { opacity: '0', transform: 'translateY(8px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        pulseRing: { '0%': { transform: 'scale(0.6)', opacity: '0.9' }, '100%': { transform: 'scale(2.4)', opacity: '0' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
        ticker: { '0%': { opacity: '0.3' }, '50%': { opacity: '1' }, '100%': { opacity: '0.3' } },
      },
      animation: {
        fadeUp: 'fadeUp 0.45s cubic-bezier(.2,.7,.2,1) both',
        pulseRing: 'pulseRing 1.8s ease-out infinite',
        shimmer: 'shimmer 1.6s linear infinite',
        ticker: 'ticker 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
export default config;
