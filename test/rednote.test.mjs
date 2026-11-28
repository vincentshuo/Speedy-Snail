import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const [shared, content] = await Promise.all(
  ["shared.js", "content.js"].map((file) =>
    readFile(new URL(`../src/${file}`, import.meta.url), "utf8")
  )
);

test("Rednote shortcuts follow the visible player across note and RED routes", async () => {
  const location = new URL("https://www.xiaohongshu.com/explore");
  const window = new EventTarget();
  const document = new EventTarget();
  const videos = [];
  let holdCallback;
  let onStorageChanged;

  Object.assign(window, {
    location,
    innerHeight: 720,
    innerWidth: 1280,
    performance,
    getComputedStyle: () => ({ opacity: "1" }),
    setTimeout(callback, delay) {
      assert.equal(delay, 250);
      holdCallback = callback;
      return 1;
    },
    clearTimeout() {
      holdCallback = undefined;
    }
  });
  Object.assign(document, {
    getElementById: () => null,
    querySelectorAll(selector) {
      return videos.filter((video) => selector.includes(video.selector));
    }
  });
  const chrome = {
    storage: {
      local: {
        get: (defaults, callback) => callback(defaults),
        set: (_values, callback) => callback()
      },
      onChanged: {
        addListener(listener) {
          onStorageChanged = listener;
        }
      }
    }
  };
  class Element {}
  class HTMLElement extends Element {}
  runInNewContext(shared + "\n" + content, { window, document, URL, chrome, Element, HTMLElement });
  await new Promise(setImmediate);

  function tap() {
    const handled = key("keydown");
    key("keyup");
    return handled;
  }

  function key(type) {
    const event = new Event(type, { cancelable: true });
    event.code = "ArrowRight";
    return !window.dispatchEvent(event);
  }

  function addVideo(selector, top = 0, paused = false) {
    const video = {
      selector,
      paused,
      readyState: 4,
      duration: 100,
      currentTime: 10,
      playbackRate: 1.5,
      getBoundingClientRect: () => ({
        top, bottom: top + 360, left: 0, right: 640, width: 640, height: 360
      }),
      closest: () => null
    };
    videos.push(video);
    return video;
  }

  const preview = addVideo(".note-item video");
  assert.equal(tap(), false);

  const note = addVideo("#noteContainer .video-player-media video", 0, true);
  assert.equal(tap(), true);
  assert.equal(note.currentTime, 15);
  assert.equal(preview.currentTime, 10);

  assert.equal(key("keydown"), true);
  holdCallback();
  assert.equal(note.playbackRate, 3);
  key("keyup");
  assert.equal(note.playbackRate, 1.5);

  assert.equal(key("keydown"), true);
  videos.splice(videos.indexOf(note), 1);
  location.pathname = "/red_video/example";
  const offscreen = addVideo(".xhsplayer-skin-default video", 800);
  const red = addVideo(".xhsplayer-skin-default video", 0, true);
  key("keyup");
  assert.equal(note.currentTime, 15);
  assert.equal(red.currentTime, 10);

  assert.equal(tap(), true);
  assert.equal(red.currentTime, 15);
  assert.equal(offscreen.currentTime, 10);

  onStorageChanged({ speederDisabledOrigins: { newValue: [location.origin] } }, "local");
  assert.equal(tap(), false);
  assert.equal(red.currentTime, 15);
});
