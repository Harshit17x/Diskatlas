const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        canvas: token('canvas'),
        sidebar: token('sidebar'),
        panel: token('panel'),
        elevated: token('elevated'),
        border: token('border'),
        'border-light': token('border-light'),
        primary: token('primary'),
        secondary: token('secondary'),
        muted: token('muted'),
        'on-accent': token('on-accent'),
        'on-danger': token('on-danger'),
        accent: {
          DEFAULT: token('accent'),
          hover: token('accent-hover'),
          muted: 'rgb(var(--accent) / 0.07)',
        },
        success: { DEFAULT: token('success'), muted: 'rgb(var(--success) / 0.1)' },
        warning: { DEFAULT: token('warning'), muted: 'rgb(var(--warning) / 0.1)' },
        danger: { DEFAULT: token('danger'), muted: 'rgb(var(--danger) / 0.1)' },
      },
      fontFamily: {
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', '"SF Mono"', 'Menlo', 'Consolas', 'monospace'],
      },
      fontSize: {
        '3xs': ['11px', '15px'],
        '2xs': ['12px', '17px'],
        xs: ['13px', '19px'],
      },
      borderRadius: { sm: '6px', DEFAULT: '8px', md: '10px', lg: '12px', xl: '16px' },
      boxShadow: { card: 'var(--shadow-card)', float: 'var(--shadow-float)' },
      transitionTimingFunction: { out: 'var(--ease-out)' },
    },
  },
  plugins: [],
};
