// What counts as a native change for OTA updates (runtimeVersion policy
// "fingerprint" in app.json). An update only reaches builds whose fingerprint
// matches, so anything native (packages with native code, config plugins,
// app.json fields that prebuild uses) gives a new runtime version and needs a
// new build. package.json scripts and .gitignore don't change the native app,
// so they're left out to avoid needless mismatches.
const { DEFAULT_SOURCE_SKIPS, SourceSkips } = require('@expo/fingerprint');

/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  sourceSkips: DEFAULT_SOURCE_SKIPS | SourceSkips.PackageJsonScriptsAll | SourceSkips.GitIgnore,
};
