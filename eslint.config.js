import ts from "typescript-eslint";
export default [
  { ignores: ["**/.astro/**", "**/dist/**", "**/.wrangler/**"] },
  ...ts.configs.recommended,
  { files: ["**/*.tsx"], languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } },
];
