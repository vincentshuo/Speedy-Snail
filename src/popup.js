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
    hasShortcutModifier,
    isBuiltInUrl,
    originToPattern,
    sanitizeSettings,
    sanitizeUsageStats
  } = globalThis.SpeederShared;

  const status = document.getElementById("status");
  const siteName = document.getElementById("site-name");
  const siteDetail = document.getElementById("site-detail");
  const siteFeedback = document.getElementById("site-feedback");
  const siteToggle = document.getElementById("site-toggle");
  const qualitySection = document.getElementById("quality-section");
  const qualityToggle = document.getElementById("quality-toggle");
  const triggerKey = document.getElementById("trigger-key");
  const triggerHelp = document.getElementById("trigger-help");
  const resetTrigger = document.getElementById("reset-trigger");
  const resetStats = document.getElementById("reset-stats");
  const speedOptions = Array.from(document.querySelectorAll('input[name="fastRate"]'));
  const settingsFeedback = {
    fastRate: document.getElementById("speed-feedback"),
    triggerCode: document.getElementById("trigger-feedback"),
    autoQuality: document.getElementById("quality-feedback")
  };
  const shortcutHelp = triggerHelp.textContent;
  const arrowKeyNames = {
    ArrowUp: "上方向键",
    ArrowRight: "右方向键",
    ArrowDown: "下方向键",
    ArrowLeft: "左方向键"
  };
  const usageTotalSaved = document.getElementById("usage-total-saved");
  const usageTotalFastForward = document.getElementById("usage-total-fast-forward");
  const usageSessionCount = document.getElementById("usage-session-count");
  const usageLastRate = document.getElementById("usage-last-rate");
  const usageLastSaved = document.getElementById("usage-last-saved");

  let settings = { ...DEFAULT_SETTINGS };
  let settingsReady = false;
  let settingsWriteQueue = Promise.resolve();
  const pendingSettings = new Map();
  let usageStats = { ...DEFAULT_USAGE_STATS };
  let disabledOrigins = [];
  let customOrigins = [];
  let activeTab = null;
  let activeOrigin = null;
  let activeUrl = null;
  let siteEnabled = false;
  let sitePermitted = false;
  let siteReady = false;
  let siteAction = "";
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
    settingsReady = true;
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
    siteReady = true;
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
    sitePermitted = pattern
      ? await callApi(chrome.permissions.contains, chrome.permissions, { origins: [pattern] })
      : false;
    siteEnabled = customOrigins.includes(activeOrigin) && sitePermitted;
  }

  function displayedSetting(key) {
    return pendingSettings.get(key)?.value ?? settings[key];
  }

  function render() {
    speedOptions.forEach((option) => {
      option.checked = Number(option.value) === displayedSetting("fastRate");
      option.disabled = !settingsReady;
    });

    const triggerCode = displayedSetting("triggerCode");
    const keyLabel = formatTriggerCode(triggerCode);
    triggerKey.textContent = isCapturingKey ? "按键…" : keyLabel;
    triggerKey.classList.toggle("is-capturing", isCapturingKey);
    triggerKey.setAttribute(
      "aria-label",
      isCapturingKey ? "正在录入视频快捷键" : `更改视频快捷键，当前为${arrowKeyNames[triggerCode] || keyLabel}`
    );
    const helpText = isCapturingKey ? "按下一个键，或按 Esc 取消。" : shortcutHelp;
    if (triggerHelp.textContent !== helpText) {
      triggerHelp.textContent = helpText;
    }
    triggerKey.disabled = !settingsReady;
    resetTrigger.disabled = !settingsReady;
    qualityToggle.disabled = !settingsReady;
    qualityToggle.setAttribute("aria-checked", String(displayedSetting("autoQuality")));
    qualitySection.hidden = !isYouTubeUrl(activeUrl);

    usageTotalSaved.textContent = formatDuration(usageStats.totalSavedMs);
    usageTotalFastForward.textContent = formatDuration(usageStats.totalFastForwardMs);
    usageSessionCount.textContent = `${usageStats.sessionCount} 次`;
    usageLastRate.textContent = formatRate(usageStats.lastRate);
    usageLastSaved.textContent = formatDuration(usageStats.lastSavedMs);

    renderSite();
  }

  function renderSite() {
    siteToggle.disabled = !siteReady || !activeOrigin;
    siteToggle.setAttribute("aria-disabled", String(Boolean(siteAction)));
    siteToggle.setAttribute("aria-busy", String(Boolean(siteAction)));
    siteToggle.setAttribute("aria-checked", String(siteEnabled));
    if (!siteReady) {
      return;
    }
    if (!activeOrigin) {
      siteName.textContent = "此页面不可用";
      siteDetail.textContent = "打开网页视频后再使用。";
      return;
    }

    const hostname = new URL(activeOrigin).hostname.replace(/^www\./, "");
    siteName.textContent = hostname;
    if (siteAction) {
      siteDetail.textContent = siteAction;
    } else if (isBuiltInUrl(activeUrl)) {
      siteDetail.textContent = siteEnabled ? "内置支持 · 已启用" : "内置支持 · 已停用";
    } else if (sitePermitted) {
      siteDetail.textContent = siteEnabled ? "已启用" : "已授权 · 未启用";
    } else {
      siteDetail.textContent = "尚未授权";
    }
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

  function updateSetting(key, value) {
    const pendingChange = { value };
    const feedback = settingsFeedback[key];
    pendingSettings.set(key, pendingChange);
    feedback.textContent = "";
    showStatus("");
    render();

    settingsWriteQueue = settingsWriteQueue.then(async () => {
      let saved = false;
      try {
        await storageSet(chrome.storage.sync, { [key]: value });
        settings = { ...settings, [key]: value };
        saved = true;
      } catch {
        // Leave the last saved setting in place.
      }

      if (pendingSettings.get(key) !== pendingChange) {
        return;
      }

      pendingSettings.delete(key);
      render();
      if (saved) {
        showStatus("已保存");
      } else {
        feedback.textContent = "保存失败，已恢复上次设置。请重试。";
        if (key === "fastRate" && speedOptions.includes(document.activeElement)) {
          speedOptions.find((option) => option.checked)?.focus();
        }
      }
    });
  }

  async function sendSiteState(enabled) {
    if (!activeTab?.id) {
      return;
    }
    try {
      await callApi(chrome.tabs.sendMessage, chrome.tabs, activeTab.id, {
        type: "speeder:set-site-enabled",
        origin: activeOrigin,
        enabled
      });
    } catch {
      // A newly authorized site has no receiver until its scripts are injected.
    }
  }

  async function registerCustomSite(origin) {
    const id = contentScriptIdForOrigin(origin);
    const registrations = await callApi(
      chrome.scripting.getRegisteredContentScripts,
      chrome.scripting,
      { ids: [id] }
    );
    if (registrations.length) {
      return;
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
      siteFeedback.textContent = "未授予网站权限。再次打开开关可重试。";
      return;
    }

    sitePermitted = true;
    await registerCustomSite(activeOrigin);
    const nextOrigins = [...new Set([...customOrigins, activeOrigin])];
    await storageSet(chrome.storage.local, { [CUSTOM_ORIGINS_KEY]: nextOrigins });
    customOrigins = nextOrigins;
    siteEnabled = true;

    try {
      await injectCurrentTab();
    } catch {
      siteFeedback.textContent = "已启用，但当前页面加载失败。请刷新网页后再试。";
      return;
    }
    await sendSiteState(true);
  }

  async function disableCustomSite() {
    const nextOrigins = customOrigins.filter((origin) => origin !== activeOrigin);
    await storageSet(chrome.storage.local, { [CUSTOM_ORIGINS_KEY]: nextOrigins });
    customOrigins = nextOrigins;
    siteEnabled = false;
    await sendSiteState(false);

    const id = contentScriptIdForOrigin(activeOrigin);
    try {
      await callApi(
        chrome.scripting.unregisterContentScripts,
        chrome.scripting,
        { ids: [id] }
      );
    } catch {
      // Storage now keeps any remaining registration inactive.
    }

    const permissions = { origins: [originToPattern(activeOrigin)] };
    try {
      const removed = await callApi(chrome.permissions.remove, chrome.permissions, permissions);
      sitePermitted = !removed && await callApi(chrome.permissions.contains, chrome.permissions, permissions);
    } catch {
      sitePermitted = true;
    }
    if (sitePermitted) {
      siteFeedback.textContent = "已停用。仍可在浏览器的扩展设置中移除网站权限。";
    }
  }

  async function toggleSite() {
    if (siteToggle.disabled || siteAction) {
      return;
    }

    const wasEnabled = siteEnabled;
    siteAction = wasEnabled ? "正在停用…" : "正在启用…";
    siteFeedback.textContent = "";
    showStatus("");
    renderSite();
    try {
      if (isBuiltInUrl(activeUrl)) {
        const nextOrigins = wasEnabled
          ? [...new Set([...disabledOrigins, activeOrigin])]
          : disabledOrigins.filter((origin) => origin !== activeOrigin);
        await storageSet(chrome.storage.local, { [DISABLED_ORIGINS_KEY]: nextOrigins });
        disabledOrigins = nextOrigins;
        siteEnabled = !wasEnabled;
        await sendSiteState(siteEnabled);
      } else if (wasEnabled) {
        await disableCustomSite();
      } else {
        await enableCustomSite();
      }

      if (siteEnabled !== wasEnabled && !siteFeedback.textContent) {
        showStatus(siteEnabled ? "已在当前网站启用" : "已在当前网站停用");
      }
    } catch {
      siteFeedback.textContent = wasEnabled ? "停用失败。请再试一次。" : "启用失败。请再试一次。";
    } finally {
      siteAction = "";
      renderSite();
    }
  }

  function beginKeyCapture() {
    settingsFeedback.triggerCode.textContent = "";
    isCapturingKey = true;
    render();
    triggerKey.focus();
  }

  function cancelKeyCapture() {
    isCapturingKey = false;
    settingsFeedback.triggerCode.textContent = "";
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

  speedOptions.forEach((option) => {
    option.addEventListener("change", () => {
      updateSetting("fastRate", Number(option.value));
    });
  });

  siteToggle.addEventListener("click", toggleSite);
  qualityToggle.addEventListener("click", () => {
    updateSetting("autoQuality", !displayedSetting("autoQuality"));
  });
  triggerKey.addEventListener("click", beginKeyCapture);
  triggerKey.addEventListener("blur", () => {
    if (isCapturingKey) {
      cancelKeyCapture();
    }
  });
  triggerKey.addEventListener("keydown", (event) => {
    if (!isCapturingKey) {
      return;
    }

    if (event.key === "Tab") {
      cancelKeyCapture();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      cancelKeyCapture();
      return;
    }
    if (event.repeat || event.isComposing) {
      return;
    }
    if (!event.code || hasShortcutModifier(event) || RESERVED_TRIGGER_CODES.has(event.code)) {
      settingsFeedback.triggerCode.textContent = "请按一个键，可用字母、数字或方向键。";
      return;
    }

    isCapturingKey = false;
    updateSetting("triggerCode", event.code);
  });
  resetTrigger.addEventListener("click", () => {
    isCapturingKey = false;
    updateSetting("triggerCode", DEFAULT_SETTINGS.triggerCode);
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
    .catch(() => {
      siteName.textContent = "无法读取当前网站";
      siteDetail.textContent = "请关闭扩展弹窗后重新打开。";
      showStatus("部分设置读取失败。", 3000);
    })
    .finally(() => {
      watchStorage();
      render();
    });
})();
