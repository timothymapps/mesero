import base from '@mesero/eslint-config';
import globals from 'globals';

export default [
  ...base,
  { ignores: ['src/generated/**', 'next-env.d.ts', 'public/**'] },
  { files: ['src/**/*.{ts,tsx}'], languageOptions: { globals: { ...globals.browser } } },
];
