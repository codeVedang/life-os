import {
  key,
  add,
  date,
  stamp,
  api,
  zone,
  kinds,
  fresh,
  slots,
  assist,
  active,
} from "./tools";
import { answer, blank, order } from "./model";

export const yes =
  /^(?:yes|yep|yeah|yup|okay|ok|save|sure|confirm|looks good|done|haan|ha|han|theek hai|हाँ|हां|ठीक है|जी हाँ)(?: please| save it| save| karo| kar do| the plan)?$/i;
export const no =
  /^(?:no|nope|cancel|discard|stop|reset|start over|nahi|nahin|नहीं|रद्द करो)$/i;
export const clean = (s) =>
  s
    .trim()
    .replace(/[.!?।]+$/, "")
    .replace(/,\s*/g, " ")
    .trim();
export const cloudOn = (data) => data.cloud && localStorage.lifeCloud === "yes";
export const clock = (s) =>
  new Date(s).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
export const shortDate = (s) =>
  s.slice(0, 10) === key(new Date())
    ? ""
    : date(s).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) +
      " · ";
export function duration(text) {
  const match = text.match(
    /(\d+(?:\.\d+)?)\s*(minutes?|mins?|m\b|hours?|hrs?|h\b|ghante?|ghanta|मिनट|घंटे|घंटा)/i,
  );
  return match
    ? Math.min(
        720,
        Math.max(
          5,
          Math.round(+match[1] * (/^(h|g|घ)/i.test(match[2]) ? 60 : 1)),
        ),
      )
    : 0;
}
export function normal(text) {
  return text
    .replace(/\b([ap])\.m\.?/gi, "$1m")
    .replace(/[०-९]/g, (n) => String(n.charCodeAt(0) - 2406))
    .replace(/सुबह|subah/gi, "morning")
    .replace(/शाम|shaam|sham\b/gi, "evening")
    .replace(/रात|raat/gi, "night")
    .replace(/आज|\baaj\b/gi, "today")
    .replace(/कल|\bkal\b/gi, "tomorrow")
    .replace(/और|\baur\b/gi, " and ")
    .replace(/करना है|जाना है|karna hai|jana hai|jaana hai/gi, "")
    .replace(/मुझे|\bmujhe\b/gi, "")
    .replace(/जिम/gi, "Gym")
    .replace(/प्रोजेक्ट/g, "Project")
    .replace(/डीएसए/g, "DSA")
    .replace(/हो गया|कर लिया|ho gaya|kar liya|gym gaya/gi, (s) =>
      s === "gym gaya" ? "Gym done" : " done",
    )
    .replace(/हर दिन|रोज़?|roz\b|every day/gi, "daily")
    .replace(/एक घंटा|one hour|ek ghanta/gi, "1 hour")
    .replace(
      /(morning|evening|night)\s*(\d{1,2}(?::\d{2})?)\s*(?:baje|बजे)?/gi,
      (_, p, t) =>
        t + " " + (p.toLowerCase() === "morning" ? "AM" : "PM") + " ",
    )
    .replace(/(\d+)\s*(?:बजे|baje)/gi, "at $1")
    .replace(/\s+/g, " ")
    .trim();
}
export async function parseTime(s, base = new Date()) {
  const chrono = await import("chrono-node/en");
  const text = normal(s);
  const parsed = chrono.parse(text, base, { forwardDate: true })[0];
  const t = parsed?.start.date();
  const h = parsed?.start.isCertain("hour");
  const when =
    parsed?.start.isCertain("day") ||
    parsed?.start.isCertain("weekday") ||
    /\b(today|tomorrow)\b/i.test(text);
  return {
    date: t && when ? key(t) : "",
    time: t && h ? stamp(t).slice(11) : "",
    phrase: parsed?.text || "",
  };
}
export const itemTitle = (r) => r.event?.title || r.item?.title || r.title;
const types = [
  "task",
  "event",
  "habit",
  "note",
  "goal",
  "memory",
  "study",
  "job",
  "complete",
  "missed",
];
const isPast = (s) => new Date(s).getTime() <= Date.now();
export function localPart(raw) {
  const s = normal(raw);
  const complete = /\b(completed|finished|done|did|logged|went to)\b/i.test(s);
  const missed =
    /\b(missed|skipped|didn't|nahi kiya|nahi gaya|did not)\b|नहीं/i.test(s);
  const prefix =
    /^(?:i (?:want|need) to |i |please |my )?(?:create |save |add |set |start )?(?:a |an )?(task|event|habit|goal|note|remember|preference|memory|learn|study plan|job application|job|interview|reminder)\b(?: that| to| for| is)?[: ]*/i.exec(
      s,
    );
  const type =
    {
      remember: "memory",
      preference: "memory",
      "job application": "job",
      "study plan": "study",
      learn: "study",
      interview: "event",
      reminder: "event",
    }[prefix?.[1].toLowerCase()] || prefix?.[1].toLowerCase();
  let kind = /pet|dog|vet\b|cat\b|puppy|kutta|कुत्त/i.test(s)
    ? "Pet care"
    : /interview/i.test(s)
      ? "Interview"
      : /family|mummy|mother|dad|papa|mom|मम्मी/i.test(s)
        ? "Family"
        : /clean|household|laundry|chores/i.test(s)
          ? "Household"
          : /deadline|due date/i.test(s)
            ? "Deadline"
            : /birthday|anniversary/i.test(s)
              ? "Important date"
              : /appointment|meeting|schedule|remind|reminder|call /i.test(s)
                ? "Event"
                : "Task";
  let title = s
    .replace(prefix?.[0] || /^$^/, "")
    .replace(
      /^(?:i |please )?(?:want to |need to |have to |schedule |remind me to |add |book |finished |completed |did |went to |missed |skipped |my )+/i,
      "",
    )
    .replace(/\s+(?:done|completed|finished|missed|nahi kiya|nahi gaya)$/i, "")
    .trim();
  if (kind === "Interview" && prefix?.[1].toLowerCase() === "interview")
    title = "Interview " + title;
  return {
    type: missed
      ? "missed"
      : complete
        ? "complete"
        : type ||
          (/^I prefer/i.test(s)
            ? "memory"
            : /daily|weekly|monthly/i.test(s) && kind === "Task"
              ? "habit"
              : kind === "Task"
                ? "task"
                : "event"),
    title: title || s,
    kind,
  };
}
async function parts(text, data, day) {
  if (cloudOn(data)) {
    const context = {
      day,
      zone: zone(),
      preferences: data.items
        .filter((i) => ["memory", "goal"].includes(i.kind) && !i.done)
        .slice(0, 8)
        .map((i) => i.title),
    };
    return api("voice/think", {
      text,
      consent: true,
      mode: "checkin",
      context: JSON.stringify(context),
    });
  }
  const s = normal(text);
  if (
    /^(?:show|what|which|how|who|where|tell me|explain|when|why|am i|do i|list|recall|teach me|my weekly report)\b/i.test(
      s,
    ) ||
    text.endsWith("?")
  )
    return {
      answer: await answer(text, data.items, data.events, day, false),
      actions: [],
    };
  const chunks = /^(note|remember|save note|add note)\b/i.test(s)
    ? [s]
    : s.split(
        /\s*(?:[,;\n।]|\.(?=\s)|\band then\b|\band\b|\bthen\b|\bbut\b|\bphir\b)\s*/i,
      );
  let actions = [];
  let sharedDay = "";
  for (const chunk of chunks.filter(Boolean)) {
    const p = localPart(chunk);
    if (!["note", "memory", "goal", "job"].includes(p.type)) {
      const mins = duration(chunk);
      p.minutes = mins || 30;
      const pure = p.title.replace(
        /(?:for )?\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?|ghante?|मिनट|घंटे)\b/i,
        "",
      );
      const at = await parseTime(pure);
      if (at.date) sharedDay = at.date;
      p.date = at.date || sharedDay;
      p.time = at.time;
      p.repeat = /daily/i.test(chunk)
        ? "DAILY"
        : /weekly/i.test(chunk)
          ? "WEEKLY"
          : /monthly/i.test(chunk)
            ? "MONTHLY"
            : /birthday|anniversary|yearly/i.test(chunk)
              ? "YEARLY"
              : "";
      const title = pure
        .replace(at.phrase, "")
        .replace(
          /\b(?:daily|weekly|monthly|yearly|today|tomorrow|morning|evening|night)\b/gi,
          "",
        )
        .replace(/\s+(at|on|from)$/i, "")
        .replace(/\s+/g, " ")
        .trim();
      p.title = title || p.title;
    }
    actions.push(p);
  }
  return { actions };
}
export function same(a, b) {
  const lower = (s) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N} ]/gu, "")
      .trim();
  const x = lower(a),
    y = lower(b);
  return x && y && (x.includes(y) || y.includes(x));
}
export function logAction(i) {
  if (i.display)
    return {
      op: "complete",
      title: i.title,
      id: i.id,
      version: i.version,
      occurrence: i.occurrence,
    };
  return {
    op: ["habit", "study"].includes(i.kind) ? "log" : "done",
    title: i.title,
    id: i.id,
    version: i.version,
  };
}
function completion(p, data, day) {
  const choices = [
    ...data.items.filter(
      (i) =>
        ["habit", "study", "task", "goal"].includes(i.kind) &&
        !i.done &&
        !i.days.includes(day),
    ),
    ...data.events.filter((e) => active(e, day) && e.status === "Scheduled"),
  ].filter((i) => same(i.title, p.title));
  if (choices.length === 1) return logAction(choices[0]);
  if (choices.length > 1)
    throw Error("Which one did you finish? Please use the full title.");
  const habit = /gym|exercise|walk|workout|read|yoga/i.test(p.title);
  return {
    op: "create",
    item: blank(habit ? "habit" : "task", {
      title: p.title,
      ...(habit ? { days: [day] } : { done: day }),
    }),
  };
}
export async function interpret(text, data, hours) {
  const today = key(new Date());
  const s = normal(text);
  if (
    /^(move|reschedule|shift|find (?:me )?(?:some )?(?:free )?time for|remind me (?:of|about|for) .* before)/i.test(
      s,
    )
  ) {
    const r = await assist(s, data.events, hours);
    const e = r.draft || (r.options?.length && { ...r.base, ...r.options[0] });
    if (e && !e.id && /^find /i.test(s))
      return { actions: [{ op: "schedule", event: e }] };
    if (e?.id)
      return {
        actions: [
          {
            op: "move",
            id: e.id,
            version: e.version,
            occurrence: e.occurrence,
            event: e,
          },
        ],
      };
    if (!e)
      return {
        answer: r.message || "Which event should I change?",
        actions: [],
      };
  }
  const result = await parts(text, data, today);
  const actions = [];
  const busy = [...data.events];
  for (const raw of result.actions) {
    if (
      !types.includes(raw?.type) ||
      typeof raw.title !== "string" ||
      !raw.title.trim()
    )
      continue;
    const p = { ...raw, title: raw.title.trim().slice(0, 500) };
    const day =
      /^\d{4}-\d\d-\d\d$/.test(p.date) && !isNaN(+date(p.date))
        ? p.date
        : today;
    const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(p.time) ? p.time : "";
    const minutes =
      Number.isInteger(p.minutes) && p.minutes >= 5 && p.minutes <= 720
        ? p.minutes
        : 30;
    if (p.type === "complete") {
      actions.push(completion(p, data, today));
      continue;
    }
    if (["job", "habit", "note", "memory", "study", "goal"].includes(p.type)) {
      actions.push({
        op: "create",
        item: blank(p.type, {
          title: p.title,
          minutes,
          topic: p.type === "study" ? "Technology" : "",
          due: p.date ? day : time && p.type !== "habit" ? day : null,
          reminder: time,
        }),
      });
      continue;
    }
    const from = p.type === "missed" ? key(add(new Date(), 1)) : day;
    const slot = time
      ? { start: from + "T" + time }
      : slots(busy, date(from), hours, minutes)[0];
    if (!slot) {
      actions.push({
        op: "create",
        item: blank("task", { title: p.title, minutes, due: day }),
      });
      continue;
    }
    const end = stamp(new Date(+new Date(slot.start) + minutes * 60000));
    const start = slot.start;
    const event = {
      ...fresh(from),
      start,
      end,
      title: p.title,
      kind: kinds.includes(p.kind) ? p.kind : "Task",
      repeat: ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(p.repeat)
        ? p.repeat
        : "",
      reminders: [10],
    };
    const row = { op: "schedule", event };
    if (isPast(start) && !p.date && time) {
      event.start = key(add(new Date(), 1)) + "T" + time;
      event.end = stamp(new Date(+new Date(event.start) + minutes * 60000));
    }
    actions.push(row);
    busy.push({
      status: "Scheduled",
      epoch: +new Date(event.start) / 1000,
      endEpoch: +new Date(event.end) / 1000,
    });
  }
  return { actions, answer: result.answer };
}
export function priorityFirst(actions, index) {
  const copy = [...actions],
    first = copy[0],
    chosen = copy[index];
  if (index > 0 && chosen.event && first.event) {
    const targets = copy.map((i) => i.event?.start);
    copy.unshift(...copy.splice(index, 1));
    return copy.map((i, k) =>
      i.event && targets[k] ? retime(i, targets[k]) : i,
    );
  }
  return copy;
}
export function retime(row, start, minutes) {
  const event = row.event;
  const delta = minutes
    ? minutes * 60000
    : +new Date(event.end) - new Date(event.start);
  return {
    ...row,
    event: { ...event, start, end: stamp(new Date(+new Date(start) + delta)) },
  };
}
export async function correct(text, actions) {
  const s = normal(text);
  let matches = actions.filter((a) => same(itemTitle(a), s));
  if (!matches.length) {
    const words = new Set(s.toLowerCase().split(/\s+/));
    matches = actions.filter((a) =>
      itemTitle(a)
        .toLowerCase()
        .split(/\s+/)
        .some(
          (w) =>
            w.length >= 3 &&
            !["the", "and", "for", "from", "with"].includes(w) &&
            words.has(w),
        ),
    );
  }
  const id = matches.length === 1 ? actions.indexOf(matches[0]) : -1;
  const nth = /\b(first|second|third|fourth|last)\b/i
    .exec(s)?.[1]
    .toLowerCase();
  const index =
    id >= 0
      ? id
      : nth === "last"
        ? actions.length - 1
        : nth
          ? ["first", "second", "third", "fourth"].indexOf(nth)
          : actions.length === 1
            ? 0
            : -1;
  if (index < 0 || index >= actions.length)
    throw Error(
      "Say the task name and the new time, for example “Gym at 6 PM”.",
    );
  const row = actions[index];
  if (/^(delete|drop|remove|skip)\b/i.test(s))
    return actions.filter((_, i) => i !== index);
  if (!row.event) throw Error("Choose Edit plan to change this entry.");
  const mins = duration(s);
  if (mins && row.op === "plan")
    throw Error("Change task durations in Planner first.");
  const at = await parseTime(
    s.replace(/(?:for )?\d+\s*(?:hours?|minutes?|mins?)/i, ""),
    new Date(),
  );
  if (!at.time && !at.date && !mins)
    throw Error("What time should I use? Say “6 PM” or select Edit plan.");
  const start =
    (at.date || row.event.start.slice(0, 10)) +
    "T" +
    (at.time || row.event.start.slice(11, 16));
  return actions.map((r, i) => (i === index ? retime(r, start, mins) : r));
}
