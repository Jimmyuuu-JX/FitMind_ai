import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "**/.pnpm-store/**",
      "**/.vercel/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["client/src/**/*.{ts,tsx}", "client/vite.config.ts"],
    languageOptions: {
      globals: {
        ...globals.browser,
      },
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
    },
  },
  {
    // UI_SPEC 1.1: components do not hardcode colors. Values live in
    // theme/tokens.ts and its test (both .ts, so outside this glob) and are
    // read through theme.colors. Tests may name a color to assert on it.
    files: ["client/src/**/*.tsx"],
    ignores: ["client/src/**/*.test.tsx"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/#[0-9a-fA-F]{3,8}\\b/]",
          message:
            "Do not hardcode hex colors in components. Use theme.colors from useTheme().",
        },
        {
          selector: "TemplateElement[value.raw=/#[0-9a-fA-F]{3,8}\\b/]",
          message:
            "Do not hardcode hex colors in components. Use theme.colors from useTheme().",
        },
        {
          selector: "Literal[value=/\\b(rgba?|hsla?)\\(/]",
          message:
            "Do not hardcode rgb()/hsl() colors in components. Use theme.colors, or withAlpha() from theme/tokens.",
        },
        {
          selector: "TemplateElement[value.raw=/\\b(rgba?|hsla?)\\(/]",
          message:
            "Do not hardcode rgb()/hsl() colors in components. Use theme.colors, or withAlpha() from theme/tokens.",
        },
      ],
    },
  },
  {
    files: ["server/src/**/*.ts", "shared/src/**/*.ts"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ["eslint.config.js"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    // Client-side tooling that runs in Node, not in the browser. Without this
    // the browser block above claims these files and every `process`/`console`
    // is an undefined global.
    files: ["client/scripts/**/*.{js,mjs,cjs}"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    files: ["server/pgmigrate.config.cjs"],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
);
