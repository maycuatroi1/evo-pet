import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "package.json"));
const bundled = require("expo/bundledNativeModules.json");
const problems = [];

function majorMinor(range) {
  const m = /(\d+)\.(\d+)/.exec(range);
  return m ? `${m[1]}.${m[2]}` : range;
}

for (const file of ["package.json", "../packages/pip/package.json"]) {
  const pkg = JSON.parse(readFileSync(join(root, file), "utf8"));
  for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const expected = bundled[name];
    if (expected && majorMinor(expected) !== majorMinor(range)) {
      problems.push(`${file}: ${name} is ${range}, the Expo SDK expects ${expected}`);
    }
  }
}

const frame = readFileSync(join(root, "src/components/VisualFrame.tsx"), "utf8");
for (const prop of ["onMessage", "injectedJavaScript", "injectedJavaScriptBeforeContentLoaded", "injectedJavaScriptObject", "webviewDebuggingEnabled"]) {
  if (new RegExp(`\\b${prop}\\b`).test(frame)) problems.push(`VisualFrame.tsx: ${prop} would give visuals a bridge to the app`);
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("expo versions and visual sandbox: ok");
