export const cats = [
  "Study",
  "Health",
  "Personal",
  "Important",
  "Work",
  "Other",
];
export const kinds = [
  "Event",
  "Task",
  "Deadline",
  "Important date",
  "Family",
  "Pet care",
  "Household",
  "Interview",
  "Learning",
];
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const pad = (n) => String(n).padStart(2, "0");
export const key = (d) =>
  [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join("-");
export const date = (s) => new Date(s.slice(0, 10) + "T12:00");
export const stamp = (d) =>
  key(d) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes());
export const add = (d, n) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
export const fmt = (d, opt = { month: "short", day: "numeric" }) =>
  d.toLocaleDateString("en-US", opt);
export const active = (e, d) =>
  e.display.slice(0, 10) <= d && e.finish > d + "T00:00";
export const fresh = (d, time = "09:00") => ({
  title: "",
  start: d + "T" + time,
  end: stamp(new Date(+new Date(d + "T" + time) + 3600000)),
  tz: zone(),
  place: "",
  notes: "",
  kind: "Event",
  cat: "Personal",
  status: "Scheduled",
  repeat: "",
  until: null,
  allDay: false,
  reminders: [],
});
export const hosted = Boolean(process.env.NEXT_PUBLIC_LIFE_API);
export async function requestApi(path, options = {}) {
  const headers = new Headers(options.headers);
  if (hosted)
    headers.set(
      "Authorization",
      "Bearer " + (await (await import("./firebase")).token()),
    );
  return fetch((process.env.NEXT_PUBLIC_LIFE_API || "") + "/api/" + path, {
    ...options,
    headers,
    redirect: "error",
  });
}
export async function attachment(e, item) {
  if (!hosted) return;
  e.preventDefault();
  try {
    const response = await requestApi("attachment/" + item.id);
    if (!response.ok) throw Error("Could not download this attachment.");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await response.blob());
    link.download = item.filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } catch (err) {
    alert(err.message);
  }
}
export async function api(path, body) {
  let r = await requestApi(path, {
    headers: { "Content-Type": "application/json", "X-Life": "calendar" },
    ...(body !== undefined
      ? { method: "POST", body: JSON.stringify(body) }
      : {}),
  });
  let data = await r.json();
  if (!r.ok) {
    let detail = data.detail;
    let error = new Error(
      Array.isArray(detail)
        ? detail[0].msg
        : typeof detail === "string"
          ? detail
          : "Calendar conflict",
    );
    error.clashes = detail?.conflicts;
    error.code = r.status;
    throw error;
  }
  return data;
}
export const native = (message) =>
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));
export const label = (m) =>
  m === 0
    ? "At start"
    : m % 1440 === 0
      ? m / 1440 + " day(s)"
      : m % 60 === 0
        ? m / 60 + " hr"
        : m + " min";
export function slots(events, from, hours, minutes = 60, skip) {
  const options = [];
  for (let i = 0; i < 7 && options.length < 4; i++) {
    let d = add(from, i);
    for (
      let h = hours[0];
      h + minutes / 60 <= hours[1] && options.length < 4;
      h += 0.5
    ) {
      const start = new Date(d);
      start.setHours(Math.floor(h), (h % 1) * 60, 0, 0);
      const end = new Date(+start + minutes * 60000);
      if (
        +start < Date.now() ||
        events.some(
          (e) =>
            e.status === "Scheduled" &&
            !(skip && e.id === skip.id && e.occurrence === skip.occurrence) &&
            e.epoch * 1000 < +end &&
            e.endEpoch * 1000 > +start,
        )
      )
        continue;
      options.push({ start: stamp(start), end: stamp(end) });
      h += Math.max(0, minutes / 60 - 0.5);
    }
  }
  return options;
}
export function editData(e, scope) {
  return {
    ...e,
    start: (scope === "all" ? e.start : e.localStart).slice(0, 16),
    end: (scope === "all" ? e.end : e.localEnd).slice(0, 16),
  };
}
export async function assist(text, events, hours) {
  const chrono = await import("chrono-node/en");
  const now = new Date(),
    today = key(now);
  let q = text.trim().replace(/[?.!]$/, "");
  const future = events.filter(
    (e) => e.endEpoch * 1000 > Date.now() && e.status === "Scheduled",
  );
  if (/^(what|show|list|when|do i|am i)/i.test(q)) {
    const week = /week/i.test(q);
    const d = week
      ? add(now, (-(now.getDay() + 6) % 7) + (/next/i.test(q) ? 7 : 0))
      : chrono.parseDate(q, now, { forwardDate: true }) || now;
    const from = key(d),
      to = key(add(d, week ? 7 : 1));
    const list = events.filter(
      (e) =>
        e.display.slice(0, 10) < to &&
        e.finish > from + "T00:00" &&
        e.status === "Scheduled",
    );
    return {
      message:
        (week ? "Week of " : "Schedule for ") +
        fmt(d) +
        (list.length ? "" : " · No events"),
      list,
    };
  }
  const move = /^(move|reschedule|shift)\s+(?:my )?(.+?)\s+to\s+(.+)/i.exec(q);
  const remind =
    /^remind me (?:about|of|for) (?:my )?(.+?)\s+(?:one|an?|(\d+))\s+(day|hour|minute)s? before/i.exec(
      q,
    );
  let e, what;
  if (move || remind) {
    what = move ? move[2] : remind[1];
    const candidates = future.filter((x) =>
      x.title.toLowerCase().includes(what.toLowerCase()),
    );
    if (!candidates.length)
      return {
        message: "No upcoming match for “" + what + "”. Try its event title.",
      };
    if (new Set(candidates.map((x) => x.id)).size > 1)
      return {
        message: "Which event did you mean? Select it to edit.",
        list: candidates.slice(0, 8),
      };
    e = candidates[0];
    if (remind) {
      let minutes =
        Number(remind[2] || 1) *
        { day: 1440, hour: 60, minute: 1 }[remind[3].toLowerCase()];
      return {
        draft: {
          ...editData(e, "one"),
          reminders: [...new Set([...e.reminders, minutes])],
        },
      };
    }
  }
  let input = move
    ? move[3]
    : q.replace(
        /^(?:please )?(?:schedule|create|add|book|plan|find (?:me )?(?:some )?(?:free )?time for)\s+(?:my )?/i,
        "",
      );
  const duration = /\bfor (\d+)\s*(hours?|minutes?|mins?|hrs?)\b/i.exec(input);
  const minutes = e
    ? (e.endEpoch - e.epoch) / 60
    : duration
      ? Number(duration[1]) *
        (duration[2].toLowerCase().startsWith("h") ? 60 : 1)
      : 60;
  if (duration) input = input.replace(duration[0], "");
  let parsed = chrono.parse(input, move ? new Date(e.display) : now, {
    forwardDate: true,
  })[0];
  let title =
    e?.title ||
    input
      .replace(parsed?.text || "", "")
      .replace(/\s+(at|on|from)$/i, "")
      .trim();
  if (!title)
    return { message: "What should I schedule? Include an event title." };
  let start = parsed?.start.date() || (e ? date(e.display) : now);
  const evening = /evening/i.test(input);
  const windowHours = evening ? [Math.max(17, hours[0]), hours[1]] : hours;
  let draft = e
    ? { ...editData(e, "one"), tz: zone(), allDay: false }
    : { ...fresh(today), title };
  if (!parsed?.start.isCertain("hour") || evening || /^find /i.test(q)) {
    const options = slots(events, start, windowHours, minutes, e);
    return {
      message: options.length
        ? "Available times for " + title
        : "No opening in the next seven days.",
      options,
      base: draft,
    };
  }
  const end = parsed.end?.date() || new Date(+start + minutes * 60000);
  return { draft: { ...draft, start: stamp(start), end: stamp(end) } };
}
