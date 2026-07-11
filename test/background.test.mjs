import assert from "node:assert/strict";
import test from "node:test";

test("background startup restores permitted custom sites", async () => {
  await import("../src/shared.js");

  const unregistered = [];
  const registered = [];
  globalThis.chrome = {
    runtime: {
      lastError: null,
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} }
    },
    storage: {
      local: {
        get: (defaults, callback) => callback({
          ...defaults,
          speederCustomOrigins: ["https://example.com"]
        })
      }
    },
    permissions: {
      contains: (permission, callback) => callback(true)
    },
    scripting: {
      getRegisteredContentScripts: (filter, callback) => callback([
        { id: "speeder-site-old" },
        { id: "another-extension-script" }
      ]),
      unregisterContentScripts: (filter, callback) => {
        unregistered.push(...filter.ids);
        callback();
      },
      registerContentScripts: (scripts, callback) => {
        registered.push(...scripts);
        callback();
      }
    }
  };

  await import(`../src/background.js?test=${Date.now()}`);
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.deepEqual(unregistered, ["speeder-site-old"]);
  assert.equal(registered.length, 1);
  assert.deepEqual(registered[0].matches, ["https://example.com/*"]);
  assert.deepEqual(registered[0].js, ["src/shared.js", "src/content.js"]);
});
