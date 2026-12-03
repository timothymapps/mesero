import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * Shared ESLint 9 flat config for Mesero packages.
 * Usage in a package: `export { default } from "@mesero/eslint-config";`
 * or `import config from "@mesero/eslint-config"; export default config;`
 */
export default tseslint.config(
  js.configs.recommended,
  tseslint.configs.recommended,
  prettier,
  {
    ignores: ["dist/**", ".next/**", "node_modules/**", "coverage/**"],
  },
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_" },
      ],
      "no-console": ["warn", { allow: ["warn", "error"] }],
    },
  },
);
