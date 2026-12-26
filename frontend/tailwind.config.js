/** @type {import('tailwindcss').Config} */
const withAlpha = (variable) => `rgb(var(${variable}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: withAlpha('--surface-canvas'),
        sand: withAlpha('--surface-sand'),
        surface: withAlpha('--surface-card'),
        ink: {
          DEFAULT: withAlpha('--ink-primary'),
          secondary: withAlpha('--ink-secondary'),
          muted: withAlpha('--ink-muted'),
          faint: withAlpha('--ink-faint'),
        },
        line: {
          DEFAULT: withAlpha('--border-subtle'),
          strong: withAlpha('--border-strong'),
        },
        accent: {
          50: withAlpha('--accent-50'),
          100: withAlpha('--accent-100'),
          200: withAlpha('--accent-200'),
          300: withAlpha('--accent-300'),
          400: withAlpha('--accent-400'),
          500: withAlpha('--accent-500'),
          600: withAlpha('--accent-600'),
          700: withAlpha('--accent-700'),
          800: withAlpha('--accent-800'),
          900: withAlpha('--accent-900'),
        },
        campus: {
          50: withAlpha('--campus-50'),
          100: withAlpha('--campus-100'),
          500: withAlpha('--campus-500'),
          600: withAlpha('--campus-600'),
          700: withAlpha('--campus-700'),
        },
        primary: {
          50: withAlpha('--accent-50'),
          100: withAlpha('--accent-100'),
          200: withAlpha('--accent-200'),
          300: withAlpha('--accent-300'),
          400: withAlpha('--accent-400'),
          500: withAlpha('--accent-500'),
          600: withAlpha('--accent-600'),
          700: withAlpha('--accent-700'),
          800: withAlpha('--accent-800'),
          900: withAlpha('--accent-900'),
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'PingFang SC',
          'Hiragino Sans GB',
          'Microsoft YaHei',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 6px 20px -12px rgba(37, 99, 235, 0.10)',
        'card-hover':
          '0 4px 12px -4px rgba(15, 23, 42, 0.08), 0 20px 36px -18px rgba(37, 99, 235, 0.18)',
        popover: '0 12px 32px -8px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.05)',
        modal: '0 24px 64px -16px rgba(15, 23, 42, 0.22), 0 4px 16px -4px rgba(15, 23, 42, 0.08)',
      },
      animation: {
        float: 'float 6s ease-in-out infinite',
        'pulse-slow': 'pulse 5s cubic-bezier(0.4, 0, 0.6, 1) infinite',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-12px)' },
        },
      },
    },
  },
  plugins: [],
};
