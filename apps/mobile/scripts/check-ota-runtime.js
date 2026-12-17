#!/usr/bin/env node
// Runs before `npm run update:preview` / `update:production`.
//
// runtimeVersion.policy is "appVersion", so an OTA update reaches every
// install built from the same app.json version. If the Expo SDK has changed
// since that store build, the update's JS would run against older native code
// and can crash on launch. This refuses the update unless runtime-sdk.json
// records the installed SDK for the current version.

const fs = require("node:fs");
const path = require("node:path");

const root = path.join(path.dirname(require.resolve("../package.json")));
const version = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8")).expo.version;
const sdk = Number(require("expo/package.json").version.split(".")[0]);
const recorded = JSON.parse(fs.readFileSync(path.join(root, "runtime-sdk.json"), "utf8"))[version];

if (recorded === sdk) process.exit(0);

console.error(
  recorded === undefined
    ? `Refusing OTA update: runtime-sdk.json has no entry for version ${version}.\n` +
        `Add "${version}": ${sdk} once a store build of ${version} on SDK ${sdk} exists.`
    : `Refusing OTA update: version ${version} was built on Expo SDK ${recorded}, but this checkout is on SDK ${sdk}.\n` +
        `Bump expo.version in app.json (and package.json), merge to main for a new store build, then record it in runtime-sdk.json.`,
);
process.exit(1);
