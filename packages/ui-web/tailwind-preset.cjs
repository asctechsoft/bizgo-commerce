/** Shared Tailwind preset (tokens from the prototype). Breakpoints per Spec §10.1. */
module.exports = {
  theme: {
    screens: {
      // mobile <= 680 is the base; sm = tablet 681+, md = 981+ (prototype 980 break), lg = desktop 1200+
      sm: '681px',
      md: '981px',
      lg: '1200px',
    },
    extend: {
      colors: {
        // Channels live in tokens.css (:root = light, .dark = dark) so one class works in both themes.
        green: {
          DEFAULT: 'rgb(var(--c-green) / <alpha-value>)',
          deep: 'rgb(var(--c-green-deep) / <alpha-value>)',
          mint: 'rgb(var(--c-green-mint) / <alpha-value>)',
          soft: 'rgb(var(--c-green-soft) / <alpha-value>)',
        },
        ink: 'rgb(var(--c-ink) / <alpha-value>)',
        muted: 'rgb(var(--c-muted) / <alpha-value>)',
        line: 'rgb(var(--c-line) / <alpha-value>)',
        surface: 'rgb(var(--c-surface) / <alpha-value>)',
        orange: { DEFAULT: '#f67829', deep: 'rgb(var(--c-orange-deep) / <alpha-value>)' },
        danger: 'rgb(var(--c-danger) / <alpha-value>)',
        focus: 'rgb(var(--c-focus) / <alpha-value>)',
      },
      borderRadius: { card: '18px', control: '11px' },
      boxShadow: { card: '0 12px 40px #184b2c12' },
      maxWidth: { page: '1240px' },
      fontFamily: {
        sans: ['var(--font-be-vietnam)', 'Be Vietnam Pro', 'Segoe UI', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        // Loader icon: grows from tiny to full size with a small overshoot, then settles.
        'bg-pop': {
          '0%': { transform: 'scale(0.1)', opacity: '0' },
          '60%': { transform: 'scale(1.12)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
        // After the pop-in, the icon breathes gently while loading continues.
        'bg-breathe': {
          '0%, 100%': { transform: 'scale(1)' },
          '50%': { transform: 'scale(1.06)' },
        },
        'bg-orbit': { to: { transform: 'rotate(360deg)' } },
        // Chat panel: grows out of the corner button.
        'bg-chat-open': {
          '0%': { transform: 'translateY(14px) scale(0.86)', opacity: '0' },
          '100%': { transform: 'translateY(0) scale(1)', opacity: '1' },
        },
        // Greeting bubble: shoots out from the agent with a small overshoot.
        'bg-bubble': {
          '0%': { transform: 'scale(0.3) translateX(24px)', opacity: '0' },
          '65%': { transform: 'scale(1.05) translateX(0)', opacity: '1' },
          '100%': { transform: 'scale(1) translateX(0)', opacity: '1' },
        },
        // List rows / messages: slide up and fade in (delay set per item).
        'bg-rise': {
          '0%': { transform: 'translateY(12px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
        // Typing indicator dots.
        'bg-dot': {
          '0%, 80%, 100%': { transform: 'translateY(0)', opacity: '0.4' },
          '40%': { transform: 'translateY(-4px)', opacity: '1' },
        },
      },
      animation: {
        'bg-pop': 'bg-pop 0.7s cubic-bezier(0.34, 1.56, 0.64, 1) both',
        'bg-breathe': 'bg-breathe 2s ease-in-out 0.7s infinite',
        'bg-orbit': 'bg-orbit 1.1s linear infinite',
        'bg-chat-open': 'bg-chat-open 0.32s cubic-bezier(0.22, 1, 0.36, 1) both',
        'bg-bubble': 'bg-bubble 0.55s cubic-bezier(0.34, 1.56, 0.64, 1) both',
        'bg-rise': 'bg-rise 0.4s cubic-bezier(0.22, 1, 0.36, 1) both',
        'bg-dot': 'bg-dot 1s ease-in-out infinite',
      },
      minHeight: { tap: '44px' },
      minWidth: { tap: '44px' },
    },
  },
};
