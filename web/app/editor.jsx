import { useState, useRef, useEffect } from "react";
import {
  cats,
  kinds,
  zone,
  key,
  stamp,
  date,
  add,
  slots,
  editData,
  api,
  label,
} from "./tools";

export function Modal({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <div className="row heading">
        <h2>{title}</h2>
        <span className="space" />
        <button aria-label="Close" className="plain" onClick={close}>
          ✕
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Select({ name, value, onChange, items }) {
  return (
    <label>
      {name}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {items.map((i) =>
          Array.isArray(i) ? (
            <option key={i[0]} value={i[0]}>
              {i[1]}
            </option>
          ) : (
            <option key={i}>{i}</option>
          ),
        )}
      </select>
    </label>
  );
}
export default function Editor({
  initial,
  close,
  hours,
  events,
  saved,
  linked,
}) {
  const [d, set] = useState(
      initial.id && !initial.assistant ? editData(initial, "one") : initial,
    ),
    [scope, setScope] = useState(initial.id && initial.repeat ? "one" : "all");
  const [error, report] = useState(""),
    [busy, wait] = useState(false),
    [custom, minutes] = useState(15),
    [clashes, warn] = useState(null);
  const request = useRef(null);
  const update = (patch) => {
    request.current = null;
    set({ ...d, ...patch });
    warn(null);
    report("");
  };
  const prop = (name) => ({
    value: d[name],
    onChange: (e) => update({ [name]: e.target.value }),
  });
  const changeStart = (s) => {
    const delta = +new Date(d.end) - new Date(d.start);
    update({
      start: s,
      end: s && delta > 0 ? stamp(new Date(+new Date(s) + delta)) : d.end,
    });
  };
  const toggle = (m) =>
    update({
      reminders: d.reminders.includes(m)
        ? d.reminders.filter((i) => i !== m)
        : [...d.reminders, m],
    });
  async function submit(del = false, force = false) {
    if (busy) return;
    if (
      (del ||
        linked ||
        d.status === "Cancelled" ||
        (initial.id && initial.repeat && scope !== "one")) &&
      !confirm(
        (del ? "Delete " : "Save changes to ") +
          (initial.repeat && initial.id
            ? {
                one: "this occurrence",
                future: "this and following occurrences",
                all: "the entire series",
              }[scope]
            : "this event") +
          "?" +
          (linked ? " This will sync to Google." : ""),
      )
    )
      return;
    wait(true);
    try {
      if (!request.current || request.current.del !== del)
        request.current = { del, id: crypto.randomUUID() };
      await api("change", {
        id: d.id,
        version: d.version,
        scope,
        occurrence: d.occurrence,
        confirmed: true,
        assistant: !!initial.assistant,
        taskInfo: d.taskInfo,
        force,
        requestId: request.current.id,
        event: del ? null : { ...d, until: d.repeat ? d.until || null : null },
      });
      saved(d.start);
    } catch (err) {
      if (err.clashes) warn(err.clashes);
      else report(err.message);
    } finally {
      wait(false);
    }
  }
  const duration = (+new Date(d.end) - new Date(d.start)) / 60000;
  return (
    <Modal
      title={
        d.readonly
          ? "Google event"
          : initial.assistant
            ? "Review schedule"
            : d.id
              ? "Edit event"
              : "New event"
      }
      close={close}
    >
      {d.readonly && (
        <p>Manage this invitation or special schedule in Google Calendar.</p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <fieldset disabled={busy || d.readonly}>
          {initial.id && initial.repeat && (
            <Select
              name="Apply changes to"
              value={scope}
              items={[
                ["one", "Only this occurrence"],
                ["future", "This and following"],
                ["all", "Entire series"],
              ]}
              onChange={(v) => {
                setScope(v);
                update(editData(initial, v));
              }}
            />
          )}
          <label>
            Event title
            <input
              required
              maxLength={500}
              autoFocus
              {...prop("title")}
              placeholder="What’s planned?"
            />
          </label>
          <div className="row">
            <Select
              name="Type"
              {...{
                value: d.kind,
                onChange: (kind) => update({ kind }),
                items: kinds,
              }}
            />
            <Select
              name="Category"
              value={d.cat}
              onChange={(cat) => update({ cat })}
              items={cats}
            />
          </div>
          <label className="row">
            <input
              type="checkbox"
              checked={d.allDay}
              onChange={(e) =>
                update({
                  allDay: e.target.checked,
                  start:
                    d.start.slice(0, 10) +
                    (e.target.checked ? "T00:00" : "T09:00"),
                  end: e.target.checked
                    ? key(add(date(d.start), 1)) + "T00:00"
                    : d.start.slice(0, 10) + "T10:00",
                })
              }
            />
            All day
          </label>
          {d.allDay ? (
            <div className="row">
              <label>
                First day
                <input
                  type="date"
                  required
                  value={d.start.slice(0, 10)}
                  onChange={(e) => changeStart(e.target.value + "T00:00")}
                />
              </label>
              <label>
                Last day
                <input
                  type="date"
                  required
                  value={key(add(date(d.end), -1))}
                  onChange={(e) =>
                    update({
                      end: key(add(date(e.target.value), 1)) + "T00:00",
                    })
                  }
                />
              </label>
            </div>
          ) : (
            <>
              <label>
                Starts
                <input
                  required
                  type="datetime-local"
                  value={d.start}
                  onChange={(e) => changeStart(e.target.value)}
                />
              </label>
              <label>
                Ends
                <input required type="datetime-local" {...prop("end")} />
              </label>
              <label>
                Time zone
                <input required list="zones" {...prop("tz")} />
                <datalist id="zones">
                  {(Intl.supportedValuesOf?.("timeZone") || [zone()]).map(
                    (v) => (
                      <option value={v} key={v} />
                    ),
                  )}
                </datalist>
              </label>
            </>
          )}
          <div className="row">
            <Select
              name="Status"
              value={d.status}
              items={["Scheduled", "Completed", "Cancelled"]}
              onChange={(status) => update({ status })}
            />
            {scope !== "one" && !initial.googleException && (
              <Select
                name="Repeat"
                value={d.repeat}
                onChange={(repeat) => update({ repeat })}
                items={[
                  ["", "Never"],
                  ["DAILY", "Daily"],
                  ["WEEKLY", "Weekly"],
                  ["MONTHLY", "Monthly"],
                  ["YEARLY", "Yearly"],
                ]}
              />
            )}
          </div>
          {d.repeat && scope !== "one" && (
            <label>
              Repeat through (optional)
              <input
                type="date"
                value={d.until || ""}
                onChange={(e) => update({ until: e.target.value })}
              />
            </label>
          )}
          <label>
            Location
            <input {...prop("place")} />
          </label>
          <label>
            Description
            <textarea rows="2" {...prop("notes")} />
          </label>
          {d.taskInfo && (
            <div className="tip">
              <div className="label">Private task details</div>
              <Select
                name="Priority"
                value={d.taskInfo.priority}
                items={["High", "Normal", "Low"]}
                onChange={(priority) =>
                  update({ taskInfo: { ...d.taskInfo, priority } })
                }
              />
              <label>
                Target date
                <input
                  type="date"
                  required={!!d.taskInfo.reminder}
                  value={d.taskInfo.due || ""}
                  onChange={(e) =>
                    update({ taskInfo: { ...d.taskInfo, due: e.target.value } })
                  }
                />
              </label>
              <label>
                Target reminder ({d.taskInfo.tz})
                <input
                  type="time"
                  value={d.taskInfo.reminder}
                  onChange={(e) =>
                    update({
                      taskInfo: { ...d.taskInfo, reminder: e.target.value },
                    })
                  }
                />
              </label>
            </div>
          )}
          <div>
            Remind me before{" "}
            <small>Choose up to five. Enable delivery in Settings.</small>
          </div>
          <div className="row wrap">
            {[...new Set([10, 30, 60, 1440, ...d.reminders])].map((m) => (
              <button
                type="button"
                aria-pressed={d.reminders.includes(m)}
                className={d.reminders.includes(m) ? "primary" : ""}
                key={m}
                onClick={() => toggle(m)}
              >
                {label(m)}
              </button>
            ))}
          </div>
          <div className="row">
            <label>
              Custom minutes
              <input
                type="number"
                min="0"
                max="40320"
                value={custom}
                onChange={(e) => minutes(e.target.value)}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                if (custom !== "" && !d.reminders.includes(+custom))
                  toggle(+custom);
              }}
            >
              Add reminder
            </button>
          </div>
          {clashes && (
            <div role="alert" className="notice">
              Overlaps {clashes.join(", ")}. Choose another time.
              <div className="row wrap">
                {!d.allDay &&
                  slots(
                    events,
                    date(d.start),
                    hours,
                    duration,
                    d.id ? d : null,
                  ).map((s) => (
                    <button
                      type="button"
                      key={s.start}
                      onClick={() => update({ ...s, tz: zone() })}
                    >
                      {s.start.replace("T", " ")}
                    </button>
                  ))}
              </div>
              {!initial.assistant && (
                <button type="button" onClick={() => submit(false, true)}>
                  Allow overlap
                </button>
              )}
            </div>
          )}
          {error && <p role="alert">{error}</p>}
          {!d.readonly && (
            <div className="row actions">
              {d.id && (
                <button
                  type="button"
                  className="danger"
                  onClick={() => submit(true)}
                >
                  Delete
                </button>
              )}
              <span className="space" />
              <button className="primary">
                {busy
                  ? "Saving…"
                  : initial.assistant
                    ? "Confirm schedule"
                    : "Save event"}
              </button>
            </div>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
