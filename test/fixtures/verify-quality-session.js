async (page) => {
  await page.route("https://www.youtube.com/test*", (route) => {
    route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Test</title>" });
  });
  await page.goto("https://www.youtube.com/test?v=first");
  await page.setContent(`
    <style>video { display: block; width: 640px; height: 360px; }</style>
    <div id="movie_player"><video></video></div>
    <script>
      window.qualityRequestCount = 0;
      window.chrome = {
        runtime: {
          lastError: null,
          getURL: () => "data:text/javascript,void%200",
          onMessage: { addListener() {} }
        },
        storage: {
          sync: { get: (defaults, callback) => callback(defaults) },
          local: {
            get: (defaults, callback) => callback(defaults),
            set: (values, callback) => callback?.()
          },
          onChanged: { addListener() {} }
        }
      };
      window.addEventListener("speeder:apply-quality", (event) => {
        window.qualityRequestCount += 1;
        window.dispatchEvent(new CustomEvent("speeder:quality-result", {
          detail: { requestId: event.detail.requestId, ok: true, selected: "hd1080" }
        }));
      });
    <\/script>
  `);
  await page.addScriptTag({ path: "src/shared.js" });
  await page.addScriptTag({ path: "src/content.js" });

  await page.waitForTimeout(900);
  const initialCount = await page.evaluate(() => window.qualityRequestCount);

  await page.evaluate(() => {
    document.querySelector("video").dispatchEvent(new Event("canplay"));
    document.dispatchEvent(new Event("yt-navigate-finish"));
  });
  await page.waitForTimeout(900);
  const repeatedCount = await page.evaluate(() => window.qualityRequestCount);

  await page.evaluate(() => {
    document.dispatchEvent(new Event("yt-navigate-start"));
    history.pushState({}, "", "/test?v=second");
    document.dispatchEvent(new Event("yt-navigate-finish"));
  });
  await page.waitForTimeout(900);
  const nextVideoCount = await page.evaluate(() => window.qualityRequestCount);

  if (initialCount !== 1 || repeatedCount !== 1 || nextVideoCount !== 2) {
    throw new Error(JSON.stringify({ initialCount, repeatedCount, nextVideoCount }));
  }
}
