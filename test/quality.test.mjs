import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const contentSource = await readFile(new URL("../src/content.js", import.meta.url), "utf8");

test("automatic quality never operates YouTube menus", () => {
  assert.doesNotMatch(contentSource, /ytp-settings-button|ytp-panel-menu/);
  assert.doesNotMatch(contentSource, /\.click\s*\(/);
});

test("automatic quality uses bounded one-shot sessions", () => {
  assert.doesNotMatch(contentSource, /setInterval\s*\(/);
  assert.match(contentSource, /QUALITY_MAX_ATTEMPTS\s*=\s*3/);
  assert.match(contentSource, /qualityCompletedVideoKey\s*===\s*videoKey/);
});
