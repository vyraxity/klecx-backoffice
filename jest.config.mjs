import nextJest from "next/jest.js";

const createJestConfig = nextJest({ dir: "./" });

/** @type {import('jest').Config} */
const config = {
  // Server code by default; component tests opt into jsdom with a docblock.
  testEnvironment: "node",
  setupFilesAfterEnv: ["<rootDir>/jest.setup.ts"],
  testMatch: ["<rootDir>/__tests__/**/*.test.ts?(x)"],
  moduleNameMapper: {
    "^server-only$": "<rootDir>/test-utils/empty-module.ts",
    "^@/(.*)$": "<rootDir>/$1",
  },
  collectCoverageFrom: ["server/**/*.ts", "lib/**/*.ts", "!**/*.d.ts"],
  coverageProvider: "v8",
  coverageReporters: ["text-summary", "json-summary"],
};

export default createJestConfig(config);
