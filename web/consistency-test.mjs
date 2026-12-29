import assert from "node:assert/strict";
import { calculate, weekOf, shift } from "./app/consistency.mjs";
const today = "2026-12-29";
const habit = {
  kind: "habit",
  created: "2026-12-21T12:00",
  title: "Reading",
  target: 7,
  days: ["2026-12-21", "2026-12-27", "2026-12-28"],
};
const task = { kind: "task", due: today, done: today };
const items = [habit, task, { ...task, due: "2026-12-30", done: null }];
const stats = calculate(items, [], today, "Weekly");
assert.equal(stats.rate, 67);
assert.equal(stats.delta, 17);
assert.equal(stats.run, 2);
assert.equal(stats.completed, 1);
assert.equal(stats.total, 1);
assert.equal(stats.days.has("2026-12-30"), false);
const all = calculate(items, [], today, "All time");
assert.equal(all.best, 3);
assert.equal(all.rate, 40);
assert.equal(all.scores[0].rate, 33);
assert.equal(calculate([], [], today, "Monthly").rate, null);
assert.equal(calculate([habit], [], today, "Weekly").run, 1);
assert.equal(calculate([habit], [], shift(today, 1), "Weekly").run, 0);
assert.equal(
  calculate([{ ...habit, target: 3 }], [], today, "All time").rate,
  75,
);
assert.equal(
  calculate([], [{ day: today, done: true }], today, "Yearly").completed,
  1,
);
assert.equal(weekOf("2027-01-01"), "2026-12-28");
assert.equal(shift("2024-02-28", 1), "2024-02-29");
console.log(
  "Consistency, streaks, flexible habits and future exclusions passed",
);
