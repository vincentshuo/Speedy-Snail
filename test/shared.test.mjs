import assert from "node:assert/strict";
import test from "node:test";

await import("../src/shared.js");

const shared = globalThis.SpeederShared;

test("settings are sanitized to supported values", () => {
  assert.deepEqual(shared.sanitizeSettings({
    fastRate: "2",
    autoQuality: false,
    triggerCode: "KeyD"
  }), {
    fastRate: 2,
    autoQuality: false,
    triggerCode: "KeyD"
  });

  assert.deepEqual(shared.sanitizeSettings({
    fastRate: 9,
    autoQuality: "yes",
    triggerCode: "ShiftLeft"
  }), shared.DEFAULT_SETTINGS);
});

test("site helpers distinguish built-in and opt-in origins", () => {
  assert.equal(shared.isBuiltInUrl("https://www.youtube.com/watch?v=1"), true);
  assert.equal(shared.isBuiltInUrl("https://www.xiaohongshu.com/red_video"), true);
  assert.equal(shared.isBuiltInUrl("https://creator.xiaohongshu.com/"), false);
  assert.equal(shared.isBuiltInUrl("https://learn.masterclass.com/lesson"), true);
  assert.equal(shared.isBuiltInUrl("http://www.youtube.com/watch?v=1"), false);
  assert.equal(shared.isBuiltInUrl("https://example.com/video"), false);
  assert.equal(shared.getHttpOrigin("https://example.com:8443/video"), "https://example.com:8443");
  assert.equal(shared.originToPattern("https://example.com:8443"), "https://example.com/*");
});

test("dynamic content script IDs are stable and valid", () => {
  const first = shared.contentScriptIdForOrigin("https://example.com");
  const second = shared.contentScriptIdForOrigin("https://example.com");
  assert.equal(first, second);
  assert.match(first, /^speeder-site-[a-z0-9]+$/);
});

test("usage values are clamped and formatted", () => {
  const stats = shared.sanitizeUsageStats({
    totalSavedMs: -100,
    sessionCount: 1.6,
    lastRate: "3"
  });
  assert.equal(stats.totalSavedMs, 0);
  assert.equal(stats.sessionCount, 2);
  assert.equal(stats.lastRate, 3);
  assert.equal(shared.formatDuration(65_000), "1分05秒");
  assert.equal(shared.formatRate(1.5), "1.5x");
  assert.equal(shared.formatTriggerCode("ArrowRight"), "→");
});
