const assert = require("node:assert/strict");
const path = require("node:path");
module.exports = async function verifyVoice(p) {
  const btn = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const heading = async (text) =>
    p.locator(".vMain h1").filter({ hasText: text }).waitFor();
  const shot = async (name) =>
    p.screenshot({
      path: path.resolve(__dirname, "..", name + ".png"),
      fullPage: true,
    });
  await p.evaluate(() => {
    localStorage.theme = "light";
    location.hash = "Check-in";
  });
  await p.reload();
  await p.waitForSelector(".vMain");
  await p.evaluate(() => {
    window.SpeechRecognition = class {
      start() {
        window.currentSpeech = this;
        this.onstart();
      }
      abort() {}
      stop() {
        this.onend();
      }
    };
  });
  const voice = async (text) => {
    await btn("Tap to answer");
    await p.evaluate(
      (value) =>
        window.currentSpeech.onresult({ results: [[{ transcript: value }]] }),
      text,
    );
    await btn("Stop and use answer");
  };
  const type = async (text) => {
    await btn("Type instead");
    await p.fill(".textAnswer textarea", text);
    await btn("Continue →");
  };
  await p.setViewportSize({ width: 1440, height: 900 });
  await heading("one thing");
  await shot("Check-in");
  await btn("Tap to answer");
  await p.waitForTimeout(1100);
  await shot("Listening");
  await btn("Cancel");
  await btn("Tap to answer");
  await p.evaluate(() =>
    window.currentSpeech.onresult({
      results: [
        Object.assign([{ transcript: "Partial phrase" }], { isFinal: false }),
      ],
    }),
  );
  await btn("Stop and use answer");
  assert.equal(
    await p.locator(".textAnswer textarea").inputValue(),
    "Partial phrase",
  );
  await btn("Use voice");
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("Check-in-phone");
  await p.setViewportSize({ width: 1440, height: 900 });
  await voice(
    "Finish portfolio tomorrow at 9 AM, practice DSA tomorrow at 1 PM and go to the gym tomorrow at 6 PM",
  );
  await heading("Does this plan");
  assert.equal(await p.locator(".vRow").count(), 3);
  await p.setViewportSize({ width: 390, height: 844 });
  await shot("Plan-review");
  await voice("gym at 7 PM");
  await p.locator(".vRows").filter({ hasText: "7:00 PM" }).waitFor();
  await btn("Edit plan");
  await btn("Done editing");
  await voice("Haan");
  await heading("all set");
  await btn("Start focus · 25 min");
  await voice("Pause");
  await btn("Resume");
  await btn("End session");
  await voice("Schedule overlapping work tomorrow at 9 AM");
  await heading("Does this plan");
  await btn("Save plan");
  await p.getByRole("alert").filter({ hasText: "Nothing was saved" }).waitFor();
  await btn("Discard");
  await voice("Aaj DSA karna hai aur gym jaana hai");
  await heading("What comes");
  await voice("gym");
  await heading("How much");
  await voice("45 minutes");
  await heading("Does this plan");
  await voice("No");
  await heading("one thing");
  await type("Remember that I like quiet mornings");
  await heading("Does this plan");
  await btn("Save plan");
  await heading("all set");
  await btn("New check-in →");
  await voice("I am procrastinating");
  await btn("Start 5 minutes");
  await btn("End session");
  await btn("Menu");
  await btn("Evening check-in");
  await voice("Gym ho gaya");
  await heading("Does this plan");
  await btn("Discard");
  await voice("Find free time for reading");
  await heading("Does this plan");
  assert.equal(
    await p
      .locator(".vSummary > div")
      .first()
      .evaluate((e) => e.firstChild.textContent),
    "reading",
  );
  await btn("Discard");
  await voice("कल शाम ६ बजे जिम जाना है");
  await p.locator(".vRows").filter({ hasText: "6:00 PM" }).waitFor();
  await btn("Discard");
  await p.evaluate(() =>
    fetch("/api/entry", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Life": "calendar" },
      body: JSON.stringify({
        value: { kind: "task", title: "Prepare sketchbook" },
        requestId: crypto.randomUUID(),
      }),
    }),
  );
  await p.reload();
  await heading("one thing");
  await type("Plan tomorrow");
  await p.locator(".vRows").filter({ hasText: "Prepare sketchbook" }).waitFor();
  await btn("Save plan");
  await heading("all set");
  await btn("New check-in →");
  await p.evaluate(() => {
    window.SpeechRecognition = undefined;
    window.webkitSpeechRecognition = undefined;
  });
  await btn("Tap to answer");
  await p.locator(".textAnswer textarea").waitFor();
  await btn("Use voice");
  await p.route("**/api/calendar?*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), cloud: true },
    });
  });
  let audioSize = 0;
  await p.route("**/api/voice/transcribe?language=en", (route) => {
    audioSize = route.request().postDataBuffer()?.length;
    return route.fulfill({ json: { text: "Remember my morning walk" } });
  });
  await p.route("**/api/voice/think", (route) =>
    route.fulfill({
      json: { actions: [{ type: "memory", title: "Morning walk" }] },
    }),
  );
  await p.evaluate(() => {
    localStorage.lifeCloud = "yes";
  });
  await p.reload();
  await heading("one thing");
  await p.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const ac = new AudioContext(),
        dest = ac.createMediaStreamDestination(),
        source = ac.createOscillator();
      if (window.sendSound) source.connect(dest);
      source.start();
      window.testAudio = ac;
      return dest.stream;
    };
  });
  await btn("Tap to answer");
  await p.waitForTimeout(900);
  await btn("Stop and use answer");
  await p.getByText(/microphone is too quiet/).waitFor();
  assert.equal(audioSize, 0);
  await p.evaluate(async () => {
    await window.testAudio.close();
    window.sendSound = true;
  });
  await btn("Tap to answer");
  await p.waitForTimeout(700);
  assert.ok(
    await p
      .locator(".vWave i")
      .last()
      .evaluate((bar) => parseFloat(bar.style.height) > 6),
  );
  await btn("Stop and use answer");
  await p.locator(".vRows").filter({ hasText: "Morning walk" }).waitFor();
  assert.ok(audioSize > 0);
  await p.evaluate(() => {
    localStorage.removeItem("lifeCloud");
    return window.testAudio.close();
  });
  await btn("Discard");
  await btn("Menu");
  await btn("Today");
  await p.locator(".hub").waitFor();
  console.log("Voice and typed check-ins passed");
};
