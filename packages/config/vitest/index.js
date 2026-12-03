import { defineConfig, mergeConfig } from "vitest/config";

/**
 * Shared Vitest config for Mesero packages.
 * Usage: `import { defineBaseConfig } from "@mesero/vitest-config";`
 *        `export default defineBaseConfig();`
 * @param {import("vitest/config").UserConfig} [overrides={}]
 * @returns {import("vitest/config").UserConfig}
 */
export function defineBaseConfig(overrides = {}) {
  return defineConfig(
    mergeConfig(
      {
        test: {
          environment: "node",
          include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
          passWithNoTests: false,
          coverage: {
            provider: "v8",
          },
        },
      },
      overrides,
    ),
  );
}
