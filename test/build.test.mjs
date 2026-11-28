import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function readManifest(target) {
  const contents = await readFile(new URL(`../dist/${target}/manifest.json`, import.meta.url));
  return JSON.parse(contents);
}

test("Chromium build uses a service worker", async () => {
  const manifest = await readManifest("chromium");
  assert.equal(manifest.background.service_worker, "src/background.js");
  assert.equal(manifest.browser_specific_settings, undefined);
});

test("Firefox build uses a background script and stable extension ID", async () => {
  const manifest = await readManifest("firefox");
  assert.deepEqual(manifest.background.scripts, ["src/shared.js", "src/background.js"]);
  assert.equal(manifest.background.service_worker, undefined);
  assert.equal(manifest.browser_specific_settings.gecko.id, "speedy-snail@shiwen.local");
  assert.deepEqual(
    manifest.browser_specific_settings.gecko.data_collection_permissions.required,
    ["none"]
  );
});

test("both builds load shared configuration before content logic", async () => {
  for (const target of ["chromium", "firefox"]) {
    const manifest = await readManifest(target);
    for (const contentScript of manifest.content_scripts) {
      assert.deepEqual(contentScript.js, ["src/shared.js", "src/content.js"]);
    }
    assert.ok(manifest.optional_host_permissions.includes("https://*/*"));
    assert.ok(manifest.content_scripts.some(({ matches }) =>
      matches.includes("https://www.xiaohongshu.com/*")
    ));
  }
});
