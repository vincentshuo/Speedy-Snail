(() => {
  "use strict";

  const RATE_OPTIONS = Object.freeze([1.5, 2, 3]);
  const DEFAULT_SETTINGS = Object.freeze({
    fastRate: 3,
    autoQuality: true,
    triggerCode: "ArrowRight"
  });
  const USAGE_STATS_KEY = "speederUsageStats";
  const DISABLED_ORIGINS_KEY = "speederDisabledOrigins";
  const CUSTOM_ORIGINS_KEY = "speederCustomOrigins";
  const DEFAULT_USAGE_STATS = Object.freeze({
    totalSavedMs: 0,
    totalFastForwardMs: 0,
    sessionCount: 0,
    lastRate: 0,
    lastBaseRate: 0,
    lastDurationMs: 0,
    lastSavedMs: 0,
    lastUpdatedAt: 0
  });
  const RESERVED_TRIGGER_CODES = new Set([
    "AltLeft",
    "AltRight",
    "ControlLeft",
    "ControlRight",
    "MetaLeft",
    "MetaRight",
    "ShiftLeft",
    "ShiftRight",
    "Tab"
  ]);

  function sanitizeSettings(items = {}) {
    const fastRate = Number(items.fastRate);
    const triggerCode = sanitizeTriggerCode(items.triggerCode);

    return {
      fastRate: RATE_OPTIONS.includes(fastRate) ? fastRate : DEFAULT_SETTINGS.fastRate,
      autoQuality:
        typeof items.autoQuality === "boolean" ? items.autoQuality : DEFAULT_SETTINGS.autoQuality,
      triggerCode
    };
  }

  function sanitizeTriggerCode(code) {
    return typeof code === "string" && code && !RESERVED_TRIGGER_CODES.has(code)
      ? code
      : DEFAULT_SETTINGS.triggerCode;
  }

  function hasShortcutModifier(event) {
    return event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
  }

  function sanitizeUsageStats(items = {}) {
    const toMs = (value) => Math.max(0, Math.round(Number(value) || 0));
    const toRate = (value) => {
      const rate = Number(value);
      return Number.isFinite(rate) && rate > 0 ? rate : 0;
    };
    const toCount = (value) => Math.max(0, Math.round(Number(value) || 0));

    return {
      totalSavedMs: toMs(items.totalSavedMs),
      totalFastForwardMs: toMs(items.totalFastForwardMs),
      sessionCount: toCount(items.sessionCount),
      lastRate: toRate(items.lastRate),
      lastBaseRate: toRate(items.lastBaseRate),
      lastDurationMs: toMs(items.lastDurationMs),
      lastSavedMs: toMs(items.lastSavedMs),
      lastUpdatedAt: toMs(items.lastUpdatedAt)
    };
  }

  function formatDuration(ms) {
    const totalSeconds = Math.max(0, Math.round(Number(ms) / 1000));
    if (totalSeconds < 60) {
      return `${totalSeconds}秒`;
    }

    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}分${seconds.toString().padStart(2, "0")}秒`;
  }

  function formatRate(rate, fallback = "-") {
    const value = Number(rate);
    if (!Number.isFinite(value) || value <= 0) {
      return fallback;
    }

    return Number.isInteger(value) ? `${value}x` : `${value.toFixed(1)}x`;
  }

  function formatTriggerCode(code) {
    const labels = {
      ArrowDown: "↓",
      ArrowLeft: "←",
      ArrowRight: "→",
      ArrowUp: "↑",
      Backquote: "`",
      BracketLeft: "[",
      BracketRight: "]",
      Comma: ",",
      Equal: "=",
      Escape: "Esc",
      Minus: "-",
      Period: ".",
      Semicolon: ";",
      Slash: "/",
      Space: "Space"
    };

    if (labels[code]) {
      return labels[code];
    }
    if (/^(Key|Digit)[A-Z0-9]$/.test(code)) {
      return code.slice(-1);
    }
    return code.replace(/(Left|Right)$/, "");
  }

  function isBuiltInUrl(value) {
    try {
      const { hostname, protocol } = new URL(value);
      if (protocol !== "https:") {
        return false;
      }
      return (
        hostname === "www.youtube.com" ||
        hostname === "www.xiaohongshu.com" ||
        hostname === "pan.baidu.com" ||
        hostname === "masterclass.com" ||
        hostname.endsWith(".masterclass.com")
      );
    } catch {
      return false;
    }
  }

  function getHttpOrigin(value) {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
    } catch {
      return null;
    }
  }

  function originToPattern(origin) {
    try {
      const url = new URL(origin);
      return url.protocol === "http:" || url.protocol === "https:"
        ? `${url.protocol}//${url.hostname}/*`
        : null;
    } catch {
      return null;
    }
  }

  function contentScriptIdForOrigin(origin) {
    let hash = 5381;
    for (const character of origin) {
      hash = ((hash << 5) + hash) ^ character.charCodeAt(0);
    }
    return `speeder-site-${(hash >>> 0).toString(36)}`;
  }

  globalThis.SpeederShared = Object.freeze({
    CUSTOM_ORIGINS_KEY,
    DEFAULT_SETTINGS,
    DEFAULT_USAGE_STATS,
    DISABLED_ORIGINS_KEY,
    RATE_OPTIONS,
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
    sanitizeTriggerCode,
    sanitizeUsageStats
  });
})();
