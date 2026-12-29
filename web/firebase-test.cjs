const { chromium } = require("@playwright/test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const origin = "https://lifeos-d0e7a.web.app";
    await p.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const file = path.join(
        __dirname,
        "firebase-out",
        url.pathname === "/" ? "index.html" : url.pathname,
      );
      if (!fs.existsSync(file)) return route.abort();
      return route.fulfill({ path: file });
    });
    await p.goto(origin);
    await p
      .getByRole("button", { name: "Continue with Google" })
      .waitFor({ timeout: 8000 });
    assert.equal(await p.locator("[name=pass]").count(), 0);
    for (const width of [1440, 390, 320]) {
      await p.setViewportSize({ width, height: 844 });
      assert.equal(await p.evaluate(() => document.body.scrollWidth), width);
    }
    // External scripts are blocked by the route above, including Google's auth helper.
    const login = p.getByRole("button", { name: "Continue with Google" });
    await login.click();
    assert.match(
      await p.locator("p[role=alert]").innerText({ timeout: 8000 }),
      /auth\/internal-error/,
    );
    assert.equal(await login.isEnabled(), true);
    const fallback = p.getByRole("button", {
      name: "Sign in with Google in this tab",
    });
    assert.equal(await fallback.isEnabled(), true);
    await fallback.click();
    await p.locator("p[role=alert]").waitFor();
    assert.equal(await login.isEnabled(), true);
    assert.equal(
      await p.evaluate(() => sessionStorage.getItem("life.googleRedirect")),
      null,
    );
    assert.deepEqual(errors, []);
    console.log("Hosted owner sign-in gate passed");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
