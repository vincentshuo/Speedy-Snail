(() => {
  "use strict";

  const {
    CUSTOM_ORIGINS_KEY,
    DEFAULT_SETTINGS,
    DEFAULT_USAGE_STATS,
    DISABLED_ORIGINS_KEY,
    RESERVED_TRIGGER_CODES,
    USAGE_STATS_KEY,
    contentScriptIdForOrigin,
    formatDuration,
    formatRate,
    formatTriggerCode,
    getHttpOrigin,
    isBuiltInUrl,
    originToPattern,
    sanitizeSettings,
    sanitizeUsageStats
  } = globalThis.SpeederShared;

  const speedValue = document.getElementById("speed-value");
  const status = document.getElementById("status");
  const siteName = document.getElementById("site-name");
  const siteDetail = document.getElementById("site-detail");
  const siteToggle = document.getElementById("site-toggle");
  const qualitySection = document.getElementById("quality-section");
  const qualityToggle = document.getElementById("quality-toggle");
  const triggerKey = document.getElementById("trigger-key");
  const resetTrigger = document.getElementById("reset-trigger");
  const resetStats = document.getElementById("reset-stats");
  const speedButtons = Array.from(document.querySelectorAll(".speed-option"));
  const usageTotalSaved = document.getElementById("usage-total-saved");
  const usageTotalFastForward = document.getElementById("usage-total-fast-forward");
  const usageSessionCount = document.getElementById("usage-session-count");
  const usageLastRate = document.getElementById("usage-last-rate");
  const usageLastSaved = document.getElementById("usage-last-saved");

  let settings = { ...DEFAULT_SETTINGS };
  let usageStats = { ...DEFAULT_USAGE_STATS };
  let disabledOrigins = [];
  let customOrigins = [];
  let activeTab = null;
  let activeOrigin = null;
  let activeUrl = null;
  let siteEnabled = false;
  let isCapturingKey = false;
  let statusTimer = null;
  let resetStatsTimer = null;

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

  function storageGet(area, defaults) {
    return callApi(area.get, area, defaults);
  }

  function storageSet(area, values) {
    return callApi(area.set, area, values);
  }

  async function readState() {
    const [storedSettings, storedStats, storedSiteState, tabs] = await Promise.all([
      storageGet(chrome.storage.sync, DEFAULT_SETTINGS),
      storageGet(chrome.storage.local, { [USAGE_STATS_KEY]: DEFAULT_USAGE_STATS }),
      storageGet(chrome.storage.local, {
        [DISABLED_ORIGINS_KEY]: [],
        [CUSTOM_ORIGINS_KEY]: []
      }),
      callApi(chrome.tabs.query, chrome.tabs, { active: true, currentWindow: true })
    ]);

    settings = sanitizeSettings(storedSettings);
    usageStats = sanitizeUsageStats(storedStats[USAGE_STATS_KEY]);
    disabledOrigins = Array.isArray(storedSiteState[DISABLED_ORIGINS_KEY])
      ? storedSiteState[DISABLED_ORIGINS_KEY]
      : [];
    customOrigins = Array.isArray(storedSiteState[CUSTOM_ORIGINS_KEY])
      ? storedSiteState[CUSTOM_ORIGINS_KEY]
      : [];
    activeTab = tabs[0] || null;
    activeUrl = activeTab?.url || null;
    activeOrigin = getHttpOrigin(activeUrl);

    await refreshSiteEnabled();
  }

  async function refreshSiteEnabled() {
    if (!activeOrigin) {
      siteEnabled = false;
      return;
    }

    if (isBuiltInUrl(activeUrl)) {
      siteEnabled = !disabledOrigins.includes(activeOrigin);
      return;
    }

    const pattern = originToPattern(activeOrigin);
    const permitted = pattern
      ? await callApi(chrome.permissions.contains, chrome.permissions, { origins: [pattern] })
      : false;
    siteEnabled = customOrigins.includes(activeOrigin) && permitted;
  }

  function render() {
    speedValue.textContent = formatRate(settings.fastRate);
    speedButtons.forEach((button) => {
      const selected = Number(button.dataset.rate) === settings.fastRate;
      button.setAttribute("aria-checked", String(selected));
      button.tabIndex = selected ? 0 : -1;
    });

    triggerKey.textContent = isCapturingKey ? "按键…" : formatTriggerCode(settings.triggerCode);
    triggerKey.classList.toggle("is-capturing", isCapturingKey);
    qualityToggle.setAttribute("aria-checked", String(settings.autoQuality));
    qualitySection.hidden = !isYouTubeUrl(activeUrl);

    usageTotalSaved.textContent = formatDuration(usageStats.totalSavedMs);
    usageTotalFastForward.textContent = formatDuration(usageStats.totalFastForwardMs);
    usageSessionCount.textContent = `${usageStats.sessionCount} 次`;
    usageLastRate.textContent = formatRate(usageStats.lastRate);
    usageLastSaved.textContent = formatDuration(usageStats.lastSavedMs);

    renderSite();
  }

  function renderSite() {
    if (!activeOrigin) {
      siteName.textContent = "此页面不可用";
      siteDetail.textContent = "";
      siteToggle.disabled = true;
      siteToggle.setAttribute("aria-checked", "false");
      return;
    }

    const hostname = new URL(activeOrigin).hostname.replace(/^www\./, "");
    siteName.textContent = hostname;
    siteDetail.textContent = isBuiltInUrl(activeUrl)
      ? siteEnabled ? "内置支持 · 已启用" : "内置支持 · 已停用"
      : siteEnabled ? "已获得当前网站权限" : "尚未授权";
    siteToggle.disabled = false;
    siteToggle.setAttribute("aria-checked", String(siteEnabled));
  }

  function isYouTubeUrl(value) {
    try {
      return new URL(value).hostname === "www.youtube.com";
    } catch {
      return false;
    }
  }

  function showStatus(message, duration = 1800) {
    status.textContent = message;
    if (statusTimer) {
      window.clearTimeout(statusTimer);
    }
    statusTimer = window.setTimeout(() => {
      status.textContent = "";
    }, duration);
  }

  async function updateSettings(nextSettings) {
    settings = sanitizeSettings({ ...settings, ...nextSettings });
    render();
    await storageSet(chrome.storage.sync, settings);
    showStatus("已保存");
  }

  async function sendSiteState(enabled) {
    if (!activeTab?.id) {
      return;
    }
    try {
      await callApi(chrome.tabs.sendMessage, chrome.tabs, activeTab.id, {
        type: "speeder:set-site-enabled",
        enabled
      });
    } catch {
      // A newly authorized site has no receiver until its scripts are injected.
    }
  }

  async function registerCustomSite(origin) {
    const id = contentScriptIdForOrigin(origin);
    try {
      await callApi(
        chrome.scripting.unregisterContentScripts,
        chrome.scripting,
        { ids: [id] }
      );
    } catch {
      // The first registration has nothing to remove.
    }

    await callApi(
      chrome.scripting.registerContentScripts,
      chrome.scripting,
      [{
        id,
        matches: [originToPattern(origin)],
        js: ["src/shared.js", "src/content.js"],
        css: ["src/styles.css"],
        allFrames: true,
        persistAcrossSessions: true,
        runAt: "document_start"
      }]
    );
  }

  async function injectCurrentTab() {
    if (!activeTab?.id) {
      return;
    }
    await callApi(chrome.scripting.insertCSS, chrome.scripting, {
      target: { tabId: activeTab.id, allFrames: true },
      files: ["src/styles.css"]
    });
    await callApi(chrome.scripting.executeScript, chrome.scripting, {
      target: { tabId: activeTab.id, allFrames: true },
      files: ["src/shared.js", "src/content.js"]
    });
  }

  async function enableCustomSite() {
    const pattern = originToPattern(activeOrigin);
    const granted = await callApi(
      chrome.permissions.request,
      chrome.permissions,
      { origins: [pattern] }
    );
    if (!granted) {
      showStatus("未授予当前网站权限");
      return false;
    }

    customOrigins = [...new Set([...customOrigins, activeOrigin])];
    await storageSet(chrome.storage.local, { [CUSTOM_ORIGINS_KEY]: customOrigins });
    await registerCustomSite(activeOrigin);
    await injectCurrentTab();
    return true;
  }

  async function disableCustomSite() {
    await sendSiteState(false);
    const id = contentScriptIdForOrigin(activeOrigin);
    try {
      await callApi(
        chrome.scripting.unregisterContentScripts,
        chrome.scripting,
        { ids: [id] }
      );
    } catch {
      // The registration may already have been cleared by the browser.
    }

    customOrigins = customOrigins.filter((origin) => origin !== activeOrigin);
    await storageSet(chrome.storage.local, { [CUSTOM_ORIGINS_KEY]: customOrigins });
    await callApi(
      chrome.permissions.remove,
      chrome.permissions,
      { origins: [originToPattern(activeOrigin)] }
    );
  }

  async function toggleSite() {
    if (!activeOrigin || siteToggle.disabled) {
      return;
    }

    siteToggle.disabled = true;
    try {
      if (isBuiltInUrl(activeUrl)) {
        siteEnabled = !siteEnabled;
        disabledOrigins = siteEnabled
          ? disabledOrigins.filter((origin) => origin !== activeOrigin)
          : [...new Set([...disabledOrigins, activeOrigin])];
        await storageSet(chrome.storage.local, { [DISABLED_ORIGINS_KEY]: disabledOrigins });
        await sendSiteState(siteEnabled);
      } else if (siteEnabled) {
        await disableCustomSite();
        siteEnabled = false;
      } else {
        siteEnabled = await enableCustomSite();
      }

      render();
      showStatus(siteEnabled ? "已在当前网站启用" : "已在当前网站停用");
    } catch (error) {
      showStatus(error instanceof Error ? error.message : "操作失败", 3000);
    } finally {
      siteToggle.disabled = false;
    }
  }

  function beginKeyCapture() {
    isCapturingKey = true;
    render();
    triggerKey.focus();
  }

  function cancelKeyCapture() {
    isCapturingKey = false;
    render();
  }

  function watchStorage() {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "sync") {
        const changedSettings = Object.fromEntries(
          Object.entries(changes).map(([key, change]) => [key, change.newValue])
        );
        settings = sanitizeSettings({ ...settings, ...changedSettings });
      }
      if (areaName === "local" && changes[USAGE_STATS_KEY]) {
        usageStats = sanitizeUsageStats(changes[USAGE_STATS_KEY].newValue);
      }
      render();
    });
  }

  speedButtons.forEach((button) => {
    button.addEventListener("click", () => {
      updateSettings({ fastRate: Number(button.dataset.rate) });
    });
  });

  siteToggle.addEventListener("click", toggleSite);
  qualityToggle.addEventListener("click", () => {
    updateSettings({ autoQuality: !settings.autoQuality });
  });
  triggerKey.addEventListener("click", beginKeyCapture);
  triggerKey.addEventListener("keydown", (event) => {
    if (!isCapturingKey) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (event.code === "Escape") {
      cancelKeyCapture();
      return;
    }
    if (RESERVED_TRIGGER_CODES.has(event.code)) {
      showStatus("请选择非修饰键");
      return;
    }

    isCapturingKey = false;
    updateSettings({ triggerCode: event.code });
  });
  resetTrigger.addEventListener("click", () => {
    isCapturingKey = false;
    updateSettings({ triggerCode: DEFAULT_SETTINGS.triggerCode });
  });
  resetStats.addEventListener("click", async () => {
    if (!resetStats.classList.contains("is-armed")) {
      resetStats.classList.add("is-armed");
      resetStats.textContent = "再次点击确认";
      window.clearTimeout(resetStatsTimer);
      resetStatsTimer = window.setTimeout(() => {
        resetStats.classList.remove("is-armed");
        resetStats.textContent = "清零统计";
      }, 2400);
      return;
    }

    usageStats = { ...DEFAULT_USAGE_STATS };
    await storageSet(chrome.storage.local, { [USAGE_STATS_KEY]: usageStats });
    resetStats.classList.remove("is-armed");
    resetStats.textContent = "清零统计";
    render();
    showStatus("统计已清零");
  });

  readState()
    .then(() => {
      watchStorage();
      render();
    })
    .catch((error) => {
      render();
      showStatus(error instanceof Error ? error.message : "读取设置失败", 3000);
    });
})();
