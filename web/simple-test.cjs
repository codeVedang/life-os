const assert = require("node:assert/strict");
const path = require("node:path");
module.exports = async (p) => {
  const btn = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const wait = () => p.waitForSelector("dialog", { state: "hidden" });
  const add = async (kind, name) => {
    await btn("+ Add " + kind);
    await p.getByLabel("Name", { exact: true }).fill(name);
    if (name === "Practice DSA")
      await p.getByLabel("Priority").selectOption("High");
    await btn("Save " + kind);
    await wait();
  };
  const check = async (title) => {
    const box = p.getByRole("checkbox", { name: title, exact: true });
    await box.click();
    await p.locator(".slCheck[aria-checked=true]").first().waitFor();
    await p.waitForFunction(
      (t) =>
        document
          .querySelector('[aria-label="' + t + '"]')
          .getAttribute("aria-checked") === "true",
      title,
    );
  };
  await p.goto(new URL("/", p.url()).href);
  await p.locator(".slHero").waitFor();
  await add("task", "Practice DSA");
  await add("task", "Finish portfolio");
  await add("task", "Call home");
  await add("habit", "Morning walk");
  await add("habit", "Read 10 pages");
  await check("Call home");
  await check("Morning walk");
  await p.reload();
  await p.getByText("2 of 5 done").waitFor();
  for (const name of ["Today", "Planner", "Habits", "Progress"]) {
    await btn(name);
    await p.getByRole("heading", { name, exact: true }).waitFor();
    for (const width of [1280, 390, 320]) {
      await p.setViewportSize({ width, height: 850 });
      await p.waitForTimeout(120);
      assert.equal(
        await p.evaluate(() => document.body.scrollWidth),
        width,
        name,
      );
      if (process.env.PREVIEW && width !== 320)
        await p.screenshot({
          path: path.join(
            __dirname,
            "..",
            "data",
            "preview-" + name + width + ".png",
          ),
        });
    }
    if (name === "Planner") {
      await btn("Next week");
      await add("task", "Future task");
      await btn("Back to today");
      assert.equal(await p.getByText("Future task").count(), 0);
    }
    if (name === "Habits") {
      const checked = p.locator('.slMatrix [data-state="Completed"]');
      await checked.click();
      await p.locator('.slMatrix [data-state="Open"]:enabled').first().waitFor();
      await p.locator('.slMatrix [data-state="Open"]:enabled').first().click();
      await checked.waitFor();
    }
    if (name === "Progress") {
      await p.getByText("40%", { exact: true }).waitFor();
      await p.getByText("1 / 3", { exact: true }).waitFor();
      for (const f of ["Monthly", "Yearly", "All time", "Weekly"]) {
        await btn(f);
        await p.locator(".slHeat").waitFor();
      }
    }
  }
  await btn("Today");
  await btn("Finish portfolio");
  await p.getByLabel("Name", { exact: true }).fill("Portfolio");
  await btn("Save task");
  await wait();
  await btn("Portfolio");
  await btn("Delete");
  await wait();
  await btn("Settings");
  await p.getByText("More tools", { exact: true }).click();
  await btn("Calendar");
  await p.locator(".grid").waitFor();
  console.log(
    "Simple planner, tracking, persistence, calendar and responsive checks passed",
  );
};
