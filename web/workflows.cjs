const assert = require("node:assert/strict"),
  path = require("node:path");
module.exports = async function workflows(p) {
  const btn = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const menu = async (name) => {
    await p
      .locator(".rail")
      .getByRole("button", {
        name: { Notes: "Memory", Reports: "Progress" }[name] || name,
        exact: true,
      })
      .click();
    await p.waitForSelector(".hub");
    await p.waitForTimeout(140);
  };
  const close = () => p.waitForSelector("dialog", { state: "hidden" });
  const name = async (s) => p.locator("dialog input").first().fill(s);
  const save = async (k) => {
    await btn("Save " + k);
    await close();
  };
  const text = async (s) => p.getByText(s, { exact: true }).first().waitFor();
  await p.setViewportSize({ width: 1440, height: 960 });
  await btn("Theme");
  await menu("Dashboard");
  await btn("＋ Add task");
  await name("Write portfolio");
  await p.locator("dialog select").first().selectOption("High");
  await save("task");
  await text("Write portfolio");
  await menu("Planner");
  await btn("Next day");
  await p.locator('button:text("Auto-plan")').click();
  await btn("Confirm plan");
  await close();
  await p.locator(".item").filter({ hasText: "Write portfolio" }).waitFor();
  await menu("Career");
  await btn("＋ Add application");
  await name("Web developer");
  await p.getByLabel("Company").fill("Sample Co");
  await p.getByLabel("Application stage").selectOption("Applied");
  await save("application");
  await text("Web developer");
  await p.getByLabel("Résumé or experience bullets").fill("Built an app");
  await p
    .getByLabel("Job description", { exact: true })
    .fill("JavaScript experience");
  await btn("Save draft in Notes");
  await save("note");
  await menu("Learning");
  await btn("Science");
  await btn("Check answer");
  await btn("Add to my learning");
  await save("learning plan");
  await btn("Log 30 min");
  await text("Undo today");
  await menu("Habits");
  await btn("＋ Add habit");
  await name("Evening walk");
  await save("habit");
  await btn("Check in");
  await text("✓ Logged");
  await btn("＋ Add goal");
  await name("Read five books");
  await save("goal");
  await menu("Notes");
  await text("Résumé draft");
  await btn("＋ Add note");
  await name("Project brief");
  await p.locator("input[type=file]").setInputFiles({
    name: "brief.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello"),
  });
  await save("note");
  await text("brief.txt");
  const href = await p.getByText("brief.txt").getAttribute("href");
  const file = await p.request.get(new URL(href, p.url()).href);
  assert.equal(await file.text(), "hello");
  await menu("Assistant");
  const ask = async (q) => {
    await p.getByLabel("Message", { exact: true }).fill(q);
    await btn("Send");
  };
  await ask("Remember that I study after lunch");
  await save("preference");
  await ask("What are my goals?");
  await p.locator(".chat").filter({ hasText: "Read five books" }).waitFor();
  await menu("Family & pets");
  await btn("＋ Pet care");
  await name("Feed Luna");
  await p
    .locator("dialog input[type=datetime-local]")
    .first()
    .fill("2030-01-09T13:00");
  await btn("Save event");
  await close();
  await menu("Reports");
  await text("Learning minutes");
  await text("30");
  await menu("Notifications");
  await text("Scheduled reminders");
  await menu("Dashboard");
  await p.reload();
  await text("Evening walk");
  for (const width of [1440, 390, 320]) {
    await p.setViewportSize({ width, height: 900 });
    if (width !== 320)
      await p.screenshot({
        path: path.resolve(__dirname, "..", "LIFE-" + width + ".png"),
        fullPage: true,
      });
    for (const area of [
      "Assistant",
      "Planner",
      "Career",
      "Learning",
      "Habits",
      "Family & pets",
      "Notes",
      "Notifications",
      "Reports",
      "Calendar",
      "Dashboard",
    ]) {
      await p.evaluate(
        (name) => (location.hash = encodeURIComponent(name)),
        area,
      );
      await p.waitForFunction(
        (name) =>
          document.querySelector(".rail [aria-current]")?.textContent ===
          ({ Notes: "Memory", Reports: "Progress" }[name] || name),
        area,
      );
      await p.waitForTimeout(60);
      const w = await p.evaluate(() => document.body.scrollWidth);
      assert.equal(w, width, area + " width " + width + " was " + w);
    }
  }
  await btn("More");
  await p.locator("dialog").getByText("Habits", { exact: true }).click();
  await text("Daily habits");
  await require("./voice-test.cjs")(p);
  console.log("Workspace workflows passed");
};
