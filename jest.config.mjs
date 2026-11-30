import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "./" });

/** @type {import('jest').Config} */
const config = {
  // Server code by default; component tests opt into jsdom with a docblock.
  testEnvironment: "node",
  // Database tests share one database and empty it between tests: one file at a time.
  maxWorkers: 1,
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  testMatch: ["<rootDir>/__tests__/**/*.test.ts?(x)"],
  moduleNameMapper: {
    "^server-only$": "<rootDir>/test-utils/empty-module.ts",
    "^@/(.*)$": "<rootDir>/$1",
    // Prisma's query compiler ships an ES module and a CommonJS twin; Jest needs the latter.
    "^@prisma/client/runtime/(.*)\\.mjs$": "@prisma/client/runtime/$1.js",
  },
  collectCoverageFrom: ["server/**/*.ts", "lib/**/*.ts", "!**/*.d.ts"],
  coverageProvider: "v8",
  coverageReporters: ["text-summary", "json-summary"],
};

// ES-module-only packages that Jest must transform (Better Auth and its dependencies).
const ESM_PACKAGES = [
  "better-auth",
  "@better-auth",
  "@better-fetch",
  "better-call",
  "@noble",
  "jose",
  "nanostores",
  "rou3",
  "uncrypto",
  "defu",
  "kysely",
  "uqr",
];

const createConfig = createJestConfig(config);

export default async function jestConfig() {
  const nextConfig = await createConfig();
  return {
    ...nextConfig,
    transformIgnorePatterns: [
      `[/\\\\]node_modules[/\\\\](?!(${ESM_PACKAGES.join("|")})[/\\\\])`,
      "^.+\\.module\\.(css|sass|scss)$",
    ],
  };
}
