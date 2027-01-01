import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";
import tseslint from "typescript-eslint";

/** Flat ESLint config for the TanStack Start app-builder template. */
export default tseslint.config(
  {
    ignores: [
      "dist/**",
      ".output/**",
      ".vercel/**",
      ".nitro/**",
      "node_modules/**",
      "src/routeTree.gen.ts",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs,cjs}"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": [
        "warn",
        { allowConstantExport: true },
      ],
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  // These files export helpers next to components on purpose (shared constants, server-only image
  // renderers). That only costs a full reload instead of hot reload in dev, so the rule is off here.
  {
    files: [
      "src/components/{contest-desk,desk-layout,lazy-views,leaderboard,legal,platform-board,pnl-curve,profile-parts,season-public,swap-status}.tsx",
      "src/components/pro/pro-parts.tsx",
      "src/lib/share-image.server.tsx",
    ],
    rules: { "react-refresh/only-export-components": "off" },
  },
  // Browser extension (plain scripts, Chrome extension APIs).
  {
    files: ["extension/**/*.js"],
    languageOptions: { globals: { ...globals.browser, chrome: "readonly" } },
  },
  // Disable rules that conflict with Prettier formatting.
  prettier,
);
