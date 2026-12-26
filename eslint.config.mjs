import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const config = [
  ...next, ...typescript,
  { ignores: [".next/**", ".data/**", "next-env.d.ts"] },
  { files: ["tests/**", "e2e/**", "src/app/cases/**/replay/**"], rules: { "@typescript-eslint/no-explicit-any": "off" } },
];
export default config;
