async (page) => {
  await page.addInitScript(() => {
    const usageStats = {
      totalSavedMs: 372000,
      totalFastForwardMs: 540000,
      sessionCount: 24,
      lastRate: 3,
      lastSavedMs: 18000
    };

    window.chrome = {
      runtime: { lastError: null },
      storage: {
        sync: {
          get: (defaults, callback) => callback({
            ...defaults,
            fastRate: 2,
            triggerCode: "KeyD"
          }),
          set: (values, callback) => callback?.()
        },
        local: {
          get: (defaults, callback) => callback({
            ...defaults,
            speederUsageStats: {
              ...(defaults.speederUsageStats || {}),
              ...usageStats
            }
          }),
          set: (values, callback) => callback?.()
        },
        onChanged: { addListener() {} }
      },
      tabs: {
        query: (query, callback) => callback([{
          id: 1,
          url: "https://www.youtube.com/watch?v=test"
        }]),
        sendMessage: (id, message, callback) => callback?.({ ok: true })
      },
      permissions: {
        contains: (value, callback) => callback(true),
        request: (value, callback) => callback(true),
        remove: (value, callback) => callback(true)
      },
      scripting: {
        getRegisteredContentScripts: (value, callback) => callback([]),
        registerContentScripts: (value, callback) => callback?.(),
        unregisterContentScripts: (value, callback) => callback?.(),
        insertCSS: (value, callback) => callback?.(),
        executeScript: (value, callback) => callback?.([])
      }
    };
  });
  await page.setViewportSize({ width: 336, height: 620 });
  await page.reload();
}
