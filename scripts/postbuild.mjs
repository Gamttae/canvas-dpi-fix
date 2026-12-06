import { mkdir, writeFile } from "node:fs/promises";

// Node decides between ESM and CJS from the nearest package.json. The root
// package is `"type": "module"`, so the CommonJS build needs its own marker.
const targets = [
  ["dist/esm/package.json", { type: "module" }],
  ["dist/cjs/package.json", { type: "commonjs" }],
];

for (const [path, contents] of targets) {
  const url = new URL(`../${path}`, import.meta.url);
  await mkdir(new URL(".", url), { recursive: true });
  await writeFile(url, `${JSON.stringify(contents, null, 2)}\n`, "utf8");
}

console.log("wrote dist/esm/package.json and dist/cjs/package.json");
