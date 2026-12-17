// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    // eslint-config-expo 58 turns on the React Compiler lint rules from
    // eslint-plugin-react-hooks 7. The app does not use the compiler and these
    // patterns work as written, so they stay off rather than rewriting working
    // screens during a dependency upgrade.
    rules: {
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/refs": "off",
      "react-hooks/immutability": "off",
      "react-hooks/globals": "off",
    },
  },
  {
    ignores: ["dist/*", "ios/*", "android/*", ".expo/*"],
  },
]);
