import { useState, useMemo } from "react";
import { Modal } from "./editor";
import { blank, update, order, streak } from "./model";
import { date, fmt, zone, fresh, active } from "./tools";
import { Glyph } from "./hub";
import { calculate, weekOf, shift, firstDay, percent } from "./consistency.mjs";
import "./simple.css";

export const pages = {
  Home: "Today",
  Plan: "Planner",
  Track: "Habits",
  Progress: "Progress",
};
const icons = {
  Home: "Home",
  Plan: "Planner",
  Track: "Habits",
  Progress: "Reports",
};
const pretty = (
  day,
  options = { weekday: "long", month: "long", day: "numeric" },
) => fmt(date(day), options);
const rangeOf = (day, n) => Array.from({ length: n }, (_, i) => shift(day, i));
const pct = (n) => (n === null ? "—" : n + "%");
const count = (done, total) =>
  total ? done + " of " + total + " done" : "Nothing planned yet";
function Check({ done, title, click, disabled }) {
  return (
    <button
      className="slCheck"
      role="checkbox"
      aria-label={title}
      aria-checked={done}
      disabled={disabled}
      onClick={click}
    >
      <span>{done ? "✓" : ""}</span>
    </button>
  );
}
function Meter({ done, total }) {
  return (
    <div className="slMeter">
      <div>
        <span>{count(done, total)}</span>
        <strong>{pct(percent(done, total))}</strong>
      </div>
      <div className="slBar">
        <i style={{ width: (percent(done, total) || 0) + "%" }} />
      </div>
    </div>
  );
}
function Heat({ stats, today }) {
  const [chosen, choose] = useState(null);
  const start = weekOf(stats.from),
    end = shift(weekOf(today), 6);
  const cells = [];
  for (let day = start; day <= end; day = shift(day, 1)) cells.push(day);
  const explain = (d) => {
    const v = stats.days.get(d);
    return (
      pretty(d, { month: "short", day: "numeric", year: "numeric" }) +
      " · " +
      (v?.total ? count(v.done, v.total) : "No activity")
    );
  };
  return (
    <div className="slBox">
      <div className="slHead">
        <h2>Activity</h2>
        <small>
          Less <i /> <i /> <i /> <i /> More
        </small>
      </div>
      <div
        className="slScroll"
        ref={(el) => {
          if (el && !el.dataset.ready) {
            el.scrollLeft = el.scrollWidth;
            el.dataset.ready = "1";
          }
        }}
      >
        <div
          className={cells.length <= 42 ? "slHeat slCompact" : "slHeat"}
          style={{ "--size": cells.length <= 42 ? "29px" : "14px" }}
        >
          {cells.map((d, i) => {
            const v = stats.days.get(d),
              off = d < stats.from || d > today;
            const tone = v?.total ? Math.ceil((v.done / v.total) * 4) : 0;
            return (
              <div key={d}>
                {(cells.length <= 42 ? i < 7 : i % 7 === 0) && (
                  <span>
                    {cells.length <= 42
                      ? pretty(d, { weekday: "short" })
                      : d.slice(8) <= "07"
                        ? pretty(d, { month: "short" })
                        : ""}
                  </span>
                )}
                <button
                  disabled={off}
                  aria-label={explain(d)}
                  title={explain(d)}
                  data-tone={tone}
                  onClick={() => choose(d)}
                  onFocus={() => choose(d)}
                >
                  {cells.length <= 42 && d >= stats.from
                    ? Number(d.slice(-2))
                    : null}
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <small>{explain(chosen || today)}</small>
    </div>
  );
}
function Progress({ stats, range, setRange, today }) {
  const { delta, scores } = stats;
  return (
    <>
      <div className="slFilters">
        {["Weekly", "Monthly", "Yearly", "All time"].map((r) => (
          <button
            key={r}
            aria-pressed={range === r}
            onClick={() => setRange(r)}
          >
            {r}
          </button>
        ))}
      </div>
      <div className="slStats">
        {[
          ["Consistency", pct(stats.rate)],
          ["Current streak", stats.run + "d"],
          ["Best streak", stats.best + "d"],
          ["Tasks done", stats.completed + " / " + stats.total],
        ].map(([label, value]) => (
          <div key={label} className="slBox">
            {label}
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <Heat key={range} {...{ stats, today }} />
      <div className="slBox">
        <h2>Habit consistency</h2>
        {scores.length ? (
          scores.map((h, i) => (
            <div className="slLine" key={i}>
              <div className="slGrow">
                {h.title}
                <small>
                  {scores.length > 1 && scores[0].rate !== scores.at(-1).rate
                    ? h.rate === scores[0].rate
                      ? "Most consistent"
                      : h.rate === scores.at(-1).rate
                        ? "Needs attention"
                        : ""
                    : ""}
                </small>
              </div>
              <strong>{h.rate}%</strong>
            </div>
          ))
        ) : (
          <p>Check off a habit to see your first result.</p>
        )}
        <p>
          {delta === null
            ? "Weekly change appears once both weeks have activity."
            : (delta > 0 ? "+" : "") +
              delta +
              " percentage points compared with the same days last week."}
        </p>
        <details>
          <summary>How it’s counted</summary>
          <p>
            Consistency counts completed tasks and habit check-ins out of those
            due in this period. Tasks count on their planned day. Future days
            are excluded. Weekly habit goals are assessed at the end of the
            week. Recurring calendar events are separate.
          </p>
          <p>
            A streak counts consecutive days with at least one completion in
            this period. You have until midnight to keep it going.
          </p>
        </details>
      </div>
    </>
  );
}
export default function SimpleLife({
  area,
  go,
  data,
  refresh,
  day,
  today,
  pick,
  open,
  error,
  handlers,
}) {
  const [draft, edit] = useState(null),
    [busy, wait] = useState(false),
    [problem, warn] = useState(""),
    [range, setRange] = useState("Weekly");
  const home = area === "Home",
    plan = area === "Plan",
    track = area === "Track";
  const selected = home ? today : day,
    week = weekOf(selected),
    days = rangeOf(week, 7);
  const habits = data.items
    .filter((i) => i.kind === "habit")
    .sort((a, b) => a.created.localeCompare(b.created));
  const tasks = data.items
    .filter(
      (i) =>
        i.kind === "task" &&
        (i.due === selected ||
          (!i.due &&
            (i.done === selected || (!i.done && selected === today))) ||
          (home && !i.done && i.due < today)),
    )
    .sort(
      (a, b) =>
        Number(!!a.done) - Number(!!b.done) ||
        order(a, b) ||
        a.created.localeCompare(b.created),
    );
  const scheduled = data.events.filter(
    (e) => active(e, selected) && e.status !== "Cancelled",
  );
  const stats = useMemo(
    () => calculate(data.items, data.taskHistory, today, range),
    [data, today, range],
  );
  const done =
    tasks.filter((t) => t.done).length +
    habits.filter((h) => h.days.includes(today)).length;
  const move = (n) => pick(date(shift(selected, n)));
  function start(value) {
    warn("");
    edit(
      value.kind === "task" && !value.due ? { ...value, due: selected } : value,
    );
  }
  async function save(value, remove = false) {
    if (busy) return;
    if (remove && !confirm("Delete “" + value.title + "” and its history?"))
      return;
    wait(true);
    warn("");
    try {
      await update(value, remove ? { value: null } : {});
      edit(null);
      await refresh();
    } catch (e) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  function toggle(h, d) {
    save({
      ...h,
      days: h.days.includes(d) ? h.days.filter((s) => s !== d) : [...h.days, d],
    });
  }
  const plus = (kind) => (
    <button
      className="slAdd"
      onClick={() =>
        start(blank(kind, kind === "task" ? { due: selected } : {}))
      }
    >
      + Add {kind}
    </button>
  );
  const list = (
    <div className="slBox">
      <div className="slHead">
        <h2>
          {home
            ? "My tasks"
            : pretty(selected, {
                weekday: "short",
                day: "numeric",
                month: "short",
              })}
        </h2>
        {plus("task")}
      </div>
      {!tasks.length && (
        <p>
          {home
            ? "What would you like to finish today?"
            : "No tasks planned for this day."}
        </p>
      )}
      {tasks.map((t) => (
        <div className="slLine" key={t.id}>
          <Check
            title={t.title}
            done={!!t.done}
            disabled={busy}
            click={() => save({ ...t, done: t.done ? null : today })}
          />
          <button className="slName" onClick={() => start(t)}>
            <span className={t.done ? "slDone" : ""}>{t.title}</span>
            {(t.reminder || (!t.done && t.due && t.due < today)) && (
              <small>
                {[
                  !t.done && t.due && t.due < today
                    ? "Overdue · " +
                      pretty(t.due, { month: "short", day: "numeric" })
                    : "",
                  t.reminder,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            )}
          </button>
          {t.priority !== "Normal" && (
            <small className="slTag">{t.priority}</small>
          )}
        </div>
      ))}
    </div>
  );
  const calendar = (
    <div className="slBox">
      <div className="slHead">
        <h2>Schedule</h2>
        <button className="slAdd" onClick={() => open(fresh(selected))}>
          + Add event
        </button>
      </div>
      {scheduled.map((e) => (
        <button
          className="slEvent"
          key={e.id + e.display}
          onClick={() => open(e)}
        >
          <small>{e.allDay ? "All day" : e.display.slice(11, 16)}</small>
          <span className={e.status === "Completed" ? "slDone" : ""}>
            {e.title}
          </span>
        </button>
      ))}
      {!scheduled.length && <p>No events scheduled.</p>}
      {home && (
        <button className="slLink" onClick={() => go("Calendar")}>
          Open calendar →
        </button>
      )}
    </div>
  );
  return (
    <div className="slApp">
      <div className="slTop">
        <div className="slWrap">
          <button className="slLogo" onClick={() => go("Home")}>
            <img width="34" src="/mark.svg" alt="" />
            LIFE OS
          </button>
          <div className="slNav" role="navigation">
            {Object.entries(pages).map(([id, label]) => (
              <button
                key={id}
                aria-current={id === area ? "page" : undefined}
                onClick={() => go(id)}
              >
                <Glyph name={icons[id]} />
                {label}
              </button>
            ))}
          </div>
          <div className="slActions">
            <button aria-label="Theme" onClick={handlers.Theme}>
              ◐
            </button>
            <button aria-label="Settings" onClick={handlers.Settings}>
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
              >
                <path d="M3 6h4m4 0h10M3 12h11m4 0h3M3 18h5m4 0h9" />
                <circle cx="9" cy="6" r="2" />
                <circle cx="16" cy="12" r="2" />
                <circle cx="10" cy="18" r="2" />
              </svg>
            </button>
          </div>
        </div>
      </div>
      <div className="slWrap slBody">
        {home ? (
          <div className="slHero">
            <div className="slKicker">{pretty(today)}</div>
            <h1>Today</h1>
            <Meter done={done} total={tasks.length + habits.length} />
          </div>
        ) : (
          <div className="slHead">
            <h1>{pages[area]}</h1>
            {track ? (
              plus("habit")
            ) : plan ? (
              <button className="slAdd" onClick={() => go("Calendar")}>
                Calendar ↗
              </button>
            ) : null}
          </div>
        )}
        {(error || problem) && !draft && (
          <div role="alert">{problem || error}</div>
        )}
        {(plan || track) && (
          <div className="slBox">
            <div className="slHead">
              <button aria-label="Previous week" onClick={() => move(-7)}>
                ‹
              </button>
              {plan ? (
                <input
                  aria-label="Plan date"
                  type="date"
                  value={selected}
                  onChange={(e) => {
                    if (e.target.value) pick(date(e.target.value));
                  }}
                />
              ) : (
                <strong>
                  {pretty(week, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </strong>
              )}
              <button aria-label="Next week" onClick={() => move(7)}>
                ›
              </button>
            </div>
            {plan && (
              <div className="slWeek">
                {days.map((d) => (
                  <button
                    key={d}
                    aria-pressed={d === selected}
                    onClick={() => pick(date(d))}
                  >
                    {pretty(d, { weekday: "short" })}
                    <b>{Number(d.slice(-2))}</b>
                    {(data.items.some(
                      (i) => i.kind === "task" && i.due === d,
                    ) ||
                      data.events.some(
                        (e) => active(e, d) && e.status !== "Cancelled",
                      )) && <i />}
                  </button>
                ))}
              </div>
            )}
            {selected !== today && (
              <button className="slLink" onClick={() => pick(new Date())}>
                Back to today
              </button>
            )}
          </div>
        )}
        {(home || plan) && (
          <div className="slSplit">
            <div className="slStack">
              {list}
              {home && scheduled.length > 0 && calendar}
            </div>
            <div className="slStack">
              {plan ? (
                calendar
              ) : (
                <>
                  <div className="slBox">
                    <div className="slHead">
                      <h2>Daily habits</h2>
                      {plus("habit")}
                    </div>
                    {!habits.length && (
                      <p>Start small. Add one habit you want to repeat.</p>
                    )}
                    {habits.map((h) => (
                      <div className="slLine" key={h.id}>
                        <Check
                          title={h.title}
                          done={h.days.includes(today)}
                          disabled={busy}
                          click={() => toggle(h, today)}
                        />
                        <button className="slName" onClick={() => start(h)}>
                          {h.title}
                        </button>
                        <small>{streak(h, today)}d streak</small>
                      </div>
                    ))}
                  </div>
                  <button
                    className="slBox slSummary"
                    onClick={() => go("Progress")}
                  >
                    <Glyph name="Reports" />
                    <div className="slGrow">
                      Weekly consistency<small>{stats.run} day streak</small>
                    </div>
                    <strong>{pct(stats.rate)}</strong> →
                  </button>
                </>
              )}
            </div>
          </div>
        )}
        {track && (
          <div className="slBox">
            <h2>Weekly check-ins</h2>
            {!habits.length ? (
              <p>Add a habit to start tracking your week.</p>
            ) : (
              <>
                <div className="slMatrix">
                  <span />
                  {days.map((d) => (
                    <small key={d}>
                      {pretty(d, { weekday: "narrow" })}
                      <br />
                      {Number(d.slice(-2))}
                    </small>
                  ))}
                </div>
                {habits.map((h) => (
                  <div className="slMatrix" key={h.id}>
                    <button className="slName" onClick={() => start(h)}>
                      {h.title}
                      <small>
                        {streak(h, today)}d streak
                        {h.target < 7 ? " · " + h.target + "/week" : ""}
                      </small>
                    </button>
                    {days.map((d) => {
                      const yes = h.days.includes(d),
                        future = d > today,
                        off = d < firstDay(h),
                        missed = !yes && !off && d < today && h.target === 7;
                      const state = off
                        ? "Before start"
                        : future
                          ? "Upcoming"
                          : yes
                            ? "Completed"
                            : missed
                              ? "Missed"
                              : "Open";
                      return (
                        <button
                          key={d}
                          title={pretty(d) + " · " + state}
                          aria-label={h.title + " " + d + " " + state}
                          aria-pressed={yes}
                          disabled={busy || future || off}
                          data-state={state}
                          onClick={() => toggle(h, d)}
                        >
                          {yes ? "✓" : missed ? "×" : off ? "" : "·"}
                        </button>
                      );
                    })}
                  </div>
                ))}
                <small>✓ Done　 × Missed　 · Open or upcoming</small>
              </>
            )}
          </div>
        )}
        {area === "Progress" && (
          <Progress {...{ stats, range, setRange, today }} />
        )}
      </div>
      {draft && (
        <Modal
          title={(draft.id ? "Edit " : "Add ") + draft.kind}
          close={() => !busy && edit(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save({ ...draft, title: draft.title.trim(), tz: zone() });
            }}
          >
            <label>
              Name
              <input
                required
                autoFocus
                maxLength={500}
                placeholder={
                  draft.kind === "task"
                    ? "What needs doing?"
                    : "e.g. Read 10 pages"
                }
                value={draft.title}
                onChange={(e) => edit({ ...draft, title: e.target.value })}
              />
            </label>
            {draft.kind === "task" && (
              <>
                <label>
                  Date
                  <input
                    type="date"
                    required
                    value={draft.due || ""}
                    onChange={(e) => edit({ ...draft, due: e.target.value })}
                  />
                </label>
                <label>
                  Priority
                  <select
                    value={draft.priority}
                    onChange={(e) =>
                      edit({ ...draft, priority: e.target.value })
                    }
                  >
                    {["High", "Normal", "Low"].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <label>
              Reminder (optional)
              <input
                type="time"
                value={draft.reminder || ""}
                onChange={(e) => edit({ ...draft, reminder: e.target.value })}
              />
            </label>
            {problem && <div role="alert">{problem}</div>}
            <div className="row">
              {draft.id && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => save(draft, true)}
                >
                  Delete
                </button>
              )}
              <div className="space" />
              <button
                className="primary"
                disabled={busy || !draft.title.trim()}
              >
                {busy ? "Saving…" : "Save " + draft.kind}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
