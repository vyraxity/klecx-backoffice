import coreWebVitals from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

/** @type {import('eslint').Linter.Config[]} */
const eslintConfig = [
  {
    ignores: [".next/**", "node_modules/**", "coverage/**", "next-env.d.ts", "playwright-report/**", "test-results/**"],
  },
  ...coreWebVitals,
  ...typescript,
  {
    rules: {
      // Same rule as Klecx (Step 10.1): SQL only through Prisma's query API or
      // tagged templates ($queryRaw`…`), which parameterize every value.
      "no-restricted-properties": [
        "error",
        { property: "$queryRawUnsafe", message: "Use $queryRaw`…` (tagged template): values are parameterized." },
        { property: "$executeRawUnsafe", message: "Use $executeRaw`…` (tagged template): values are parameterized." },
      ],
      // Logs go through `log` (server/log.ts), which redacts secrets and masks emails.
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  {
    // Command-line scripts print to the terminal.
    files: ["scripts/**"],
    rules: { "no-console": "off" },
  },
];

export default eslintConfig;
