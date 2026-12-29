import { cloudOn } from "./intent";
import { attachment } from "./tools";
import { useState } from "react";
import { api, zone, key, fmt, date, add, active, fresh, stamp } from "./tools";
import {
  areas,
  labels,
  blank,
  update,
  careTypes,
  order,
  monday,
  streak,
  propose,
  inbox,
  stages,
  subjects,
} from "./model";
import { Modal } from "./editor";
import {
  EntryEditor,
  Card,
  Empty,
  Link,
  Discover,
  Resume,
  Lesson,
  Weekly,
  Chat,
} from "./widgets";
import "./life.css";

const paths = [
  "M3 10L12 3l9 7v11h-7v-7h-4v7H3z",
  "M12 2Q12 12 22 12Q12 12 12 22Q12 12 2 12Q12 12 12 2ZM20 2v5m-2.5-2.5h5",
  "M5 4h14v17H5zM9 2v4m6-4v4M8 13l3 3 5-6",
  "M3 7h18v13H3zM8 7V3h8v4M3 12q9 4 18 0m-9 0v4",
  "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  "M12 21v-8Q0 12 3 4Q12 5 12 13Q12 4 21 3Q23 12 12 13M5 21h14",
  "M12 21L4 13C-3 5 8 0 12 7C16 0 27 5 20 13Z",
  "M5 3h14v18H5zM3 7h4m-4 5h4m-4 5h4m3-10h6m-6 5h6",
  "M4 17q2-3 2-8a6 6 0 0 1 12 0q0 5 2 8zM10 20q2 3 4 0",
  "M3 20h18M6 16v-5m6 5V4m6 12V8",
  "M3 5h18v16H3zM3 10h18M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2",
  "M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v6H3zM14 15h7v6h-7z",
];
export function Glyph({ name }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[areas.indexOf(name)]} />
    </svg>
  );
}
export function Menu({ area, go }) {
  const [open, toggle] = useState(false);
  function link(name) {
    return (
      <button
        key={name}
        aria-current={area === name ? "page" : undefined}
        onClick={() => {
          toggle(false);
          go(name);
        }}
      >
        <Glyph name={name} />
        {{ Notes: "Memory", Reports: "Progress" }[name] || name}
      </button>
    );
  }
  return (
    <>
      <div className="rail">{areas.map(link)}</div>
      <div className="dock">
        {["Home", "Dashboard", "Notes", "Reports"].map(link)}
        <button onClick={() => toggle(true)}>
          <b aria-hidden="true">•••</b>More
        </button>
      </div>
      {open && (
        <Modal title="Your LIFE OS" close={() => toggle(false)}>
          <div className="menuGrid">{areas.map(link)}</div>
        </Modal>
      )}
    </>
  );
}
export function Hub({
  area,
  go,
  data,
  refresh,
  hours,
  edit,
  pick,
  d,
  request,
  settings,
}) {
  const [item, set] = useState(null),
    [q, filter] = useState(""),
    [stage, select] = useState(""),
    [error, say] = useState(""),
    [busy, wait] = useState(false),
    [plan, preview] = useState(null);
  const { items, events } = data,
    today = key(new Date()),
    day = key(d),
    week = monday(d);
  const by = (k) => items.filter((i) => i.kind === k),
    habits = by("habit"),
    goals = by("goal"),
    jobs = by("job"),
    notes = by("note"),
    studies = by("study"),
    tasks = by("task").sort(order);
  const pending = tasks.filter((i) => !i.done),
    due = inbox(items, events, today);
  const agenda = events.filter(
    (e) => active(e, day) && e.status !== "Cancelled",
  );
  const care = events.filter(
    (e) =>
      careTypes.includes(e.kind) &&
      e.endEpoch * 1000 > Date.now() &&
      e.status === "Scheduled",
  );
  const interviews = events.filter((e) => e.kind === "Interview");
  function create(k, extra = {}) {
    set(
      blank(k, {
        ...(k === "study" ? { topic: subjects[0][0] } : {}),
        ...extra,
      }),
    );
  }
  async function save(entry, extra) {
    await update(entry, extra);
    await refresh();
  }
  async function act(fn) {
    if (busy) return;
    wait(true);
    say("");
    try {
      await fn();
    } catch (e) {
      say(
        e.clashes
          ? "Another event now overlaps this plan. Refresh and try again."
          : e.message,
      );
    } finally {
      wait(false);
    }
  }
  const complete = (i) =>
    act(() => save({ ...i, done: i.done ? null : today }));
  const check = (i, s = today) =>
    act(() =>
      save({
        ...i,
        days: i.days.includes(s)
          ? i.days.filter((t) => t !== s)
          : [...i.days, s],
      }),
    );
  function newEvent(kind, title = "", params = {}) {
    const start = new Date(Date.now() + 3600000);
    start.setMinutes(0, 0, 0);
    edit({
      ...fresh(day === today ? key(start) : day, stamp(start).slice(11)),
      kind,
      title,
      cat:
        kind === "Interview"
          ? "Work"
          : kind === "Learning"
            ? "Study"
            : "Personal",
      reminders: [10],
      ...params,
    });
  }
  function plus(k) {
    return (
      <button className="primary" onClick={() => create(k)}>
        ＋ Add {labels[k]}
      </button>
    );
  }
  const line = (i, desc, action) => (
    <div className="line" key={i.id}>
      <button className="lineText" onClick={() => set(i)}>
        <b className={i.done ? "done" : ""}>{i.title}</b>
        <small>{desc}</small>
      </button>
      {action}
    </div>
  );
  const mark = (i) => (
    <button disabled={busy} onClick={() => complete(i)}>
      {i.done ? "Reopen" : "Done"}
    </button>
  );
  const taskList = (rows) =>
    rows.map((t) =>
      line(
        t,
        t.priority +
          " · " +
          t.minutes +
          " min" +
          (t.due ? " · Due " + t.due : ""),
        mark(t),
      ),
    );
  const calendarList = (rows, dates = true) =>
    rows.map((e) => (
      <button
        key={e.id + e.display}
        onClick={() => edit(e)}
        className={"item " + e.cat}
      >
        <span className={e.status === "Completed" ? "done" : ""}>
          {e.title}
          <small>
            {dates && fmt(date(e.display)) + " · "}
            {e.allDay
              ? "All day"
              : e.display.slice(11) + " – " + e.finish.slice(11)}{" "}
            · {e.kind}
            {e.taskInfo &&
              " · " +
                e.taskInfo.priority +
                (e.taskInfo.due ? " · Due " + e.taskInfo.due : "")}
            {e.repeat ? " · ↻" : ""}
            {e.status !== "Scheduled" ? " · " + e.status : ""}
          </small>
        </span>
      </button>
    ));
  function habitList(rows) {
    return rows.map((i) =>
      line(
        i,
        streak(i, today) +
          " day streak · " +
          i.days.filter((s) => s >= key(monday(new Date())) && s <= today)
            .length +
          "/" +
          i.target +
          " this week",
        <button
          disabled={busy}
          className={i.days.includes(today) ? "primary" : ""}
          onClick={() => check(i)}
        >
          {i.days.includes(today) ? "✓ Logged" : "Check in"}
        </button>,
      ),
    );
  }
  const alerts = (rows) =>
    rows.map(({ x, id, desc, urgent }) => (
      <div key={id} className="line">
        <button
          className="lineText"
          onClick={() => (x.display ? edit(x) : set(x))}
        >
          <b>{x.title}</b>
          <small className={urgent ? "danger" : ""}>{desc}</small>
        </button>
        <button
          disabled={busy}
          title="Dismiss for today"
          onClick={() =>
            act(() => save(blank("dismiss", { title: id, due: today })))
          }
        >
          Dismiss
        </button>
      </div>
    ));
  const link = (name, label) => (
    <button className="jump" onClick={() => go(name)}>
      {label || name} →
    </button>
  );
  const navDay = (
    <div className="row">
      <button aria-label="Previous day" onClick={() => pick(add(d, -1))}>
        ‹
      </button>
      <button onClick={() => pick(new Date())}>
        {day === today ? "Today" : fmt(d)}
      </button>
      <button aria-label="Next day" onClick={() => pick(add(d, 1))}>
        ›
      </button>
    </div>
  );
  const match = (i) =>
    [i.title, i.text, i.topic, i.stage]
      .join(" ")
      .toLowerCase()
      .includes(q.toLowerCase());
  const search = (
    <input
      type="search"
      placeholder="Search"
      aria-label="Search entries"
      value={q}
      onChange={(e) => filter(e.target.value)}
    />
  );
  const home = area === "Dashboard";
  const heading =
    {
      Planner: "Daily planner",
      Assistant: "Personal assistant",
      Career: "Career manager",
      Learning: "Growth & learning",
      Habits: "Habits & goals",
      Notes: "Notes & memory",
      Reports: "Weekly reports",
      Notifications: "Notifications",
    }[area] || area;
  const hour = new Date().getHours();
  async function approve() {
    await act(async () => {
      await api("plan", {
        requestId: plan.requestId,
        confirmed: true,
        tz: zone(),
        blocks: plan.blocks.map(({ id, version, start }) => ({
          id,
          version,
          start,
        })),
      });
      preview(null);
      await refresh();
    });
  }
  return (
    <main className="hub">
      {home ? (
        <div className="hero">
          <div>
            <div className="label">
              {fmt(new Date(), {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </div>
            <h1>
              Good {hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}
              <span>.</span>
            </h1>
            <p>
              {agenda.length
                ? agenda.length + " on your calendar today"
                : "Your calendar is open today"}{" "}
              · {pending.length} tasks to plan
            </p>
            <div className="row">
              <button className="primary" onClick={() => create("task")}>
                ＋ Add task
              </button>
              <button onClick={() => go("Assistant")}>✧ Ask LIFE</button>
            </div>
          </div>
          <img alt="" src="/valley-wide.png" />
        </div>
      ) : (
        <div className="row pageTitle">
          <h1>{heading}</h1>
          <div className="space" />
          {area === "Planner" ? (
            navDay
          ) : area === "Notifications" ? (
            <button onClick={settings}>Delivery settings</button>
          ) : (
            <Glyph name={area} />
          )}
        </div>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      <div className="cards">
        {home && (
          <>
            <Card title="Today" action={link("Calendar")}>
              {agenda.length ? (
                calendarList(agenda, false)
              ) : (
                <Empty>Choose a time for something that matters to you.</Empty>
              )}
              <button onClick={() => newEvent("Event")}>＋ New event</button>
            </Card>
            <Card title="Priorities" action={link("Planner")}>
              {pending.length ? (
                taskList(pending.slice(0, 4))
              ) : (
                <Empty>
                  Add a task and LIFE will suggest a place for it in your day.
                </Empty>
              )}
            </Card>
            <Card title="Daily rituals" action={link("Habits")}>
              {habits.length ? (
                habitList(habits.slice(0, 4))
              ) : (
                <>
                  <Empty>Build a routine one check-in at a time.</Empty>
                  {plus("habit")}
                </>
              )}
            </Card>
            <Card
              title="Needs attention"
              action={link("Notifications", "All " + due.length)}
            >
              {due.length ? (
                alerts(due.slice(0, 3))
              ) : (
                <Empty>You’re all caught up.</Empty>
              )}
            </Card>
            <Card title="Continue learning" action={link("Learning")}>
              {studies.length ? (
                studies
                  .slice(0, 3)
                  .map((i) =>
                    line(i, i.topic + " · " + i.days.length + " sessions"),
                  )
              ) : (
                <button className="lineText" onClick={() => go("Learning")}>
                  Explore 11 subjects, from technology to literature →
                </button>
              )}
            </Card>
            <Card title="Quick note" action={link("Notes")}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const field = e.target.elements.note;
                  act(async () => {
                    await save(
                      blank("note", {
                        title: field.value.trim().split("\n")[0].slice(0, 70),
                        text: field.value,
                      }),
                    );
                    field.value = "";
                    go("Notes");
                  });
                }}
              >
                <textarea
                  rows="3"
                  name="note"
                  required
                  placeholder="A thought worth keeping…"
                />
                <button className="primary" disabled={busy}>
                  Save note
                </button>
              </form>
            </Card>
          </>
        )}
        {area === "Assistant" && (
          <>
            <Chat
              data={data}
              create={create}
              go={go}
              request={request}
              today={today}
              edit={save}
              complete={complete}
            />
            <Card title="Preferences" action={plus("memory")}>
              {by("memory").map((i) => line(i, i.text))}
              {!by("memory").length && (
                <Empty>
                  Save your preferences so LIFE can recall them later.
                </Empty>
              )}
            </Card>
            <Card title="My goals" action={plus("goal")}>
              {goals.map((i) => line(i, i.due, mark(i)))}
            </Card>
          </>
        )}
        {area === "Planner" && (
          <>
            <Card title="Task inbox" action={plus("task")}>
              {pending.length ? (
                <>
                  <div className="tip">
                    <p>
                      Fill openings between {hours[0]}:00 and {hours[1]}:00, in
                      priority and due-date order.
                    </p>
                    <button
                      disabled={day < today}
                      className="primary"
                      onClick={() => {
                        say("");
                        preview(propose(pending, events, day, hours));
                      }}
                    >
                      Auto-plan {day === today ? "today" : fmt(d)}
                    </button>
                  </div>
                  {taskList(pending)}
                </>
              ) : (
                <Empty>
                  Add a task with a duration and priority to build a plan.
                </Empty>
              )}
              {tasks.some((i) => i.done) && (
                <details>
                  <summary>Finished tasks</summary>
                  {taskList(tasks.filter((i) => i.done))}
                </details>
              )}
            </Card>
            <Card
              title={fmt(d, {
                weekday: "long",
                month: "short",
                day: "numeric",
              })}
              action={link("Calendar")}
            >
              {calendarList(agenda, false)}
              <div className="row wrap">
                <button onClick={() => newEvent("Task")}>＋ Time block</button>
                <button onClick={() => newEvent("Deadline")}>
                  ＋ Deadline
                </button>
              </div>
            </Card>
            <Card title="Open deadlines" wide>
              {calendarList(
                events.filter(
                  (e) => e.kind === "Deadline" && e.status === "Scheduled",
                ),
              )}
            </Card>
          </>
        )}
        {area === "Career" && (
          <>
            <Card wide title="Applications" action={plus("job")}>
              {search}
              <div className="row filters wrap">
                {["", ...stages].map((s) => (
                  <button
                    key={s}
                    className={s === stage ? "primary" : ""}
                    onClick={() => select(s)}
                  >
                    {s || "All"} ·{" "}
                    {jobs.filter((j) => !s || j.stage === s).length}
                  </button>
                ))}
              </div>
              {jobs
                .filter((j) => match(j) && (!stage || stage === j.stage))
                .map((i) => (
                  <div key={i.id}>
                    {line(
                      i,
                      i.topic +
                        " · " +
                        i.stage +
                        (i.due ? " · Follow up " + i.due : ""),
                      <button
                        onClick={() =>
                          newEvent("Interview", i.title + " · " + i.topic, {
                            reminders: [60, 1440],
                          })
                        }
                      >
                        Interview
                      </button>,
                    )}
                    {i.url && <Link href={i.url}>Listing</Link>}
                  </div>
                ))}
              {!jobs.length && (
                <Empty>
                  Track a role from discovery through interviews and offers.
                </Empty>
              )}
            </Card>
            <Discover create={create} />
            <Resume
              notes={notes}
              model={cloudOn(data) ? "cloud" : data.model || data.offline}
              create={create}
            />
            <Card
              wide
              title="Interviews"
              action={
                <button onClick={() => newEvent("Interview")}>
                  ＋ Interview
                </button>
              }
            >
              {calendarList(interviews)}
            </Card>
          </>
        )}
        {area === "Learning" && (
          <>
            <Card wide title="My learning" action={plus("study")}>
              {!studies.length && (
                <Empty>
                  Choose a starter lesson below or add your own learning plan.
                </Empty>
              )}
              {studies.map((i) => (
                <div key={i.id}>
                  {line(
                    i,
                    i.topic +
                      " · " +
                      i.days.reduce(
                        (n, s) => n + (i.lengths?.[s] ?? i.minutes),
                        0,
                      ) +
                      " min logged" +
                      (i.done ? " · Finished" : ""),
                    mark(i),
                  )}
                  <div className="row wrap">
                    {i.url && <Link href={i.url}>Resource</Link>}
                    <button disabled={busy} onClick={() => check(i)}>
                      {i.days.includes(today)
                        ? "Undo today"
                        : "Log " + i.minutes + " min"}
                    </button>
                    <button
                      onClick={() =>
                        newEvent("Learning", i.title, {
                          cat: "Study",
                          start: day + "T10:00",
                          end: stamp(
                            new Date(
                              +new Date(day + "T10:00") + i.minutes * 60000,
                            ),
                          ),
                        })
                      }
                    >
                      Schedule
                    </button>
                  </div>
                </div>
              ))}
            </Card>
            <Lesson create={create} />
          </>
        )}
        {area === "Habits" && (
          <>
            <Card title="Daily habits" action={plus("habit")}>
              {habitList(habits)}
              {!habits.length && (
                <Empty>
                  Start with a walk, a few pages of reading or a short practice.
                </Empty>
              )}
            </Card>
            <Card title="Personal goals" action={plus("goal")}>
              {goals.map((i) =>
                line(i, [i.topic, i.due].filter(Boolean).join(" · "), mark(i)),
              )}
              {!goals.length && (
                <Empty>Choose a goal and give it a target date.</Empty>
              )}
            </Card>
            <Card wide title="Last seven days">
              {habits.map((i) => (
                <div className="habitWeek" key={i.id}>
                  <b>{i.title}</b>
                  <div>
                    {Array.from({ length: 7 }, (_, n) => {
                      const at = add(new Date(), n - 6),
                        s = key(at);
                      return (
                        <button
                          key={s}
                          title={s}
                          aria-pressed={i.days.includes(s)}
                          disabled={busy}
                          className={i.days.includes(s) ? "primary" : ""}
                          onClick={() => check(i, s)}
                        >
                          {fmt(at, { weekday: "short" })}
                          <br />
                          {at.getDate()}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </Card>
          </>
        )}
        {area === "Family & pets" && (
          <>
            <Card wide title="Care calendar">
              <div className="row wrap filters">
                {careTypes.map((k) => (
                  <button
                    key={k}
                    onClick={() =>
                      newEvent(k, "", {
                        reminders: [k === "Important date" ? 1440 : 30],
                        repeat: k === "Important date" ? "YEARLY" : "",
                      })
                    }
                  >
                    ＋ {k}
                  </button>
                ))}
              </div>
              <small>
                Choose a repeat schedule and reminders when adding a
                responsibility. Care events share your calendar.
              </small>
            </Card>
            {careTypes.map((k) => (
              <Card key={k} title={k}>
                {care.some((e) => e.kind === k) ? (
                  calendarList(care.filter((e) => e.kind === k).slice(0, 10))
                ) : (
                  <Empty>No upcoming entries.</Empty>
                )}
              </Card>
            ))}
            <Card title="Recent care" wide>
              {calendarList(
                events
                  .filter(
                    (e) =>
                      careTypes.includes(e.kind) &&
                      (e.status === "Completed" ||
                        e.endEpoch * 1000 <= Date.now()),
                  )
                  .slice(-15)
                  .reverse(),
              )}
            </Card>
          </>
        )}
        {area === "Notes" && (
          <>
            <Card title="My notes" wide action={plus("note")}>
              {search}
              <div className="notes">
                {notes
                  .filter(match)
                  .sort((a, b) => Number(b.pinned) - Number(a.pinned))
                  .map((i) => (
                    <div key={i.id} className="tip">
                      <button className="lineText" onClick={() => set(i)}>
                        <small>
                          {i.pinned ? "Pinned · " : ""}
                          {i.topic || "Note"} · {fmt(new Date(i.updated))}
                        </small>
                        <h3>{i.title}</h3>
                        <p className="prose">{i.text.slice(0, 260)}</p>
                      </button>
                      {i.url && <Link href={i.url}>Open link</Link>}{" "}
                      {i.filename && (
                        <a
                          href={"/api/attachment/" + i.id}
                          download
                          onClick={(e) => attachment(e, i)}
                        >
                          {i.filename}
                        </a>
                      )}
                    </div>
                  ))}
              </div>
              {!notes.length && (
                <Empty>Save an idea, a link or a document here.</Empty>
              )}
            </Card>
            <Card title="Saved preferences" action={plus("memory")}>
              {by("memory")
                .filter(match)
                .map((i) => line(i, i.text))}
            </Card>
            <Card title="Goals" action={link("Habits")}>
              {goals.filter(match).map((i) => line(i, i.due))}
            </Card>
          </>
        )}
        {area === "Notifications" && (
          <>
            <Card title="Needs attention" wide>
              {alerts(due)}
              {!due.length && <Empty>No pending alerts today.</Empty>}
              <small>
                Dismiss hides an alert for today. It keeps the reminder and
                underlying item.
              </small>
            </Card>
            <Card wide title="Scheduled reminders">
              {[
                ...data.alerts,
                ...events.flatMap((e) =>
                  e.status === "Scheduled"
                    ? e.reminders.map((m) => ({
                        ...e,
                        epoch: e.epoch - 60 * m,
                      }))
                    : [],
                ),
              ]
                .filter((e) => e.epoch * 1000 > Date.now())
                .sort((a, b) => a.epoch - b.epoch)
                .slice(0, 25)
                .map((e) => (
                  <div key={e.id + e.epoch} className="line">
                    <b>{e.title}</b>
                    <small>{new Date(e.epoch * 1000).toLocaleString()}</small>
                  </div>
                ))}
            </Card>
          </>
        )}
        {area === "Reports" && (
          <Weekly
            items={items}
            events={events}
            week={week}
            shift={(n) => pick(add(d, n))}
            create={create}
          />
        )}
      </div>
      {item && <EntryEditor item={item} save={save} close={() => set(null)} />}
      {plan && (
        <Modal title={"Plan for " + fmt(d)} close={() => preview(null)}>
          {plan.blocks.map((b) => (
            <div className="line" key={b.id}>
              <b>{b.title}</b>
              <small>
                {b.start.slice(11)} – {b.end.slice(11)}
              </small>
            </div>
          ))}
          {plan.rest.length > 0 && (
            <p>
              Still in your inbox · {plan.rest.map((t) => t.title).join(", ")}
            </p>
          )}
          {plan.blocks.length ? (
            <>
              <p>
                Move these tasks onto the calendar with 10-minute reminders?{" "}
                {data.google.calendar
                  ? "This also shares their titles and details with Google."
                  : ""}
              </p>
              <button className="primary" disabled={busy} onClick={approve}>
                Confirm plan
              </button>
            </>
          ) : (
            <p>
              No open slots. Choose a later date or adjust scheduling hours in
              Settings.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </main>
  );
}
