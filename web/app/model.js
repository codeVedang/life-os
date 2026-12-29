import { api, add, key, fmt, date, stamp, zone, active, slots } from "./tools";

export const areas = [
  "Home",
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
];
export const labels = {
  task: "task",
  habit: "habit",
  goal: "goal",
  note: "note",
  study: "learning plan",
  job: "application",
  memory: "preference",
};
export const stages = ["Saved", "Applied", "Interview", "Offer", "Closed"];
export const careTypes = ["Family", "Pet care", "Household", "Important date"];
export const subjects = [
  [
    "Technology",
    "Algorithm design",
    "A linear search checks each item in turn. Binary search discards half of a sorted range after each comparison.",
    "Trace both searches for 17 in 2, 4, 6, 9, 11, 17, 22.",
    "Why must the second list be sorted?",
    "The ordering tells you which half cannot contain the target.",
  ],
  [
    "Science",
    "Design an experiment",
    "An independent variable is what you deliberately change. The dependent variable is the outcome you measure. Keep other conditions consistent.",
    "Design a paper airplane test with two wing widths.",
    "Name one control in your test.",
    "Use the same paper, launch height or throwing method for every trial.",
  ],
  [
    "History",
    "Reading sources",
    "A diary written during an event is a primary source. Later accounts can compare many witnesses, each with a different vantage point.",
    "Compare a family photograph with a later retelling of that day.",
    "Why might the accounts differ?",
    "The frame excludes context, and memory changes over time.",
  ],
  [
    "Psychology",
    "Retrieval practice",
    "Trying to recall an idea before checking your notes helps reveal gaps in understanding.",
    "Close a book, write three claims from memory, then verify each one.",
    "What should you do after a failed recall?",
    "Check the source, correct the gap and revisit it later.",
  ],
  [
    "Philosophy",
    "Building arguments",
    "A valid argument has a conclusion that must follow if its premises are true. Soundness also requires true premises.",
    "Write a valid argument with one obviously false premise.",
    "Can a valid argument be unsound?",
    "Yes. For instance, all cats fly, Momo is a cat, therefore Momo flies.",
  ],
  [
    "Communication",
    "Active listening",
    "Summarize the other person’s point, check that your interpretation is right and ask an open question.",
    "Turn a recent disagreement into a neutral one-sentence summary.",
    "What makes a question open?",
    "It invites an explanation beyond yes or no.",
  ],
  [
    "Finance",
    "Simple and compound growth",
    "Simple growth uses the original amount each period. Compound growth uses the current total, including past growth.",
    "Compare ₹100 growing by ₹10 each year with 10% annual compound growth for two years.",
    "What are the two totals?",
    "₹120 and ₹121 respectively.",
  ],
  [
    "Fitness",
    "Tracking a routine",
    "Frequency describes how often you do something. Duration measures how long each session lasts. They answer different questions about consistency.",
    "Log the days and length of a familiar activity for one week.",
    "Three walks of 15 minutes each give what total duration?",
    "45 minutes across three sessions.",
  ],
  [
    "Practical skills",
    "Estimate a project",
    "Break work into pieces, estimate each piece, and identify steps that must happen in order.",
    "Write the steps and time needed to organize a drawer.",
    "What is a dependency?",
    "A step that needs another step or resource before it can start.",
  ],
  [
    "Arts",
    "Negative space",
    "The gaps around a subject have shapes of their own. Drawing them can help you judge proportions.",
    "Sketch a plant using just the gaps between leaves.",
    "What is the negative space in a chair drawing?",
    "The open shapes between its legs, back and surroundings.",
  ],
  [
    "Literature",
    "Point of view",
    "A first-person narrator describes their own experience. A third-person narrator can follow one character or several.",
    "Describe a train journey twice, once as the traveller and once as a stranger.",
    "What might the stranger leave out?",
    "Private thoughts and memories the traveller has not shared.",
  ],
];
export const blank = (kind, extra = {}) => ({
  kind,
  title: "",
  text: "",
  topic: "",
  days: [],
  target: 7,
  due: null,
  done: null,
  reminder: "",
  priority: "Normal",
  stage: "Saved",
  minutes: 30,
  url: "",
  tz: zone(),
  ...extra,
});
export const update = (value, extra = {}) =>
  api("entry", {
    id: value.id,
    version: value.version,
    value,
    requestId: crypto.randomUUID(),
    ...extra,
  });
export const monday = (d) => add(d, -((d.getDay() + 6) % 7));
export const rank = (t) => ["High", "Normal", "Low"].indexOf(t.priority);
export const order = (a, b) =>
  rank(a) - rank(b) || (a.due || "9999").localeCompare(b.due || "9999");
export function streak(it, today) {
  let d = date(today),
    n = 0;
  if (!it.days.includes(today)) d = add(d, -1);
  while (it.days.includes(key(d))) {
    n++;
    d = add(d, -1);
  }
  return n;
}
export function propose(tasks, events, day, hours) {
  const busy = [...events],
    blocks = [],
    rest = [];
  for (const t of tasks.slice().sort(order)) {
    const slot = slots(busy, date(day), hours, t.minutes)[0];
    if (!slot || !slot.start.startsWith(day) || blocks.length >= 50) {
      rest.push(t);
      continue;
    }
    blocks.push({ ...t, ...slot });
    busy.push({
      status: "Scheduled",
      epoch: +new Date(slot.start) / 1000,
      endEpoch: +new Date(slot.end) / 1000,
    });
  }
  return { blocks, rest, requestId: crypto.randomUUID() };
}
export function inbox(items, events, today) {
  const ignored = new Set(
    items
      .filter((i) => i.kind === "dismiss" && i.due === today)
      .map((i) => i.title),
  );
  const notices = [];
  const push = (x, desc, urgent = false) => {
    const id = x.id + (x.display || "");
    if (!ignored.has(id)) notices.push({ id, x, desc, urgent });
  };
  for (const i of items) {
    if (i.done || ["chat", "dismiss"].includes(i.kind)) continue;
    if (i.kind === "habit" && !i.days.includes(today))
      push(i, "Habit still open today");
    else if (
      i.due &&
      i.due <= key(add(date(today), 1)) &&
      !["Closed", "Offer"].includes(i.stage)
    )
      push(
        i,
        (i.due < today
          ? "Overdue · "
          : i.due === today
            ? "Due today · "
            : "Tomorrow · ") + labels[i.kind],
        i.due < today,
      );
    else if (i.kind === "task" && i.priority === "High")
      push(i, "High priority · needs a time");
  }
  for (const e of events) {
    if (e.status !== "Scheduled") continue;
    if (e.endEpoch * 1000 < Date.now()) {
      if (
        ["Deadline", "Task", "Household", "Pet care"].includes(e.kind) &&
        e.display.slice(0, 10) >= key(add(date(today), -14))
      )
        push(e, "Check completion · " + e.display.replace("T", " "), true);
    } else if (e.epoch * 1000 <= Date.now() + 86400000)
      push(e, "Coming up · " + e.display.replace("T", " "));
  }
  return notices.sort((a, b) => Number(b.urgent) - Number(a.urgent));
}
export function report(items, events, week) {
  const start = key(week),
    end = key(add(week, 7)),
    within = (s) => s && s >= start && s < end;
  const all = (kind) => items.filter((i) => i.kind === kind);
  const scheduled = events.filter(
    (e) => within(e.display) && e.status !== "Cancelled",
  );
  const count = (kind) => all(kind).filter((i) => within(i.done)).length;
  const logs = (kind) =>
    all(kind).reduce((n, i) => n + i.days.filter(within).length, 0);
  const learned = all("study").reduce(
    (n, i) =>
      n +
      i.days
        .filter(within)
        .reduce((sum, d) => sum + (i.lengths?.[d] ?? i.minutes), 0),
    0,
  );
  const apps = all("job").filter((i) =>
    within(key(new Date(i.created))),
  ).length;
  const done = scheduled.filter((e) => e.status === "Completed");
  const daily = Array.from({ length: 7 }, (_, n) => {
    const day = key(add(week, n));
    return {
      day,
      total:
        items.filter((i) => i.days.includes(day) || i.done === day).length +
        done.filter((e) => e.display.startsWith(day)).length,
    };
  });
  return {
    daily,
    metrics: [
      [
        "Tasks finished",
        count("task") + done.filter((e) => e.kind === "Task").length,
      ],
      ["Habit check-ins", logs("habit")],
      ["Learning minutes", learned],
      ["Goals reached", count("goal")],
      ["Jobs added", apps],
      [
        "Interviews scheduled",
        scheduled.filter((e) => e.kind === "Interview").length,
      ],
      ["Care completed", done.filter((e) => careTypes.includes(e.kind)).length],
      ["Study days logged", logs("study")],
    ],
    done,
    scheduled,
  };
}
export async function answer(q, items, events, today, model) {
  const query = q.toLowerCase(),
    rows = items.filter((i) => !["dismiss", "chat"].includes(i.kind));
  const summary = (a) =>
    a
      .slice(0, 12)
      .map(
        (i) =>
          "• " +
          i.title +
          (i.kind === "job" ? " · " + i.stage : "") +
          (i.due ? " · " + i.due : "") +
          (i.text ? " — " + i.text.slice(0, 220) : ""),
      )
      .join("\n") || "Nothing recorded here yet.";
  const words =
    query
      .match(/[a-z0-9\u0900-\u097f]{3,}/g)
      ?.filter(
        (w) =>
          ![
            "the",
            "what",
            "how",
            "can",
            "have",
            "for",
            "are",
            "and",
            "about",
            "tell",
            "your",
            "that",
            "from",
            "where",
            "did",
            "when",
            "does",
            "with",
            "will",
            "this",
          ].includes(w),
      ) || [];
  const score = (s) => words.filter((w) => s.toLowerCase().includes(w)).length;
  const matches = rows
    .map((i) => [i, score([i.title, i.topic, i.text].join(" "))])
    .filter(([, n]) => n)
    .sort((a, b) => b[1] - a[1])
    .map(([i]) => i);
  const tasks = rows.filter((i) => i.kind === "task" && !i.done).sort(order);
  const focus = rows.filter(
    (i) => i.kind === "memory" || (i.kind === "goal" && !i.done),
  );
  if (
    /^(show|list|what|which|tell|do you|recall).*(prefer|remember|memories|goals?)/i.test(
      q,
    )
  )
    return summary(focus);
  if (
    /^(show|list|what|which|tell).*(task|priorit|next step|focus on)/i.test(q)
  )
    return (
      "Your priorities\n" +
      summary(tasks) +
      "\n\nGoals and preferences\n" +
      summary(focus)
    );
  if (/my habits?|my streak|habit streak/.test(query))
    return (
      rows
        .filter((i) => i.kind === "habit")
        .map((i) => i.title + " · " + streak(i, today) + " day streak")
        .join("\n") || "No habits tracked yet."
    );
  if (/weekly report|progress this week/.test(query))
    return report(items, events, monday(date(today)))
      .metrics.map((m) => m.join(" · "))
      .join("\n");
  if (
    /^(list|show|what|when|am i|do i).*(schedule|today|tomorrow|this week|appointments?|free|calendar)/i.test(
      q,
    )
  ) {
    const { assist } = await import("./tools");
    const result = await assist(q, events, [8, 22]);
    return (
      result.message +
      "\n" +
      (result.list || [])
        .map((e) => e.display.replace("T", " ") + " · " + e.title)
        .join("\n")
    );
  }
  if (model) {
    const recent = items
      .filter((i) => i.kind === "chat")
      .slice(0, 4)
      .reverse()
      .map((i) => [i.title, i.text.slice(0, 600)]);
    const context = JSON.stringify({
      today,
      recent,
      memory: summary(focus),
      tasks: summary(tasks),
      relevant: summary(matches),
      calendar: events
        .filter((e) => e.display >= today && e.status === "Scheduled")
        .slice(0, 12)
        .map((e) => [e.title, e.display]),
    }).slice(0, 12000);
    if (model === "cloud")
      return (
        await api("voice/think", {
          mode: "assistant",
          text: q,
          consent: true,
          context,
        })
      ).text;
    return (await api("ask", { prompt: q, context })).answer;
  }
  const lesson = subjects.find(
    (s) => score(s[1]) >= 1 || query.includes(s[0].toLowerCase()),
  );
  if (matches.length) return "From your workspace\n" + summary(matches);
  if (lesson)
    return lesson[1] + "\n" + lesson[2] + "\n\nTry this\n" + lesson[3];
  return "I can check your plans, recall notes and preferences, or explain a starter lesson. Cloud AI is not connected yet.";
}
