(() => {
  "use strict";

  if (globalThis.__speedySnailLoaded) {
    return;
  }
  globalThis.__speedySnailLoaded = true;

  const {
    DEFAULT_SETTINGS,
    DEFAULT_USAGE_STATS,
    DISABLED_ORIGINS_KEY,
    USAGE_STATS_KEY,
    sanitizeSettings,
    sanitizeUsageStats
  } = globalThis.SpeederShared;
  const HOLD_DELAY_MS = 250;
  const SEEK_SECONDS = 5;
  const OVERLAY_ID = "speeder-long-press-overlay";
  const PAGE_SCRIPT_ID = "speeder-page-quality-bridge";
  const QUALITY_APPLY_DELAY_MS = 700;
  const QUALITY_CHECK_INTERVAL_MS = 6000;
  const QUALITY_RESULT_TIMEOUT_MS = 1200;
  const QUALITIES = [
    "tiny",
    "small",
    "medium",
    "large",
    "hd720",
    "hd1080",
    "hd1440",
    "hd2160",
    "hd2880",
    "highres"
  ];
  const isYouTube = window.location.hostname === "www.youtube.com";

  let settings = { ...DEFAULT_SETTINGS };
  let holdTimer = null;
  let triggerDown = false;
  let fastForwarding = false;
  let savedPlaybackRate = null;
  let activeVideo = null;
  let fastForwardStartedAt = 0;
  let fastForwardStartCurrentTime = 0;
  let fastForwardBaseRate = 1;
  let fastForwardAppliedRate = DEFAULT_SETTINGS.fastRate;
  let qualityTimer = null;
  let qualityApplyTimer = null;
  let qualityApplyInFlight = false;
  let qualityRequestId = 0;
  let pageBridgeReady = false;
  let pageBridgePromise = null;
  let usageStatsWriteQueue = Promise.resolve();
  let siteEnabled = false;
  let listenersAttached = false;

  const editableSelector = [
    "input",
    "textarea",
    "select",
    "[contenteditable='']",
    "[contenteditable='true']"
  ].join(",");

  function isEditableTarget(target) {
    if (!(target instanceof Element)) {
      return false;
    }

    return target.isContentEditable || Boolean(target.closest(editableSelector));
  }

  function shouldHandleTrigger(event) {
    return (
      siteEnabled &&
      event.code === settings.triggerCode &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      !isEditableTarget(event.target) &&
      Boolean(getVideo())
    );
  }

  function getVideo() {
    const videos = Array.from(document.querySelectorAll("video"));
    const rankedVideos = videos
      .map((video, index) => ({
        video,
        index,
        score: getVideoScore(video)
      }))
      .sort((left, right) => right.score - left.score || left.index - right.index);

    return rankedVideos[0]?.video || null;
  }

  function getVideoScore(video) {
    const rect = video.getBoundingClientRect();
    const hasVisibleArea = rect.width > 1 && rect.height > 1;
    const visibleArea = hasVisibleArea ? rect.width * rect.height : 0;
    const style = window.getComputedStyle(video);
    const isVisible =
      hasVisibleArea &&
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      Number(style.opacity) !== 0;
    const intersectsViewport =
      isVisible &&
      rect.bottom > 0 &&
      rect.right > 0 &&
      rect.top < window.innerHeight &&
      rect.left < window.innerWidth;

    let score = 0;

    if (!video.paused && !video.ended) {
      score += 1000;
    }

    if (video.readyState > 0) {
      score += 300;
    }

    if (isVisible) {
      score += 200;
    }

    if (intersectsViewport) {
      score += 200;
    }

    if (video.currentSrc || video.src) {
      score += 100;
    }

    return score + Math.min(visibleArea / 1000, 200);
  }

  function formatRate(rate) {
    const value = Number(rate);
    if (!Number.isFinite(value) || value <= 0) {
      return "1X";
    }

    return Number.isInteger(value) ? `${value}X` : `${value.toFixed(1)}X`;
  }

  function stopPageShortcut(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onKeyDown(event) {
    if (!shouldHandleTrigger(event)) {
      return;
    }

    stopPageShortcut(event);

    if (triggerDown) {
      return;
    }

    triggerDown = true;
    activeVideo = getVideo();

    holdTimer = window.setTimeout(() => {
      holdTimer = null;
      startFastForward();
    }, HOLD_DELAY_MS);
  }

  function onKeyUp(event) {
    if (event.code !== settings.triggerCode || !triggerDown) {
      return;
    }

    stopPageShortcut(event);

    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
      seekForward();
    } else {
      stopFastForward();
    }

    triggerDown = false;
    activeVideo = null;
  }

  function startFastForward() {
    const video = activeVideo || getVideo();
    if (!video || fastForwarding) {
      return;
    }

    activeVideo = video;
    savedPlaybackRate = video.playbackRate || 1;
    video.playbackRate = settings.fastRate;
    fastForwardStartedAt = window.performance.now();
    fastForwardStartCurrentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    fastForwardBaseRate = savedPlaybackRate || 1;
    fastForwardAppliedRate = settings.fastRate;
    fastForwarding = true;
    showOverlay();
  }

  function stopFastForward() {
    if (!fastForwarding) {
      hideOverlay();
      savedPlaybackRate = null;
      resetFastForwardSession();
      return;
    }

    const video = activeVideo || getVideo();
    if (video && savedPlaybackRate) {
      video.playbackRate = savedPlaybackRate;
    }

    recordFastForwardUsage(video);
    fastForwarding = false;
    savedPlaybackRate = null;
    resetFastForwardSession();
    hideOverlay();
  }

  function resetFastForwardSession() {
    fastForwardStartedAt = 0;
    fastForwardStartCurrentTime = 0;
    fastForwardBaseRate = 1;
    fastForwardAppliedRate = settings.fastRate;
  }

  function seekForward() {
    const video = activeVideo || getVideo();
    if (!video) {
      return;
    }

    const duration = Number.isFinite(video.duration) ? video.duration : Infinity;
    video.currentTime = Math.min(video.currentTime + SEEK_SECONDS, duration);
  }

  function cleanupInteraction() {
    if (holdTimer) {
      window.clearTimeout(holdTimer);
      holdTimer = null;
    }

    stopFastForward();
    triggerDown = false;
    activeVideo = null;
  }

  function showOverlay() {
    const video = activeVideo || getVideo();
    const parent = getPlayerContainer(video);
    if (!parent) {
      return;
    }

    let overlay = document.getElementById(OVERLAY_ID);
    if (!overlay) {
      overlay = createOverlay();
    }

    updateOverlayRate(overlay);

    if (overlay.parentElement !== parent) {
      parent.appendChild(overlay);
    }

    overlay.classList.add("speeder-visible");
  }

  function createOverlay() {
    const overlay = document.createElement("div");

    overlay.id = OVERLAY_ID;
    overlay.setAttribute("aria-hidden", "true");
    overlay.textContent = formatRate(settings.fastRate);

    return overlay;
  }

  function updateOverlayRate(overlay = document.getElementById(OVERLAY_ID)) {
    if (!overlay) {
      return;
    }

    overlay.textContent = formatRate(fastForwardAppliedRate || settings.fastRate);
  }

  function hideOverlay() {
    const overlay = document.getElementById(OVERLAY_ID);
    if (overlay) {
      overlay.classList.remove("speeder-visible");
    }
  }

  function getPlayerContainer(video) {
    if (!video) {
      return null;
    }

    const player = video.closest(".html5-video-player, #movie_player");
    const parent = player || video.parentElement;
    if (parent instanceof HTMLElement) {
      parent.classList.add("speeder-overlay-host");
      return parent;
    }

    return null;
  }

  function readUsageStats() {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.storage?.local) {
        resolve({ ...DEFAULT_USAGE_STATS });
        return;
      }

      chrome.storage.local.get({ [USAGE_STATS_KEY]: DEFAULT_USAGE_STATS }, (items) => {
        const error = chrome.runtime?.lastError;
        if (error) {
          resolve({ ...DEFAULT_USAGE_STATS });
          return;
        }

        resolve(sanitizeUsageStats(items[USAGE_STATS_KEY]));
      });
    });
  }

  function writeUsageStats(nextStats) {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.storage?.local) {
        resolve();
        return;
      }

      chrome.storage.local.set({ [USAGE_STATS_KEY]: sanitizeUsageStats(nextStats) }, () => {
        resolve();
      });
    });
  }

  async function recordFastForwardUsage(video) {
    if (!video || !fastForwardStartedAt) {
      return;
    }

    const durationMs = Math.max(0, Math.round(window.performance.now() - fastForwardStartedAt));
    const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : fastForwardStartCurrentTime;
    const contentProgressSeconds = Math.max(0, currentTime - fastForwardStartCurrentTime);
    const baseRate = Math.max(0.1, fastForwardBaseRate || 1);
    const fastRate = Math.max(0.1, fastForwardAppliedRate || settings.fastRate || 1);
    const savedMs = Math.max(
      0,
      Math.round(contentProgressSeconds * 1000 * (1 / baseRate - 1 / fastRate))
    );

    if (!durationMs && !savedMs) {
      return;
    }

    usageStatsWriteQueue = usageStatsWriteQueue.then(async () => {
      const currentStats = await readUsageStats();
      await writeUsageStats({
        ...currentStats,
        totalSavedMs: currentStats.totalSavedMs + savedMs,
        totalFastForwardMs: currentStats.totalFastForwardMs + durationMs,
        sessionCount: currentStats.sessionCount + 1,
        lastRate: fastRate,
        lastBaseRate: baseRate,
        lastDurationMs: durationMs,
        lastSavedMs: savedMs,
        lastUpdatedAt: Date.now()
      });
    }).catch(() => {});

    await usageStatsWriteQueue;
  }

  function readSettings() {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.storage?.sync) {
        resolve({ ...DEFAULT_SETTINGS });
        return;
      }

      chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
        resolve(sanitizeSettings(items));
      });
    });
  }

  function watchStorage() {
    if (typeof chrome === "undefined" || !chrome.storage?.onChanged) {
      return;
    }

    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "local" && changes[DISABLED_ORIGINS_KEY]) {
        const nextValue = changes[DISABLED_ORIGINS_KEY].newValue;
        const disabledOrigins = Array.isArray(nextValue) ? nextValue : [];
        setSiteEnabled(!disabledOrigins.includes(window.location.origin));
        return;
      }

      if (areaName !== "sync") {
        return;
      }

      const changedSettings = Object.fromEntries(
        Object.entries(changes).map(([key, change]) => [key, change.newValue])
      );
      const previousTriggerCode = settings.triggerCode;
      settings = sanitizeSettings({ ...settings, ...changedSettings });
      updateOverlayRate();

      if (previousTriggerCode !== settings.triggerCode) {
        cleanupInteraction();
      }

      if (fastForwarding) {
        const video = activeVideo || getVideo();
        if (video) {
          video.playbackRate = settings.fastRate;
        }
        fastForwardAppliedRate = settings.fastRate;
      }

      if (isYouTube && settings.autoQuality) {
        startQualityWatcher();
      } else {
        stopQualityWatcher();
      }
    });
  }

  function readSiteEnabled() {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.storage?.local) {
        resolve(true);
        return;
      }

      chrome.storage.local.get({ [DISABLED_ORIGINS_KEY]: [] }, (items) => {
        const disabledOrigins = Array.isArray(items[DISABLED_ORIGINS_KEY])
          ? items[DISABLED_ORIGINS_KEY]
          : [];
        resolve(!disabledOrigins.includes(window.location.origin));
      });
    });
  }

  function injectPageBridge() {
    if (pageBridgeReady) {
      return Promise.resolve();
    }

    if (pageBridgePromise) {
      return pageBridgePromise;
    }

    pageBridgePromise = new Promise((resolve) => {
      const script = document.createElement("script");
      script.id = PAGE_SCRIPT_ID;
      script.src = chrome.runtime.getURL("src/page-quality.js");
      script.onload = () => {
        pageBridgeReady = true;
        script.remove();
        resolve();
      };
      script.onerror = () => {
        script.remove();
        pageBridgePromise = null;
        resolve();
      };
      (document.head || document.documentElement).appendChild(script);
    });

    return pageBridgePromise;
  }

  function getDisplayInfo() {
    const scaleFactor = Math.max(1, Number(window.devicePixelRatio) || 1);

    return {
      width: Math.round(window.screen.width * scaleFactor),
      height: Math.round(window.screen.height * scaleFactor),
      scaleFactor
    };
  }

  function maxQualityForDisplay(display) {
    const shortEdge = Math.min(display.width || 0, display.height || 0);

    if (shortEdge >= 4320) {
      return "highres";
    }
    if (shortEdge >= 2880) {
      return "hd2880";
    }
    if (shortEdge >= 2160) {
      return "hd2160";
    }
    if (shortEdge >= 1440) {
      return "hd1440";
    }
    if (shortEdge >= 1080) {
      return "hd1080";
    }
    if (shortEdge >= 720) {
      return "hd720";
    }
    if (shortEdge >= 480) {
      return "large";
    }
    if (shortEdge >= 360) {
      return "medium";
    }
    if (shortEdge >= 240) {
      return "small";
    }
    return "tiny";
  }

  function requestPageQuality(maxQuality) {
    const requestId = `${Date.now()}:${qualityRequestId += 1}`;

    return new Promise((resolve) => {
      const timeout = window.setTimeout(() => {
        window.removeEventListener("speeder:quality-result", onResult);
        resolve({ ok: false, selected: maxQuality, error: "quality request timed out" });
      }, QUALITY_RESULT_TIMEOUT_MS);

      function onResult(event) {
        if (event.detail?.requestId !== requestId) {
          return;
        }

        window.clearTimeout(timeout);
        window.removeEventListener("speeder:quality-result", onResult);
        resolve(event.detail);
      }

      window.addEventListener("speeder:quality-result", onResult);
      window.dispatchEvent(
        new CustomEvent("speeder:apply-quality", {
          detail: {
            requestId,
            maxQuality
          }
        })
      );
    });
  }

  function scheduleQualityApply(delay = QUALITY_APPLY_DELAY_MS) {
    if (!isYouTube || !settings.autoQuality) {
      return;
    }

    if (qualityApplyTimer) {
      window.clearTimeout(qualityApplyTimer);
    }

    qualityApplyTimer = window.setTimeout(() => {
      qualityApplyTimer = null;
      applyBestQuality();
    }, delay);
  }

  async function applyBestQuality() {
    if (!isYouTube || !settings.autoQuality || qualityApplyInFlight || !getVideo()) {
      return;
    }

    qualityApplyInFlight = true;

    try {
      await injectPageBridge();
      const display = await getDisplayInfo();
      const maxQuality = maxQualityForDisplay(display);
      const result = await requestPageQuality(maxQuality);

      if (!result.ok) {
        await selectQualityFromMenu(result.selected || maxQuality);
      }
    } finally {
      qualityApplyInFlight = false;
    }
  }

  function startQualityWatcher() {
    if (qualityTimer) {
      window.clearInterval(qualityTimer);
    }

    scheduleQualityApply();
    qualityTimer = window.setInterval(() => {
      scheduleQualityApply(0);
    }, QUALITY_CHECK_INTERVAL_MS);
  }

  function stopQualityWatcher() {
    if (qualityTimer) {
      window.clearInterval(qualityTimer);
      qualityTimer = null;
    }

    if (qualityApplyTimer) {
      window.clearTimeout(qualityApplyTimer);
      qualityApplyTimer = null;
    }
  }

  function rankQuality(quality) {
    return QUALITIES.indexOf(quality);
  }

  function getQualityPattern(quality) {
    const patterns = {
      highres: /4320|2160|1440|8K|4K/i,
      hd2880: /2880|5K/i,
      hd2160: /2160|4K/i,
      hd1440: /1440/i,
      hd1080: /1080/i,
      hd720: /720/i,
      large: /480/i,
      medium: /360/i,
      small: /240/i,
      tiny: /144/i
    };

    return patterns[quality] || patterns.hd1080;
  }

  function getQualityMenuItems() {
    return Array.from(document.querySelectorAll(".ytp-panel-menu .ytp-menuitem"));
  }

  async function selectQualityFromMenu(targetQuality) {
    const settingsButton = document.querySelector(".ytp-settings-button");
    if (!(settingsButton instanceof HTMLElement)) {
      return false;
    }

    const wasOpen = settingsButton.getAttribute("aria-expanded") === "true";
    if (!wasOpen) {
      settingsButton.click();
      await delay(140);
    }

    const qualityItem = getQualityMenuItems().find((item) =>
      /Quality|画质|畫質|品質|화질|Qualität|Calidad|Qualité|Qualità|Качество/i.test(
        item.textContent || ""
      )
    );

    if (!(qualityItem instanceof HTMLElement)) {
      closePlayerMenu();
      return false;
    }

    qualityItem.click();
    await delay(160);

    const pattern = getQualityPattern(targetQuality);
    const items = getQualityMenuItems();
    const nonAutoItems = items.filter((item) => !/Auto|自动|自動|자동/i.test(item.textContent || ""));
    const matchingItem = nonAutoItems.find((item) => pattern.test(item.textContent || ""));
    const targetRank = rankQuality(targetQuality);
    const fallbackItem = [...nonAutoItems]
      .filter((item) => qualityRankFromText(item.textContent) <= targetRank)
      .sort(
        (left, right) =>
          qualityRankFromText(right.textContent) - qualityRankFromText(left.textContent)
      )[0];
    const itemToClick = matchingItem || fallbackItem;

    if (itemToClick instanceof HTMLElement) {
      itemToClick.click();
      await delay(120);
      closePlayerMenu();
      return true;
    }

    closePlayerMenu();
    return false;
  }

  function qualityRankFromText(text = "") {
    if (/4320|8K/i.test(text)) {
      return rankQuality("highres");
    }
    if (/2880|5K/i.test(text)) {
      return rankQuality("hd2880");
    }
    if (/2160|4K/i.test(text)) {
      return rankQuality("hd2160");
    }
    if (/1440/i.test(text)) {
      return rankQuality("hd1440");
    }
    if (/1080/i.test(text)) {
      return rankQuality("hd1080");
    }
    if (/720/i.test(text)) {
      return rankQuality("hd720");
    }
    if (/480/i.test(text)) {
      return rankQuality("large");
    }
    if (/360/i.test(text)) {
      return rankQuality("medium");
    }
    if (/240/i.test(text)) {
      return rankQuality("small");
    }
    if (/144/i.test(text)) {
      return rankQuality("tiny");
    }

    return -1;
  }

  function closePlayerMenu() {
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        code: "Escape",
        bubbles: true
      })
    );
  }

  function delay(ms) {
    return new Promise((resolve) => {
      window.setTimeout(resolve, ms);
    });
  }

  function onVisibilityChange() {
    if (document.hidden) {
      cleanupInteraction();
    } else {
      scheduleQualityApply();
    }
  }

  function attachListeners() {
    if (listenersAttached) {
      return;
    }

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", cleanupInteraction, true);
    window.addEventListener("resize", scheduleQualityApply, true);
    document.addEventListener("loadedmetadata", scheduleQualityApply, true);
    document.addEventListener("canplay", scheduleQualityApply, true);
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (isYouTube) {
      document.addEventListener("yt-navigate-start", cleanupInteraction);
      document.addEventListener("yt-navigate-finish", scheduleQualityApply);
    }

    listenersAttached = true;
    if (isYouTube && settings.autoQuality) {
      startQualityWatcher();
    }
  }

  function detachListeners() {
    if (!listenersAttached) {
      return;
    }

    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("blur", cleanupInteraction, true);
    window.removeEventListener("resize", scheduleQualityApply, true);
    document.removeEventListener("loadedmetadata", scheduleQualityApply, true);
    document.removeEventListener("canplay", scheduleQualityApply, true);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (isYouTube) {
      document.removeEventListener("yt-navigate-start", cleanupInteraction);
      document.removeEventListener("yt-navigate-finish", scheduleQualityApply);
    }

    cleanupInteraction();
    stopQualityWatcher();
    document.getElementById(OVERLAY_ID)?.remove();
    document.querySelectorAll(".speeder-overlay-host").forEach((element) => {
      element.classList.remove("speeder-overlay-host");
    });
    listenersAttached = false;
  }

  function setSiteEnabled(enabled) {
    siteEnabled = Boolean(enabled);
    if (siteEnabled) {
      attachListeners();
    } else {
      detachListeners();
    }
  }

  function watchMessages() {
    if (typeof chrome === "undefined" || !chrome.runtime?.onMessage) {
      return;
    }

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message?.type !== "speeder:set-site-enabled") {
        return false;
      }

      setSiteEnabled(message.enabled);
      sendResponse({ ok: true });
      return false;
    });
  }

  async function init() {
    const [storedSettings, storedSiteEnabled] = await Promise.all([
      readSettings(),
      readSiteEnabled()
    ]);
    settings = storedSettings;
    watchStorage();
    watchMessages();
    resetFastForwardSession();
    setSiteEnabled(storedSiteEnabled);
  }

  init();
})();
