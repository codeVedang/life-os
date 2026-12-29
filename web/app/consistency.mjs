export const dayKey = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
export function shift(day, n) {
  const d = new Date(day + "T12:00");
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
export const weekOf = (day) =>
  shift(day, -((new Date(day + "T12:00").getDay() + 6) % 7));
export const percent = (done, total) =>
  total ? Math.round((100 * done) / total) : null;
export const firstDay = (h) =>
  h.days.reduce((a, b) => (a < b ? a : b), dayKey(new Date(h.created)));
export function calculate(items, scheduled, today, range) {
  const habits = items.filter((i) => i.kind === "habit");
  const tasks = items
    .filter((i) => i.kind === "task")
    .map((i) => ({ day: i.due || i.done || today, done: !!i.done }))
    .concat(scheduled || [])
    .filter((t) => t.day && t.day <= today);
  const week = weekOf(today);
  const earliest = [
    ...tasks.map((t) => t.day),
    ...habits.map(firstDay),
    today,
  ].sort()[0];
  const from = {
    Weekly: week,
    Monthly: today.slice(0, 8) + "01",
    Yearly: today.slice(0, 4) + "-01-01",
    "All time": earliest,
  }[range];
  const days = new Map();
  const bucket = (d) => {
    if (!days.has(d)) days.set(d, { done: 0, total: 0 });
    return days.get(d);
  };
  for (const t of tasks) {
    const b = bucket(t.day);
    b.total++;
    if (t.done) b.done++;
  }
  const scores = [];
  for (const h of habits) {
    const logs = new Set(h.days),
      start = firstDay(h);
    let done = 0,
      total = 0;
    // Flexible weekly goals only owe missed sessions once the week ends.
    let logged = 0,
      available = 0;
    for (let d = start; d <= today; d = shift(d, 1)) {
      const b = bucket(d),
        hit = logs.has(d);
      let owed = 0;
      if (h.target < 7) {
        available++;
        if (hit) {
          logged++;
          owed++;
        }
        if (new Date(d + "T12:00").getDay() === 0) {
          owed += Math.max(0, Math.min(available, h.target) - logged);
          logged = available = 0;
        }
      } else owed++;
      b.total += owed;
      if (hit) b.done++;
      if (d >= from) {
        total += owed;
        if (hit) done++;
      }
    }
    if (total) scores.push({ title: h.title, rate: percent(done, total) });
  }
  scores.sort((a, b) => b.rate - a.rate);
  function rate(lo, hi) {
    let done = 0,
      total = 0;
    for (const [d, b] of days)
      if (d >= lo && d <= hi) {
        done += b.done;
        total += b.total;
      }
    return percent(done, total);
  }
  let run = 0,
    best = 0;
  for (let d = from; d <= today; d = shift(d, 1)) {
    if (days.get(d)?.done) run++;
    else if (d !== today) run = 0;
    best = Math.max(best, run);
  }
  const current = rate(week, today),
    prior = rate(shift(week, -7), shift(today, -7));
  const due = tasks.filter((t) => t.day >= from);
  return {
    days,
    from,
    rate: rate(from, today),
    best,
    run,
    scores,
    delta: current === null || prior === null ? null : current - prior,
    completed: due.filter((t) => t.done).length,
    total: due.length,
  };
}
