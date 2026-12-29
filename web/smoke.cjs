const { chromium } = require("@playwright/test");
const { spawn } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const dir = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "life-smoke-"),
);
const secret = require("node:crypto").randomUUID();
const backend = spawn(
  process.env.PYTHON || path.join(root, ".venv", "Scripts", "python.exe"),
  [
    "-c",
    `import os,uvicorn
from backend.main import app
from unittest.mock import patch
from fastapi import HTTPException
def verify(token):
    if token != os.environ["TEST_ID"]: raise HTTPException(403)
with patch("backend.firebase_store.verify_local_owner",verify):
    uvicorn.run(app,host="127.0.0.1",port=18746,access_log=False)`,
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      LIFE_FIREBASE: "0",
      LIFE_LOCAL_FIRESTORE: "0",
      GOOGLE_CLIENT_ID: "",
      TEST_ID: secret,
      DATA_DIR: dir,
      DATABASE_URL: "",
    },
  },
);
const url = "http://127.0.0.1:18746";
(async () => {
  let b;
  try {
    b = await chromium.launch({ channel: "chrome" });
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(url)).ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    const p = await b.newPage({
      viewport: { width: 1440, height: 940 },
      timezoneId: "Asia/Kolkata",
    });
    const problems = [];
    p.on("pageerror", (e) => problems.push(e.message));
    p.on("dialog", (d) => d.accept());
    p.setDefaultTimeout(6000);
    const click = (s) => p.locator(s).first().click();
    const button = (s) =>
      p.getByRole("button", { name: s, exact: true }).first().click();
    const login = async () => {
      await p.goto(url + "/#Calendar");
      await p.getByRole("button", { name: "Continue with Google" }).waitFor();
      assert.equal(await p.locator("[name=pass]").count(), 0);
      const response = await p.request.post(url + "/api/login", {
        headers: { "X-Life": "calendar" },
        data: { idToken: secret },
      });
      assert.equal(response.status(), 200);
      await p.reload();
      await p.waitForSelector(".grid");
    };
    await login();
    if (process.env.SIMPLE_ONLY) {
      await require("./simple-test.cjs")(p);
      assert.deepEqual(problems, []);
      return;
    }
    if (process.env.VOICE_ONLY) {
      await require("./voice-test.cjs")(p);
      assert.deepEqual(problems, []);
      return;
    }
    const ask = async (t) => {
      await click(".ask");
      await p.fill("#command", t);
      await click("dialog form .primary");
    };
    const submit = async () => {
      await click(".actions .primary");
      await p.waitForSelector("dialog", { state: "hidden" });
    };
    await ask("Schedule my DSA practice tomorrow at 10 AM");
    await p.waitForSelector(".actions");
    assert.equal(
      await p.locator('input[placeholder="What’s planned?"]').inputValue(),
      "DSA practice",
    );
    assert.equal(
      (
        await p.locator("input[type=datetime-local]").first().inputValue()
      ).slice(-5),
      "10:00",
    );
    await submit();
    await p.waitForSelector("aside .item");
    await ask("Schedule my study tomorrow at 10 AM");
    await click(".actions .primary");
    await p.waitForSelector("[role=alert]");
    await button("Close");
    await ask("What do I have scheduled this week?");
    await p.waitForSelector("[role=status]");
    await button("Close");
    await ask("Find free time for reading");
    await click("dialog .item");
    await button("Close");
    for (const [title, time] of [
      ["Workout", "1 PM"],
      ["Interview", "3 PM"],
    ]) {
      await ask("Schedule " + title + " tomorrow at " + time);
      await submit();
    }
    await ask("Move my workout to the evening");
    await click("dialog .item");
    await submit();
    await ask("Remind me about my interview one day before");
    await p.waitForSelector("dialog [aria-pressed=true]");
    await submit();
    await p.reload();
    await p.waitForSelector(".grid");
    await button("Week");
    await button("Day");
    await button("Month");
    await button("Search");
    await p.fill("input[type=search]", "interview");
    assert.equal(await p.locator("article .item").count(), 1);
    await button("Close");
    await click("aside .item");
    await p.fill("textarea", "Reviewed");
    await submit();
    await button("Settings");
    await button("External change history");
    await button("Close");
    for (let width of [1440, 390, 320]) {
      await p.setViewportSize({ width, height: 900 });
      await button("Today");
      await p.waitForTimeout(300);
      assert.equal(await p.evaluate(() => document.body.scrollWidth), width);
      if (width !== 320)
        await p.screenshot({
          path: path.join(root, "Calendar-" + width + ".png"),
          fullPage: true,
        });
    }
    await button("Theme");
    await click("aside .item");
    await button("Delete");
    await p.waitForSelector("dialog", { state: "hidden" });
    if (!process.env.CALENDAR_ONLY) await require("./workflows.cjs")(p);
    assert.deepEqual(problems, []);
    console.log("Browser checks passed");
  } catch (e) {
    console.error(e);
    if (b?.contexts()[0])
      console.log(
        (await b.contexts()[0].pages()[0].locator("body").innerText()).slice(
          -650,
        ),
      );
    process.exitCode = 1;
  } finally {
    await b?.close();
    backend.kill();
  }
})();
