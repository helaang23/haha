import firebaseRulesPlugin from "@firebase/eslint-plugin-security-rules";

export default [
  {
    ignores: ["dist/**/*", "node_modules/**/*", "public/**/*", "android/**/*", "proxy/**/*"]
  },
  firebaseRulesPlugin.configs["flat/recommended"]
];
