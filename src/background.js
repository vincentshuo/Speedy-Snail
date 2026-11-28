(() => {
  "use strict";

  if (!globalThis.SpeederShared && typeof importScripts === "function") {
    importScripts("shared.js");
  }

  const {
    CUSTOM_ORIGINS_KEY,
    contentScriptIdForOrigin,
    isBuiltInUrl,
    originToPattern
  } = globalThis.SpeederShared;

  function callApi(method, context, ...args) {
    return new Promise((resolve, reject) => {
      method.call(context, ...args, (result) => {
        const error = chrome.runtime.lastError;
        if (error) {
          reject(new Error(error.message));
        } else {
          resolve(result);
        }
      });
    });
  }

  async function readCustomOrigins() {
    const items = await callApi(
      chrome.storage.local.get,
      chrome.storage.local,
      { [CUSTOM_ORIGINS_KEY]: [] }
    );
    return Array.isArray(items[CUSTOM_ORIGINS_KEY]) ? items[CUSTOM_ORIGINS_KEY] : [];
  }

  async function hasOriginPermission(origin) {
    const pattern = originToPattern(origin);
    return pattern
      ? callApi(chrome.permissions.contains, chrome.permissions, { origins: [pattern] })
      : false;
  }

  async function reconcileCustomSites() {
    if (!chrome.scripting?.getRegisteredContentScripts) {
      return;
    }

    const registrations = await callApi(
      chrome.scripting.getRegisteredContentScripts,
      chrome.scripting,
      {}
    );
    const existingIds = registrations
      .map((registration) => registration.id)
      .filter((id) => id.startsWith("speeder-site-"));

    if (existingIds.length) {
      await callApi(
        chrome.scripting.unregisterContentScripts,
        chrome.scripting,
        { ids: existingIds }
      );
    }

    const origins = await readCustomOrigins();
    const permittedOrigins = [];
    for (const origin of origins) {
      if (!isBuiltInUrl(origin) && await hasOriginPermission(origin)) {
        permittedOrigins.push(origin);
      }
    }

    if (!permittedOrigins.length) {
      return;
    }

    await callApi(
      chrome.scripting.registerContentScripts,
      chrome.scripting,
      permittedOrigins.map((origin) => ({
        id: contentScriptIdForOrigin(origin),
        matches: [originToPattern(origin)],
        js: ["src/shared.js", "src/content.js"],
        css: ["src/styles.css"],
        allFrames: true,
        persistAcrossSessions: true,
        runAt: "document_start"
      }))
    );
  }

  function reconcileQuietly() {
    reconcileCustomSites().catch(() => {});
  }

  chrome.runtime.onInstalled.addListener(reconcileQuietly);
  chrome.runtime.onStartup.addListener(reconcileQuietly);
  reconcileQuietly();
})();
