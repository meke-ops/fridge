import { defineConfig } from "vitest/config";

// Default environment is edge-runtime because that is what convex-test
// recommends (it approximates the Convex V8 runtime). Tests for "use node"
// modules opt into node with a `// @vitest-environment node` docblock.
export default defineConfig({
  test: {
    environment: "edge-runtime",
    exclude: ["**/node_modules/**", "**/.stryker-tmp/**"],
    server: { deps: { inline: ["convex-test"] } },
    coverage: {
      provider: "v8",
      include: ["convex/model/**/*.ts"],
      thresholds: {
        lines: 85,
        functions: 85,
        branches: 85,
        statements: 85,
      },
    },
  },
});
