import { cloudOn } from "./intent";
import { attachment } from "./tools";
import { useState } from "react";
import { Modal, Select } from "./editor";
import { api, zone, key, fmt, date, add, native } from "./tools";
import {
  blank,
  labels,
  subjects,
  stages,
  update,
  answer,
  report,
} from "./model";
export function Link({ href, children }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => {
        if (window.ReactNativeWebView) {
          e.preventDefault();
          native({ action: "external", url: href });
        }
      }}
    >
      {children} ↗
    </a>
  );
}
export function Card({ title, action, children, wide = false }) {
  return (
    <div className={"paper " + (wide ? "wide" : "")}>
      <div className="row top">
        <h2>{title}</h2>
        <div className="space" />
        {action}
      </div>
      {children}
    </div>
  );
}
export function Empty({ children }) {
  return <p className="quiet">{children}</p>;
}
export function EntryEditor({ item, close, save }) {
  const [d, set] = useState(item),
    [file, attach] = useState(null),
    [remove, detach] = useState(false),
    [error, say] = useState(""),
    [busy, wait] = useState(false);
  const k = d.kind;
  const p = (name) => ({
    value: d[name] ?? "",
    onChange: (e) => set({ ...d, [name]: e.target.value }),
  });
  const choose = (name, field, options) => (
    <Select
      name={name}
      value={d[field]}
      items={options}
      onChange={(v) => set({ ...d, [field]: v })}
    />
  );
  async function submit(del = false) {
    if (del && !confirm("Delete this " + labels[k] + " and its history?"))
      return;
    wait(true);
    try {
      let extra = { removeFile: remove };
      if (file && !del) {
        if (file.size > 5 * 1024 * 1024)
          throw Error("Choose a file of up to 5 MB.");
        extra.filename = file.name;
        extra.content = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result.split(",")[1]);
          reader.onerror = () => reject(Error("Could not open file"));
          reader.readAsDataURL(file);
        });
      }
      if (del) extra.value = null;
      await save(
        {
          ...d,
          title: d.title.trim(),
          due: d.due || null,
          minutes: +d.minutes,
          target: +d.target,
          tz: d.reminder === item.reminder ? d.tz : zone(),
        },
        extra,
      );
      close();
    } catch (e) {
      say(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title={(d.id ? "Edit " : "New ") + labels[k]} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <fieldset disabled={busy}>
          <label>
            {k === "job" ? "Job title" : "Title"}
            <input autoFocus required maxLength={500} {...p("title")} />
          </label>
          {k === "job" && (
            <>
              <label>
                Company
                <input required {...p("topic")} />
              </label>
              {choose("Application stage", "stage", stages)}
            </>
          )}
          {k === "study" &&
            choose(
              "Subject",
              "topic",
              subjects.map((s) => s[0]),
            )}
          {k === "task" &&
            choose("Priority", "priority", ["High", "Normal", "Low"])}
          {["task", "study"].includes(k) && (
            <label>
              {k === "study"
                ? "Minutes per study session"
                : "Estimated minutes"}
              <input
                type="number"
                required
                min={5}
                max={720}
                {...p("minutes")}
              />
            </label>
          )}
          {k === "habit" && (
            <label>
              Days per week
              <input type="number" required min="1" max="7" {...p("target")} />
            </label>
          )}
          {["habit", "goal", "note"].includes(k) && (
            <label>
              {k === "note" ? "Tag" : "Area"}
              <input
                {...p("topic")}
                placeholder={
                  k === "note"
                    ? "Ideas, journal, documents…"
                    : "Reading, fitness, career…"
                }
              />
            </label>
          )}
          {["task", "job", "study", "goal"].includes(k) && (
            <label>
              {k === "job" ? "Follow-up date" : "Target date"}
              <input type="date" required={!!d.reminder} {...p("due")} />
            </label>
          )}
          {["habit", "task", "job", "study", "goal"].includes(k) && (
            <label>
              {k === "habit" ? "Daily reminder" : "Reminder on selected date"}{" "}
              (optional)
              <input type="time" {...p("reminder")} />
            </label>
          )}
          {["job", "study", "note"].includes(k) && (
            <label>
              Link
              <input type="url" placeholder="https://" {...p("url")} />
            </label>
          )}
          <label>
            {k === "note" ? "Content" : "Details"}
            <textarea
              rows={k === "note" ? 8 : 3}
              maxLength={k === "task" ? 16000 : 60000}
              {...p("text")}
            />
          </label>
          {k === "note" && (
            <>
              <label className="row">
                <input
                  type="checkbox"
                  checked={d.pinned}
                  onChange={() => set({ ...d, pinned: !d.pinned })}
                />
                Pin note
              </label>
              {d.filename && (
                <>
                  <a
                    href={"/api/attachment/" + d.id}
                    download
                    onClick={(e) => attachment(e, d)}
                  >
                    {d.filename}
                  </a>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={remove}
                      onChange={() => detach(!remove)}
                    />
                    Remove attachment
                  </label>
                </>
              )}
              <label>
                {d.filename ? "Replace attachment" : "Attach document"} · 5 MB
                maximum
                <input
                  type="file"
                  onChange={(e) => attach(e.target.files[0])}
                />
              </label>
            </>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="row actions">
            {d.id && (
              <button
                className="danger"
                type="button"
                onClick={() => submit(true)}
              >
                Delete
              </button>
            )}
            <div className="space" />
            <button className="primary">Save {labels[k]}</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
export function Discover({ create }) {
  const [q, set] = useState(""),
    [location, where] = useState(""),
    [feed, load] = useState([]),
    [msg, say] = useState(""),
    [limit, more] = useState(8);
  const term = encodeURIComponent(q.trim()),
    place = encodeURIComponent(location.trim());
  const jobs = feed.filter(
    (j) =>
      (j.title + " " + j.topic).toLowerCase().includes(q.toLowerCase()) &&
      j.location.toLowerCase().includes(location.toLowerCase()),
  );
  async function search() {
    say("Looking for remote openings…");
    try {
      load(await api("openings"));
      say("");
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <Card title="Discover roles">
      <div className="row">
        <input
          type="search"
          aria-label="Job keywords"
          placeholder="Role or skill"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
        <input
          aria-label="Location"
          placeholder="Location"
          value={location}
          onChange={(e) => where(e.target.value)}
        />
      </div>
      <div className="row wrap links">
        <Link
          href={
            "https://www.linkedin.com/jobs/search/?keywords=" +
            term +
            "&location=" +
            place
          }
        >
          LinkedIn
        </Link>
        <Link
          href={"https://www.google.com/search?q=" + term + "+jobs+" + place}
        >
          Google Jobs
        </Link>
        <button onClick={search}>Load remote jobs</button>
      </div>
      <small>
        Remote listings from <Link href="https://remotive.com/">Remotive</Link>{" "}
        · delayed by 24 hours
      </small>
      {msg && <p>{msg}</p>}
      {!!feed.length && <small>{jobs.length} matches</small>}
      {jobs.slice(0, limit).map((j) => (
        <div key={j.url} className="line">
          <div>
            <Link href={j.url}>{j.title}</Link>
            <small>
              {j.topic} · {j.location} · {j.published}
            </small>
          </div>
          <button onClick={() => create("job", j)}>Track</button>
        </div>
      ))}
      {jobs.length > limit && (
        <button onClick={() => more(limit + 10)}>More roles</button>
      )}
    </Card>
  );
}
export function Resume({ notes, create, model }) {
  const prior = notes.find((n) => n.topic === "Résumé");
  const [cv, fill] = useState(prior?.text || ""),
    [desc, describe] = useState(""),
    [tip, say] = useState("");
  const terms = [
    ...new Set(desc.toLowerCase().match(/[a-z][a-z0-9.+#-]{2,}/g) || []),
  ].filter(
    (x) =>
      ![
        "for",
        "and",
        "your",
        "you",
        "the",
        "have",
        "with",
        "who",
        "will",
        "from",
        "that",
        "our",
        "are",
        "this",
        "able",
        "can",
        "required",
        "years",
        "experience",
        "skills",
        "work",
      ].includes(x),
  );
  const missing = terms.filter((t) => !cv.toLowerCase().includes(t));
  async function review() {
    say("Reviewing…");
    try {
      say(
        model === "cloud"
          ? (
              await api("voice/think", {
                mode: "assistant",
                consent: true,
                text: "Suggest three specific résumé improvements for the role without inventing facts.",
                context: (desc.slice(0, 3500) + "\n" + cv).slice(0, 12000),
              })
            ).text
          : (
              await api("ask", {
                prompt:
                  "Suggest three specific résumé edits for this job. Never invent experience or metrics.",
                context: (desc.slice(0, 3500) + "\n" + cv).slice(0, 12000),
              })
            ).answer,
      );
    } catch (e) {
      say(e.message);
    }
  }
  return (
    <Card title="Résumé workshop">
      <label>
        Job description
        <textarea
          rows="3"
          value={desc}
          onChange={(e) => describe(e.target.value)}
        />
      </label>
      <label>
        Résumé or experience bullets
        <textarea rows="6" value={cv} onChange={(e) => fill(e.target.value)} />
      </label>
      {cv && (
        <div className="tip">
          {terms.length > 0 && (
            <p>
              {terms.length - missing.length} of {terms.length} distinct
              keywords match.{" "}
              {missing.length > 0 &&
                "Consider mentioning these if accurate — " +
                  missing.slice(0, 10).join(", ")}
            </p>
          )}
          {!/\d/.test(cv) && (
            <p>
              Give a measurable result if you have one. Include a baseline and a
              time period.
            </p>
          )}
          <p>
            Start each bullet with an action. Name the tool you used and the
            result for the team or customer.
          </p>
        </div>
      )}
      <div className="row wrap">
        {model && (
          <button onClick={review}>
            {model === "cloud" ? "Review with Groq" : "Review locally"}
          </button>
        )}
        <button
          disabled={!cv.trim()}
          onClick={() =>
            create("note", { title: "Résumé draft", topic: "Résumé", text: cv })
          }
        >
          Save draft in Notes
        </button>
      </div>
      {tip && <p className="prose">{tip}</p>}
    </Card>
  );
}
export function Lesson({ create }) {
  const [n, select] = useState(0),
    [reveal, flip] = useState(false);
  const [topic, title, body, practice, prompt, solution] = subjects[n];
  return (
    <Card title="Explore a subject" wide>
      <div className="row wrap filters">
        {subjects.map(([name], i) => (
          <button
            className={n === i ? "primary" : ""}
            key={name}
            onClick={() => {
              select(i);
              flip(false);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="lesson">
        <div>
          <div className="label">Starter lesson</div>
          <h2>{title}</h2>
          <p>{body}</p>
          <p>
            <strong>Practice</strong> · {practice}
          </p>
          <button
            className="primary"
            onClick={() => create("study", { topic, title, text: practice })}
          >
            Add to my learning
          </button>
        </div>
        <div className="tip">
          <div className="label">Recall</div>
          <h3>{prompt}</h3>
          <p>{reveal ? solution : "Try answering from memory."}</p>
          <button onClick={() => flip(!reveal)}>
            {reveal ? "Hide answer" : "Check answer"}
          </button>
        </div>
      </div>
    </Card>
  );
}
export function Chat({ data, create, go, request, today, edit, complete }) {
  const [q, set] = useState(""),
    [busy, wait] = useState(false),
    [error, say] = useState("");
  const chat = data.items.filter((i) => i.kind === "chat");
  async function run(text) {
    const query = text.trim();
    if (!query || busy) return;
    const command =
      /^(remember(?: that)?|add (?:a )?task|create (?:a )?task|set (?:a )?goal|my goal is|note)[: ]+(.+)/i.exec(
        query,
      );
    if (command) {
      create(
        /task/i.test(command[1])
          ? "task"
          : /goal/i.test(command[1])
            ? "goal"
            : /^note/i.test(command[1])
              ? "note"
              : "memory",
        { title: command[2] },
      );
      set("");
      return;
    }
    if (/^(schedule|move|reschedule|remind|book|find .*time)/i.test(query)) {
      request(query);
      return;
    }
    if (/^plan (my |the )?day/i.test(query)) {
      go("Planner");
      return;
    }
    const done = /^(?:finish|complete|mark done) (.+)/i.exec(query);
    if (done) {
      const tasks = data.items.filter(
        (i) =>
          i.kind === "task" &&
          !i.done &&
          i.title.toLowerCase().includes(done[1].toLowerCase()),
      );
      if (tasks.length === 1) {
        if (confirm("Mark “" + tasks[0].title + "” complete?"))
          await complete(tasks[0]);
        set("");
        say("");
      } else say("I need a unique open inbox task. Try its full title.");
      return;
    }
    wait(true);
    say("");
    try {
      const result = await answer(
        query,
        data.items,
        data.events,
        today,
        cloudOn(data) ? "cloud" : data.model || data.offline,
      );
      await edit(blank("chat", { title: query, text: result }));
      set("");
    } catch (e) {
      say(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <Card title="Ask LIFE" wide>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(q);
        }}
      >
        <textarea
          required
          maxLength={500}
          rows={3}
          aria-label="Message"
          value={q}
          onChange={(e) => set(e.target.value)}
          placeholder="Ask about your day, add a task, or tell me a preference…"
        />
        <div className="row wrap">
          <small>
            {cloudOn(data)
              ? "Groq cloud · includes selected notes, context and recent exchanges"
              : data.model || data.offline
                ? "Local AI · uses relevant notes and recent conversation"
                : "Scheduling and memory available · Cloud AI not connected"}
          </small>
          <div className="space" />
          <button type="button" onClick={() => request(q)}>
            Calendar & voice
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "Thinking…" : "Send"}
          </button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      <div className="row wrap filters">
        {[
          "What should I focus on?",
          "What is scheduled tomorrow?",
          "My weekly report",
          "Remember that I prefer quiet mornings",
          "Add task Read for 20 minutes",
        ].map((s) => (
          <button key={s} onClick={() => set(s)}>
            {s}
          </button>
        ))}
      </div>
      {chat.map((m) => (
        <div className="chat" key={m.id}>
          <div className="row">
            <b>{m.title}</b>
            <div className="space" />
            <button
              aria-label="Delete conversation turn"
              className="plain"
              onClick={() => {
                if (confirm("Delete this exchange?"))
                  edit(m, { value: null }).catch((e) => say(e.message));
              }}
            >
              ×
            </button>
          </div>
          <p className="prose">{m.text}</p>
        </div>
      ))}
    </Card>
  );
}
export function Weekly({ items, events, week, shift, create }) {
  const r = report(items, events, week),
    prev = report(items, events, add(week, -7));
  const max = Math.max(1, ...r.daily.map((i) => i.total)),
    best = r.daily.find((i) => i.total === max);
  const text = r.metrics.map(([label, v]) => label + " — " + v).join("\n");
  return (
    <>
      <Card
        wide
        title={
          fmt(week) +
          " – " +
          fmt(add(week, 6)) +
          " · " +
          add(week, 6).getFullYear()
        }
        action={
          <div className="row">
            <button aria-label="Previous week" onClick={() => shift(-7)}>
              ‹
            </button>
            <button aria-label="Next week" onClick={() => shift(7)}>
              ›
            </button>
          </div>
        }
      >
        <div className="stats">
          {r.metrics.map(([label, v], i) => (
            <div key={label}>
              <small>{label}</small>
              <h2>{v}</h2>
              <small>Previous week · {prev.metrics[i][1]}</small>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Daily progress">
        <div className="chart">
          {r.daily.map((d) => (
            <div key={d.day}>
              <strong>{d.total}</strong>
              <div style={{ height: 4 + (100 * d.total) / max }} />
              <small>{fmt(date(d.day), { weekday: "short" })}</small>
            </div>
          ))}
        </div>
        <small>Check-ins and completions by day</small>
      </Card>
      <Card title="Weekly reflection">
        <p>
          {best
            ? "You recorded the most activity on " +
              fmt(date(best.day)) +
              ". What helped you make time that day?"
            : "Check in with a habit or finish a task to start your review."}
        </p>
        <p>
          {r.done.length} of {r.scheduled.length} calendar entries marked
          complete.
        </p>
        <button
          onClick={() =>
            create("note", {
              title: "Week of " + key(week),
              topic: "Weekly review",
              text:
                text + "\n\nWhat worked?\n\nWhat will I change next week?\n",
            })
          }
        >
          Write reflection
        </button>
      </Card>
    </>
  );
}
