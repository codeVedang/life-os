import { useState, useRef, useEffect } from "react";
import { Modal } from "./editor";

import { areas, labels, order, blank, propose } from "./model";
import { key, fmt, zone, api, active, add } from "./tools";
import { Recorder, elapsed } from "./recorder";
import {
  interpret,
  clock,
  shortDate,
  yes,
  no,
  clean,
  correct,
  itemTitle,
  logAction,
  duration,
  normal,
  same,
  priorityFirst,
  retime,
} from "./intent";
import "./voice.css";

function Sunrise() {
  return (
    <svg
      width="31"
      height="25"
      viewBox="0 0 34 26"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M2 20h30M7 24h20M8 20a9 9 0 1 1 18 0M17 2v5M4 8l4 4M30 8l-4 4M1 14l4 1M33 14l-4 1M10 4l2 4M24 4l-2 4" />
    </svg>
  );
}
function MenuButton({ open }) {
  return (
    <button className="vMenu" onClick={open} aria-label="Menu">
      <svg
        width="26"
        height="24"
        viewBox="0 0 26 24"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M1 8H25M1 16H25" />
      </svg>
      <span>Menu</span>
    </button>
  );
}
export function Landscape({ children, open, locked = false }) {
  const current = new Date();
  return (
    <div className="vShell">
      <div className="vPicture">
        <picture>
          <source media="(max-width:760px)" srcSet="/valley-wide.png" />
          <img alt="" src="/valley.png" fetchPriority="high" />
        </picture>
        <div className="vBrand">
          <svg width="34" height="28" viewBox="0 0 34 28" fill="currentColor">
            <path d="M15 26Q0 24 1 8Q16 10 15 26M18 23Q16 4 33 2Q32 19 18 23" />
          </svg>
          LIFE OS
        </div>
        {!locked && <MenuButton open={open} />}
        <div className="vGreeting">
          {fmt(current, {
            weekday: "long",
            day: "numeric",
            month: "long",
          }).replace(/(\w+) (\d+)$/, "$2 $1")}
          <div>
            Good{" "}
            {current.getHours() < 12
              ? "morning"
              : current.getHours() < 17
                ? "afternoon"
                : "evening"}
            .
          </div>
        </div>
      </div>
      <div className="vPanel">{children}</div>
    </div>
  );
}
export function Gate({
  login,
  error,
  signing,
  preparing,
  reload,
  allowRedirect,
}) {
  return (
    <Landscape locked>
      <div className="vBar">
        <div className="eyebrow">
          <Sunrise />
          Personal workspace
        </div>
      </div>
      <form
        className="vMain vGate"
        onSubmit={(e) => {
          e.preventDefault();
          login();
        }}
      >
        <h1>
          Welcome <em>back.</em>
        </h1>
        <button className="vButton" disabled={signing || preparing}>
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="23"
            height="23"
            fill="currentColor"
          >
            <path d="M22 12.2c0-.8-.1-1.5-.2-2.2H12v4h5.6c-.7 2.7-2.8 4.2-5.6 4.2A6.2 6.2 0 1 1 16.2 7.4l3-3A10.4 10.4 0 1 0 12 22.4c6.2 0 10-4.2 10-10.2Z" />
          </svg>
          {reload
            ? "Reload LIFE OS"
            : preparing
              ? "Loading sign-in…"
              : signing
                ? "Signing in…"
                : "Continue with Google"}
        </button>
        <small>
          Only your approved Google account can open this workspace.
        </small>
        {error && <p role="alert">{error}</p>}
        {allowRedirect && (
          <button
            type="button"
            className="vSameTab"
            disabled={signing || preparing}
            onClick={() => login(true)}
          >
            Sign in with Google in this tab
          </button>
        )}
      </form>
    </Landscape>
  );
}

const cardLabel = {
  create: "Save",
  schedule: "Schedule",
  log: "Check in",
  done: "Complete",
  complete: "Complete",
  move: "Update",
};
function summary(r) {
  if (r.event)
    return (
      <>
        {shortDate(r.event.start).replace(" · ", " ")}
        <span style={{ whiteSpace: "nowrap" }}>{clock(r.event.start)}</span>
      </>
    );
  if (r.op === "create" && r.item.days?.length) return "Check in";
  if (r.item?.done) return "Completed";
  return r.item ? labels[r.item.kind] : cardLabel[r.op];
}
function details(r) {
  const e = r.event;
  if (e)
    return [
      e.kind,
      e.repeat && e.repeat.toLowerCase(),
      Math.round((new Date(e.end) - new Date(e.start)) / 60000) + " min",
      ...e.reminders.map((m) => m + " min before"),
    ]
      .filter(Boolean)
      .join(" · ");
  return [r.item?.due, r.item?.reminder].filter(Boolean).join(" · ");
}
function Review({ rows, editing, setRows }) {
  function patch(i, r) {
    setRows(rows.map((x, j) => (i === j ? r : x)));
  }
  return (
    <div className="vRows">
      {rows.map((r, i) => (
        <div key={i} className="vRow">
          <div className="vSummary">
            <span>{summary(r)}</span>
            <div>
              {itemTitle(r)}
              {details(r) && <small>{details(r)}</small>}
            </div>
          </div>
          {editing && (
            <div className="vEdit">
              {["schedule", "create"].includes(r.op) && (
                <label>
                  Title
                  <input
                    value={itemTitle(r)}
                    onChange={(e) => {
                      const field = r.event ? "event" : "item";
                      patch(i, {
                        ...r,
                        [field]: { ...r[field], title: e.target.value },
                      });
                    }}
                  />
                </label>
              )}
              {r.event && (
                <>
                  <label>
                    Starts
                    <input
                      type="datetime-local"
                      value={r.event.start.slice(0, 16)}
                      onChange={(e) => {
                        if (e.target.value) patch(i, retime(r, e.target.value));
                      }}
                    />
                  </label>
                  <label>
                    Minutes
                    <input
                      type="number"
                      disabled={r.op === "plan"}
                      min="5"
                      max="720"
                      value={Math.round(
                        (+new Date(r.event.end) - new Date(r.event.start)) /
                          60000,
                      )}
                      onChange={(e) => {
                        if (+e.target.value > 0)
                          patch(i, retime(r, r.event.start, +e.target.value));
                      }}
                    />
                  </label>
                </>
              )}
              <button onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                Remove from plan
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
const dayName = () =>
  new Date().getHours() < 12
    ? "Morning"
    : new Date().getHours() < 17
      ? "Afternoon"
      : "Evening";
const storage = "life.focus";
function readTimer() {
  try {
    const t = JSON.parse(sessionStorage.getItem(storage));
    if (t && t.day === key(new Date())) return t;
  } catch {}
  return null;
}
export function VoiceHome({
  data,
  hours,
  go,
  settings,
  theme,
  refresh,
  error,
  blocked,
}) {
  const [phase, setPhase] = useState(() => (readTimer() ? "focus" : "start")),
    [rows, change] = useState([]),
    [menu, open] = useState(false),
    [typing, type] = useState(false),
    [busy, wait] = useState(false),
    [message, report] = useState(""),
    [result, tell] = useState(""),
    [editing, edit] = useState(false),
    [listening, listen] = useState(false),
    [timer, setTimer] = useState(readTimer),
    [now, tick] = useState(Date.now()),
    [last, remember] = useState(""),
    [evening, night] = useState(false);
  const today = key(new Date()),
    request = useRef(""),
    saving = useRef(false);
  const tasks = data.items
    .filter((i) => i.kind === "task" && !i.done)
    .sort(order);
  const scheduled = data.events.filter(
    (e) => active(e, today) && e.status === "Scheduled",
  );
  const target =
    scheduled.find((e) => e.kind === "Task") || tasks[0] || scheduled[0];
  const workingTime = timer?.end
    ? Math.max(0, Math.ceil((timer.end - now) / 1000))
    : timer?.remaining;
  const mode =
    phase === "focus"
      ? "Focus session"
      : phase === "review"
        ? "Plan review"
        : evening
          ? "Evening check-in"
          : dayName() + " check-in";
  useEffect(() => {
    if (timer) {
      sessionStorage.setItem(storage, JSON.stringify(timer));
      const t = setInterval(() => tick(Date.now()), 500);
      return () => clearInterval(t);
    }
    sessionStorage.removeItem(storage);
  }, [timer]);
  useEffect(() => {
    listen(false);
    window.scrollTo(0, 0);
  }, [phase]);
  function setRows(next) {
    request.current = crypto.randomUUID();
    change(next);
    report("");
    if (!next.length) reset();
  }
  function next(p) {
    edit(false);
    type(false);
    report("");
    setPhase(p);
  }
  function reset() {
    change([]);
    remember("");
    tell("");
    night(false);
    next(timer ? "focus" : "start");
  }
  function review(a) {
    setRows(a);
    next("review");
  }
  function focus(minutes = 25, title = target?.title || "One small step") {
    tick(Date.now());
    setTimer({ day: today, end: Date.now() + minutes * 60000, title, minutes });
    next("focus");
  }
  function pause() {
    if (!workingTime) return;
    tick(Date.now());
    setTimer(
      timer.end
        ? { ...timer, end: null, remaining: workingTime }
        : { ...timer, end: Date.now() + workingTime * 1000 },
    );
  }
  function end() {
    setTimer(null);
    remember("");
    next("start");
  }
  function finish() {
    const match =
      scheduled.find((e) => e.title === timer?.title) ||
      tasks.find((t) => t.title === timer?.title);
    end();
    if (match) review([logAction(match)]);
  }
  async function apply() {
    if (saving.current || !rows.length) return;
    if (rows.some((r) => !itemTitle(r).trim())) {
      report("Give each item a title first.");
      return;
    }
    saving.current = true;
    wait(true);
    try {
      if (rows.every((r) => r.op === "plan"))
        await api("plan", {
          requestId: request.current,
          confirmed: true,
          tz: zone(),
          blocks: rows.map(({ id, version, event }) => ({
            id,
            version,
            start: event.start,
          })),
        });
      else
        await api("voice/apply", {
          requestId: request.current,
          confirmed: true,
          actions: rows,
          tz: zone(),
        });
      next("saved");
      remember("");
      await refresh();
    } catch (e) {
      report(
        e.clashes
          ? "Overlaps " +
              e.clashes.join(", ") +
              ". Nothing was saved. Say a different time or edit the plan."
          : e.message,
      );
    } finally {
      wait(false);
      saving.current = false;
    }
  }
  async function respond(raw) {
    if (busy || !raw.trim()) return;
    const s = clean(raw);
    type(false);
    report("");
    remember(raw);
    if (no.test(s)) {
      if (phase === "focus") end();
      else reset();
      return;
    }
    if (phase === "review" && yes.test(s)) {
      await apply();
      return;
    }
    if (/^(skip|next question|छोड़ो)$/i.test(s)) {
      skip();
      return;
    }
    if (phase === "focus") {
      if (/^(pause|stop timer|रुको)$/i.test(s)) {
        if (timer.end) pause();
        return;
      }
      if (/^(resume|continue|start)$/i.test(s)) {
        if (!timer.end) pause();
        return;
      }
      if (
        /^(finish|end session|done|finished|complete|ho gaya|हो गया)$/i.test(s)
      ) {
        finish();
        return;
      }
      if (/^(end|cancel timer)$/i.test(s)) {
        end();
        return;
      }
      report("Say “pause”, “resume”, “finish” or “end”.");
      return;
    }
    if (phase === "priority") {
      const index = rows.findIndex((r) => same(itemTitle(r), s));
      const choice =
        index >= 0
          ? index
          : ["first", "second", "third", "fourth", "fifth"].indexOf(
              s.toLowerCase().replace(/^the | one$/g, ""),
            );
      if (choice < 0 || choice >= rows.length) {
        report("Say one of the names below or select it.");
        return;
      }
      prioritize(choice);
      return;
    }
    if (phase === "budget") {
      const minutes = duration(normal(s)) || (/^\d+$/.test(s) ? +s : 0);
      if (!minutes) {
        report("Try “one hour” or “45 minutes”.");
        return;
      }
      let left = minutes;
      const plan = rows.map((r) => {
        const n = (new Date(r.event.end) - new Date(r.event.start)) / 60000;
        if (left < n)
          return {
            op: "create",
            item: blank("task", { title: r.event.title, minutes: n }),
          };
        left -= n;
        return r;
      });
      review(plan);
      return;
    }
    wait(true);
    try {
      if (phase === "review") {
        if (/^add |^also |^plus /i.test(s)) {
          if (rows.some((r) => r.op === "plan"))
            throw Error("Confirm your inbox schedule before adding new tasks.");
          const extra = await interpret(
            s.replace(/^(also |plus )/i, ""),
            {
              ...data,
              events: [
                ...data.events,
                ...rows
                  .filter((r) => r.event)
                  .map(({ event: e }) => ({
                    ...e,
                    epoch: +new Date(e.start) / 1000,
                    endEpoch: +new Date(e.end) / 1000,
                  })),
              ],
            },
            hours,
          );
          if (extra.actions.length) review([...rows, ...extra.actions]);
          else report("What should I add?");
        } else setRows(await correct(s, rows));
        return;
      }
      if (
        /^(start|begin|resume|focus|timer|yes|haan|हाँ)/i.test(s) &&
        (/focus|timer|minutes?|session/i.test(s) ||
          (phase === "coach" && yes.test(s)) ||
          (phase === "saved" && yes.test(s)))
      ) {
        focus(
          duration(s) || (phase === "coach" ? 5 : 25),
          phase === "saved"
            ? rows.find((r) => r.event)?.event.title
            : undefined,
        );
        return;
      }
      if (
        /procrastinat|too lazy|no motivation|mann? nahi|मन नहीं|don.t (want|feel like)|can.t start/i.test(
          s,
        )
      ) {
        next("coach");
        return;
      }
      if (/overwhelmed|stress(ed)?|anxious|exhausted|tension|परेशान/i.test(s)) {
        tell(
          "Take a moment. You don’t need to solve everything now. What’s the one thing weighing on you most?",
        );
        next("reply");
        return;
      }
      if (/^(find|search|show).*(jobs|openings|roles)/i.test(s)) {
        go("Career");
        return;
      }
      if (
        /^(?:please )?(?:plan|organize|schedule) (?:my )?(?:day|today|tomorrow|tasks)(?: for tomorrow)?$/i.test(
          normal(s),
        )
      ) {
        const day = /tomorrow/i.test(normal(s))
          ? key(add(new Date(), 1))
          : today;
        const { blocks } = propose(tasks.slice(0, 40), data.events, day, hours);
        if (!blocks.length) {
          tell(
            tasks.length
              ? "There’s no room left in those planning hours. Try “Plan tomorrow”."
              : "Your inbox is clear. What would you like to get done?",
          );
          next("reply");
        } else
          review(
            blocks.map(({ title, id, version, start, end }) => ({
              op: "plan",
              id,
              version,
              event: { title, start, end, kind: "Task", reminders: [10] },
            })),
          );
        return;
      }
      if (/^(open |go to |show me )/i.test(s)) {
        const dest = /progress$/i.test(s)
          ? "Reports"
          : /memory$/i.test(s)
            ? "Notes"
            : /today$/i.test(s)
              ? "Dashboard"
              : areas.find((a) => s.toLowerCase().endsWith(a.toLowerCase()));
        if (dest) {
          go(dest);
          return;
        }
      }
      if (/^(evening check.in|review my day|day review)$/i.test(s)) {
        night(true);
        next("start");
        return;
      }
      if (
        /^(what|show|which).*(today|schedule|appointments|week|priority|goals|preferences|habits|progress)/i.test(
          s,
        )
      ) {
        const { answer } = await import("./model");
        tell(await answer(s, data.items, data.events, today, false));
        next("reply");
        return;
      }
      if (/^(yes|okay|ok|done|haan|हाँ)$/i.test(s)) {
        report("What would you like to do?");
        return;
      }
      const response = await interpret(raw, data, hours);
      if (response.actions.length) {
        const a = response.actions;
        setRows(a);
        if (
          a.length > 1 &&
          a.every(
            (r) =>
              r.op === "schedule" && r.event.kind === "Task" && !r.event.repeat,
          ) &&
          !/\d{1,2}(:\d\d| ?[ap]m| baje)|बजे/i.test(raw)
        )
          next("priority");
        else next("review");
      } else {
        tell(response.answer || "Could you say that another way?");
        next("reply");
      }
    } catch (e) {
      report(e.message || "Try again or type your answer.");
    } finally {
      wait(false);
    }
  }
  function prioritize(i) {
    setRows(priorityFirst(rows, i));
    next("budget");
  }
  function skip() {
    if (phase === "priority") next("budget");
    else if (phase === "budget") next("review");
    else if (phase === "start") go("Dashboard");
    else reset();
  }
  const questions = {
    start: evening ? (
      <>
        What did you <em>finish</em> today?
      </>
    ) : (
      <>
        What’s the <em>one thing</em>
        <br className="vBreak" /> you want to finish today?
      </>
    ),
    priority: (
      <>
        What comes <em>first?</em>
      </>
    ),
    budget: (
      <>
        How much <em>time</em> do you have?
      </>
    ),
    review: (
      <>
        Does this plan
        <br /> <em>feel right?</em>
      </>
    ),
    saved: (
      <>
        You’re <em>all set.</em>
      </>
    ),
    coach: (
      <>
        Let’s start with <em>five minutes.</em>
      </>
    ),
    focus:
      workingTime === 0 ? (
        <>
          Time for a <em>break.</em>
        </>
      ) : (
        <>{timer?.title}</>
      ),
    reply: (
      <>
        Here’s my <em>take.</em>
      </>
    ),
  };
  const hint = {
    start: evening
      ? "Tell me what you finished and what you missed."
      : localStorage.lifeLanguage === "hi-IN"
        ? "Speak in Hindi. Change language in Settings."
        : localStorage.lifeLanguage === "auto"
          ? "Say it in English, Hindi or Hinglish."
          : "Speak in English. Change language in Settings.",
    priority: "Say the name or choose an activity.",
    budget: "Say a duration. Any extras will stay in your task inbox.",
    review: "Say “yes” to save or tell me what to change.",
    coach: target?.title
      ? "Ready to work on " + target.title + "?"
      : "Pick one small step. Ready to begin?",
    focus: "Say “pause”, “resume” or “finish”.",
    saved: "Your changes are saved. What’s next?",
  };
  const reviewMode = phase === "review";
  const canFocus = rows.some((r) => ["plan", "schedule"].includes(r.op));
  return (
    <Landscape open={() => open(true)}>
      <div className="vBar">
        <div className="eyebrow">
          <Sunrise />
          {mode}
        </div>
        <MenuButton open={() => open(true)} />
      </div>
      <div className={"vMain " + (phase !== "start" ? "vCompact" : "")}>
        {!["saved", "focus", "reply", "review", "coach"].includes(phase) && (
          <div className="steps" aria-hidden>
            {[0, 1, 2].map((n) => (
              <i
                key={n}
                className={
                  ["start", "priority", "budget"].indexOf(phase) >= n
                    ? "filled"
                    : ""
                }
              />
            ))}
          </div>
        )}
        <h1>{questions[phase]}</h1>
        {phase === "reply" && <p className="vResult">{result}</p>}
        {phase === "focus" && (
          <>
            <div className="vTimer">{elapsed(workingTime)}</div>
            <div className="vActions">
              {!!workingTime && (
                <button onClick={pause}>
                  {timer?.end ? "Pause" : "Resume"}
                </button>
              )}
              <button onClick={finish}>Finish</button>
              <button onClick={end}>End session</button>
            </div>
          </>
        )}
        {phase === "priority" && (
          <div className="vActions">
            {rows.map((r, i) => (
              <button key={i} onClick={() => prioritize(i)}>
                {itemTitle(r)}
              </button>
            ))}
          </div>
        )}
        {reviewMode && (
          <Review rows={rows} editing={editing} setRows={setRows} />
        )}
        {hint[phase] && <p className="vHint">{hint[phase]}</p>}
        {reviewMode &&
          data.google.calendar &&
          rows.some((r) => r.event || r.op === "complete") && (
            <p>Calendar changes also sync to Google.</p>
          )}
        {phase === "saved" && canFocus && (
          <div className="vActions">
            <button
              onClick={() =>
                focus(
                  25,
                  rows.find((r) => ["plan", "schedule"].includes(r.op)).event
                    .title,
                )
              }
            >
              Start focus · 25 min
            </button>
          </div>
        )}
        {phase === "coach" && (
          <div className="vActions">
            <button onClick={() => focus(5)}>Start 5 minutes</button>
          </div>
        )}
        {last &&
          (!reviewMode || editing) &&
          phase !== "focus" &&
          !busy &&
          !listening && <p className="vTranscript">“{last}”</p>}
        {(error || message) && <p role="alert">{message || error}</p>}
        <Recorder
          key={phase}
          data={data}
          onAnswer={respond}
          busy={busy}
          typing={typing}
          onType={() => type(true)}
          active={listen}
          onError={report}
          disabled={menu || blocked}
        />
        {reviewMode && !listening && !typing && (
          <div className="vActions">
            <button disabled={busy} onClick={apply}>
              Save plan
            </button>
            <button disabled={busy} onClick={reset}>
              Discard
            </button>
          </div>
        )}
      </div>
      <div className="vBottom">
        <button onClick={() => type(!typing)} disabled={busy}>
          <svg
            width="25"
            height="20"
            viewBox="0 0 26 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <rect x="1" y="2" width="24" height="16" rx="2" />
            <path d="M4 6h2m2 0h2m2 0h2m2 0h2m2 0h2M4 10h2m2 0h2m2 0h2m2 0h2m2 0h2M8 14h10" />
          </svg>
          {typing ? "Use voice" : "Type instead"}
        </button>
        {reviewMode ? (
          <button onClick={() => edit(!editing)}>
            {editing ? "Done editing" : "Edit plan"}
          </button>
        ) : phase === "focus" ? (
          <button onClick={() => go("Dashboard")}>Today →</button>
        ) : (
          <button onClick={skip}>
            {["start", "budget", "priority"].includes(phase)
              ? "Skip"
              : "New check-in"}{" "}
            →
          </button>
        )}
      </div>
      {menu && (
        <Modal title="Menu" close={() => open(false)}>
          <div className="vMenuGrid">
            {[
              "Dashboard",
              "Notes",
              "Reports",
              ...areas.filter(
                (n) => !["Home", "Notes", "Reports", "Dashboard"].includes(n),
              ),
            ].map((n) => (
              <button
                key={n}
                onClick={() => {
                  open(false);
                  go(n);
                }}
              >
                {{ Dashboard: "Today", Notes: "Memory", Reports: "Progress" }[
                  n
                ] || n}
              </button>
            ))}
            <button
              onClick={() => {
                open(false);
                night(!evening);
                next("start");
                remember("");
              }}
            >
              {evening ? "Daily" : "Evening"} check-in
            </button>
            <button
              onClick={() => {
                open(false);
                focus();
              }}
            >
              Start focus
            </button>
            <button
              onClick={() => {
                theme();
                open(false);
              }}
            >
              Change theme
            </button>
            <button
              onClick={() => {
                open(false);
                settings();
              }}
            >
              Settings
            </button>
          </div>
        </Modal>
      )}
    </Landscape>
  );
}
