import type { Config } from 'tailwindcss';
import plugin from 'tailwindcss/plugin';
import animate from 'tailwindcss-animate';

/** A colour backed by a CSS variable of space-separated RGB channels (declared in `src/styles/global.css`). */
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

/** A motion token (declared in the `:root` block of `src/styles/global.css`, see docs/plan/design.md "Motion"). */
const m = (name: string) => `var(--motion-${name})`;

/**
 * Transition presets (T1810): `transition-motion-colors|shadow|transform` set the property, the duration and the
 * easing together, so components do not repeat the numbers. Use them instead of `transition-colors` and friends.
 */
const motionPresets = plugin(({ addUtilities }) => {
  const preset = (property: string, duration: string, easing: string) => ({
    transitionProperty: property,
    transitionDuration: m(`duration-${duration}`),
    transitionTimingFunction: m(`ease-${easing}`),
  });
  addUtilities({
    '.transition-motion-colors': preset(
      'color, background-color, border-color, fill, stroke, text-decoration-color',
      'fast',
      'standard',
    ),
    '.transition-motion-shadow': preset('box-shadow', 'base', 'standard'),
    '.transition-motion-transform': preset('transform', 'base', 'standard'),
    // Interactive surfaces (T1812): buttons and cards press, lift and recolour together. Fast, so a press feels immediate.
    '.transition-motion-control': preset('color, background-color, border-color, box-shadow, transform', 'fast', 'standard'),
  });
});

// shadcn/ui on Tailwind 3.4 with a CSS-variable theme. Token values live in `src/styles/tokens.ts` and the `:root`
// block of `src/styles/global.css` (kept in step by `tokens.test.ts`). Tailwind's default radii and colours are
// kept so existing screens look the same until later M12 cards move them to these tokens.
const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        // shadcn/ui roles.
        border: v('border'),
        input: v('input'),
        ring: v('ring'),
        background: v('background'),
        foreground: v('foreground'),
        primary: { DEFAULT: v('primary'), foreground: v('primary-foreground'), hover: v('primary-hover') },
        secondary: { DEFAULT: v('secondary'), foreground: v('secondary-foreground') },
        destructive: {
          DEFAULT: v('destructive'),
          foreground: v('destructive-foreground'),
          hover: v('destructive-hover'),
        },
        marketing: { DEFAULT: v('marketing'), foreground: v('marketing-foreground'), hover: v('marketing-hover') },
        muted: { DEFAULT: v('muted'), foreground: v('muted-foreground') },
        accent: { DEFAULT: v('accent'), foreground: v('accent-foreground') },
        popover: { DEFAULT: v('popover'), foreground: v('popover-foreground') },
        card: { DEFAULT: v('card'), foreground: v('card-foreground') },
        // Style-guide names, for code that speaks in brand terms rather than shadcn roles.
        canvas: v('background'),
        surface: v('card'),
        warm: v('muted'),
        ink: v('ink'),
        divider: v('border'),
        control: v('input'),
        flag: { DEFAULT: v('marketing'), hover: v('marketing-hover') },
        cobalt: { DEFAULT: v('primary'), hover: v('primary-hover') },
        terracotta: v('terracotta'),
        status: {
          open: { DEFAULT: v('status-open'), foreground: v('status-open-foreground') },
          confirmed: { DEFAULT: v('status-confirmed'), foreground: v('status-confirmed-foreground') },
          pending: { DEFAULT: v('status-pending'), foreground: v('status-pending-foreground') },
          cancelled: { DEFAULT: v('status-cancelled'), foreground: v('status-cancelled-foreground') },
        },
      },
      borderRadius: {
        control: 'var(--radius)', // 10 px: inputs, buttons, menus
        panel: 'var(--radius-panel)', // 16 px: cards, dialogs
      },
      boxShadow: {
        soft: '0 1px 2px rgb(20 39 71 / 0.06), 0 2px 8px rgb(20 39 71 / 0.06)',
        overlay: '0 8px 24px rgb(20 39 71 / 0.16), 0 2px 6px rgb(20 39 71 / 0.08)',
      },
      fontFamily: {
        sans: ['var(--font-instrument-sans)', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
        display: ['var(--font-fraunces)', 'Georgia', 'serif'],
      },
      spacing: {
        control: '3rem', // 48 px minimum control height (`min-h-control`, `h-control`)
      },
      minHeight: {
        control: '3rem',
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
        'gradient-conic': 'conic-gradient(from 180deg at 50% 50%, var(--tw-gradient-stops))',
      },
      // Motion (T1810). `duration-fast|base|slow` and `ease-standard|emphasized-in|emphasized-out`.
      transitionDuration: {
        fast: m('duration-fast'),
        base: m('duration-base'),
        slow: m('duration-slow'),
      },
      transitionTimingFunction: {
        standard: m('ease-standard'),
        'emphasized-in': m('ease-emphasized-in'),
        'emphasized-out': m('ease-emphasized-out'),
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': { from: { opacity: '0', transform: 'translateY(8px)' }, to: { opacity: '1', transform: 'none' } },
        'scale-in': { from: { opacity: '0', transform: 'scale(0.96)' }, to: { opacity: '1', transform: 'none' } },
      },
      // No fill-mode: the end keyframe equals the element's resting style, so nothing is held after the animation.
      animation: {
        'fade-in': `fade-in ${m('duration-base')} ${m('ease-emphasized-in')}`,
        'slide-up': `slide-up ${m('duration-slow')} ${m('ease-emphasized-in')}`,
        'scale-in': `scale-in ${m('duration-base')} ${m('ease-emphasized-in')}`,
      },
    },
  },
  plugins: [animate, motionPresets],
};
export default config;
