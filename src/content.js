(() => {
  "use strict";

  if (globalThis.__speedySnailLoaded) {
    return;
  }
  globalThis.__speedySnailLoaded = true;

  const {
    CUSTOM_ORIGINS_KEY,
    DEFAULT_SETTINGS,
    DEFAULT_USAGE_STATS,
    DISABLED_ORIGINS_KEY,
    USAGE_STATS_KEY,
    hasShortcutModifier,
    isBuiltInUrl,
    sanitizeSettings,
    sanitizeUsageStats
  } = globalThis.SpeederShared;
  const HOLD_DELAY_MS = 250;
  const SEEK_SECONDS = 5;
  const OVERLAY_ID = "speeder-long-press-overlay";
  const PAGE_SCRIPT_ID = "speeder-page-quality-bridge";
  const QUALITY_INITIAL_DELAY_MS = 700;
  const QUALITY_RETRY_DELAY_MS = 1500;
  const QUALITY_MAX_ATTEMPTS = 3;
  const QUALITY_RESULT_TIMEOUT_MS = 1200;
  const isYouTube = window.location.hostname === "www.youtube.com";
  const builtInSite = isBuiltInUrl(window.location.href);
  const isRednote = builtInSite && window.location.hostname === "www.xiaohongshu.com";
  const siteStateKey = builtInSite ? DISABLED_ORIGINS_KEY : CUSTOM_ORIGINS_KEY;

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
  let qualityApplyTimer = null;
  let qualityApplyInFlight = false;
  let qualitySessionId = 0;
  let qualitySessionVideoKey = null;
  let qualityCompletedVideoKey = null;
  let qualityAttemptCount = 0;
  let qualityApplied = false;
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

  function getVideo() {
    let selector = "video";
    if (isRednote) {
      // Opening a note from a feed can mount its player without reloading the page.
      selector = "#noteContainer .video-player-media video";
      const { pathname } = window.location;
      if (pathname === "/red_video" || pathname.startsWith("/red_video/")) {
        selector += ", .xhsplayer-skin-default video";
      }
    }

    let bestVideo = null;
    let bestScore = -Infinity;
    for (const video of document.querySelectorAll(selector)) {
      const score = getVideoScore(video);
      if (score > bestScore) {
        bestVideo = video;
        bestScore = score;
      }
    }
    return bestVideo;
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

    if (isRednote && !intersectsViewport) {
      return -Infinity;
    }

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

    return Number.isInteger(value) ? `${value}×` : `${value.toFixed(1)}×`;
  }

  function stopPageShortcut(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onKeyDown(event) {
    if (
      !siteEnabled ||
      event.code !== settings.triggerCode ||
      hasShortcutModifier(event) ||
      isEditableTarget(event.target)
    ) {
      return;
    }

    const video = triggerDown ? activeVideo : getVideo();
    if (!video) {
      return;
    }

    stopPageShortcut(event);

    if (triggerDown) {
      return;
    }

    triggerDown = true;
    activeVideo = video;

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
    if (!video || fastForwarding || (isRednote && video !== getVideo())) {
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
    if (!video || (isRednote && video !== getVideo())) {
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

    const mark = document.createElement("span");
    mark.className = "speeder-overlay-mark";
    const rate = document.createElement("span");
    rate.className = "speeder-overlay-rate";
    overlay.append(mark, rate);

    return overlay;
  }

  function updateOverlayRate(overlay = document.getElementById(OVERLAY_ID)) {
    const rate = overlay?.querySelector(".speeder-overlay-rate");
    if (rate) {
      rate.textContent = formatRate(fastForwardAppliedRate);
    }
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
      if (areaName === "local" && changes[siteStateKey]) {
        setSiteEnabled(isEnabledForOrigin(changes[siteStateKey].newValue));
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

      if (previousTriggerCode !== settings.triggerCode) {
        cleanupInteraction();
      }

      if (fastForwarding) {
        const video = activeVideo || getVideo();
        if (video) {
          video.playbackRate = settings.fastRate;
        }
        fastForwardAppliedRate = settings.fastRate;
        updateOverlayRate();
      }

      if (isYouTube && settings.autoQuality) {
        startQualitySession();
      } else {
        stopQualitySession();
      }
    });
  }

  function isEnabledForOrigin(origins) {
    const listed = Array.isArray(origins) && origins.includes(window.location.origin);
    return builtInSite ? !listed : listed;
  }

  function readSiteEnabled() {
    return new Promise((resolve) => {
      if (typeof chrome === "undefined" || !chrome.storage?.local) {
        resolve(true);
        return;
      }

      chrome.storage.local.get({ [siteStateKey]: [] }, (items) => {
        resolve(isEnabledForOrigin(items?.[siteStateKey]));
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

  function scheduleQualityApply(delay = QUALITY_INITIAL_DELAY_MS) {
    if (
      !isYouTube ||
      !settings.autoQuality ||
      qualityApplied ||
      qualityAttemptCount >= QUALITY_MAX_ATTEMPTS ||
      qualityApplyTimer
    ) {
      return;
    }

    qualityApplyTimer = window.setTimeout(() => {
      qualityApplyTimer = null;
      applyBestQuality();
    }, delay);
  }

  async function applyBestQuality() {
    if (!isYouTube || !settings.autoQuality || qualityApplied) {
      return;
    }

    if (qualityApplyInFlight) {
      scheduleQualityApply(QUALITY_RETRY_DELAY_MS);
      return;
    }

    const sessionId = qualitySessionId;
    qualityAttemptCount += 1;

    if (!getVideo()) {
      if (qualityAttemptCount < QUALITY_MAX_ATTEMPTS) {
        scheduleQualityApply(QUALITY_RETRY_DELAY_MS);
      }
      return;
    }

    qualityApplyInFlight = true;
    let shouldRetry = false;

    try {
      await injectPageBridge();
      const display = await getDisplayInfo();
      const maxQuality = maxQualityForDisplay(display);
      const result = await requestPageQuality(maxQuality);

      if (sessionId === qualitySessionId) {
        qualityApplied = Boolean(result.ok);
        if (qualityApplied) {
          qualityCompletedVideoKey = qualitySessionVideoKey;
        }
        shouldRetry = !qualityApplied;
      }
    } finally {
      qualityApplyInFlight = false;
    }

    if (
      shouldRetry &&
      sessionId === qualitySessionId &&
      qualityAttemptCount < QUALITY_MAX_ATTEMPTS
    ) {
      scheduleQualityApply(QUALITY_RETRY_DELAY_MS);
    }
  }

  function getQualityVideoKey() {
    const url = new URL(window.location.href);
    const videoId = url.searchParams.get("v");
    return videoId ? `watch:${videoId}` : `${url.pathname}${url.search}`;
  }

  function startQualitySession() {
    const videoKey = getQualityVideoKey();
    if (qualityCompletedVideoKey === videoKey) {
      return;
    }
    if (
      qualitySessionVideoKey === videoKey &&
      (qualityApplyTimer || qualityApplyInFlight || qualityAttemptCount > 0)
    ) {
      return;
    }

    stopQualitySession();
    qualitySessionVideoKey = videoKey;
    qualityAttemptCount = 0;
    qualityApplied = false;
    scheduleQualityApply();
  }

  function stopQualitySession() {
    qualitySessionId += 1;
    if (qualityApplyTimer) {
      window.clearTimeout(qualityApplyTimer);
      qualityApplyTimer = null;
    }

    qualityAttemptCount = 0;
    qualityApplied = false;
  }

  function onVisibilityChange() {
    if (document.hidden) {
      cleanupInteraction();
    }
  }

  function onVideoReady() {
    scheduleQualityApply(0);
  }

  function onYouTubeNavigateStart() {
    cleanupInteraction();
    stopQualitySession();
  }

  function onYouTubeNavigateFinish() {
    startQualitySession();
  }

  function attachListeners() {
    if (listenersAttached) {
      return;
    }

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", cleanupInteraction, true);
    document.addEventListener("loadedmetadata", onVideoReady, true);
    document.addEventListener("canplay", onVideoReady, true);
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (isYouTube) {
      document.addEventListener("yt-navigate-start", onYouTubeNavigateStart);
      document.addEventListener("yt-navigate-finish", onYouTubeNavigateFinish);
    }

    listenersAttached = true;
    if (isYouTube && settings.autoQuality) {
      startQualitySession();
    }
  }

  function detachListeners() {
    if (!listenersAttached) {
      return;
    }

    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    window.removeEventListener("blur", cleanupInteraction, true);
    document.removeEventListener("loadedmetadata", onVideoReady, true);
    document.removeEventListener("canplay", onVideoReady, true);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (isYouTube) {
      document.removeEventListener("yt-navigate-start", onYouTubeNavigateStart);
      document.removeEventListener("yt-navigate-finish", onYouTubeNavigateFinish);
    }

    cleanupInteraction();
    stopQualitySession();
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
      if (message?.type !== "speeder:set-site-enabled" || message.origin !== window.location.origin) {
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
