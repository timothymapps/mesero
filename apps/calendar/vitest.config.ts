import { defineBaseConfig } from '@mesero/vitest-config';

export default defineBaseConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
