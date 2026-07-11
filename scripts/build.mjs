import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const distRoot = path.join(root, "dist");
const sourceManifest = JSON.parse(await readFile(path.join(root, "manifest.json"), "utf8"));

const firefoxManifest = {
  ...sourceManifest,
  background: {
    scripts: ["src/shared.js", "src/background.js"]
  },
  browser_specific_settings: {
    gecko: {
      id: "speedy-snail@shiwen.local",
      strict_min_version: "142.0",
      data_collection_permissions: {
        required: ["none"]
      }
    }
  }
};

async function writeTarget(target, manifest) {
  const targetRoot = path.join(distRoot, target);
  await mkdir(targetRoot, { recursive: true });
  await Promise.all([
    cp(path.join(root, "src"), path.join(targetRoot, "src"), { recursive: true }),
    cp(path.join(root, "assets"), path.join(targetRoot, "assets"), { recursive: true })
  ]);
  await writeFile(path.join(targetRoot, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

await rm(distRoot, { recursive: true, force: true });
await Promise.all([
  writeTarget("chromium", sourceManifest),
  writeTarget("firefox", firefoxManifest)
]);

console.log("Built dist/chromium and dist/firefox");
