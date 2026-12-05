import tsParser from "@typescript-eslint/parser";
import tsPlugin from "@typescript-eslint/eslint-plugin";

export default [
  {
    files: ["server/**/*.ts"],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: "latest",
        sourceType: "module",
      },
    },
    plugins: {
      "@typescript-eslint": tsPlugin,
    },
    rules: {
      // ── Logging ────────────────────────────────────────────────────────────
      // Warn on bare console.* across legacy server files (server/logger.ts
      // installs global PII scrubbing in production; prefer structured logger
      // for new code without blocking CI on existing legacy console calls).
      "no-console": "warn",

      // ── Type safety ────────────────────────────────────────────────────────
      // Warn on `: any` — prevents NEW type safety regressions without blocking CI
      // on the existing 6,192 legacy violations (upgrade to "error" progressively).
      "@typescript-eslint/no-explicit-any": "warn",

      // Flag unused variables (errors masked by : any are a common source of bugs)
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],

      // ── Correctness ────────────────────────────────────────────────────────
      // Require === instead of == (critical on a financial platform)
      "eqeqeq": ["error", "always", { null: "ignore" }],
    },
  },

  // ── CLI, seed, and boot scripts — console output is intentional ──────────
  {
    files: ["server/scripts/**/*.ts", "server/startup/**/*.ts", "server/test-*.ts"],
    rules: {
      "no-console": "off",
    },
  },

  // ── Test files — relax strict rules ──────────────────────────────────────
  {
    files: ["tests/**/*.ts", "server/tests/**/*.ts", "**/*.spec.ts", "**/*.test.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "no-console": "off",
    },
  },
];
