import { fileURLToPath } from 'node:url';
import { defineBaseConfig } from '@mesero/vitest-config';

const srcDir = fileURLToPath(new URL('./src/', import.meta.url));

// Mirrors tsconfig `baseUrl: ./src` so `lib/...`, `components/...`, `constants/...` and `server/...` resolve in tests.
export default defineBaseConfig({
  resolve: {
    alias: [{ find: /^(lib|components|constants|server)\//, replacement: `${srcDir}$1/` }],
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
