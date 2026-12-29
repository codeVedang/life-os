"use client";
import { useState, useEffect, useRef } from "react";
import {
  cats,
  kinds,
  api,
  zone,
  key,
  date,
  fmt,
  add,
  active,
  fresh,
  assist,
  native,
} from "./tools";
import Editor, { Modal } from "./editor";
import Settings, { register } from "./settings";
import { VoiceHome, Gate } from "./checkin";
import { hosted } from "./tools";
import { cloudOn } from "./intent";
import { Hub, Menu, Glyph } from "./hub";
import { areas, inbox } from "./model";
import SimpleLife, { pages } from "./simple";

function loginCode(error) {
  if (
    typeof error?.code === "string" &&
    /^auth\/[a-z0-9-]{1,64}$/.test(error.code)
  )
    return error.code;
  if (
    [
      "TypeError",
      "SecurityError",
      "NotAllowedError",
      "AbortError",
      "NetworkError",
      "InvalidStateError",
    ].includes(error?.name)
  )
    return error.name;
  return "browser-error";
}

let lastQueue = "";
function localAlerts(list) {
  if (localStorage.phoneReminders && window.ReactNativeWebView) {
    const items = list
      .filter((e) => e.status === "Scheduled")
      .flatMap((e) =>
        e.reminders.map((m) => ({
          time: (e.epoch - 60 * m) * 1000,
          title: e.title,
        })),
      )
      .filter((r) => r.time > Date.now())
      .sort((a, b) => a.time - b.time)
      .slice(0, 60);
    const signature = JSON.stringify(items);
    if (signature !== lastQueue) {
      native({ action: "schedule", items });
      lastQueue = signature;
    }
  }
  if (!localStorage.foreground || window.Notification?.permission !== "granted")
    return;
  for (let e of list)
    if (e.status === "Scheduled")
      for (let m of e.reminders) {
        const due = (e.epoch - 60 * m) * 1000,
          tag = e.id + due;
        if (
          Date.now() >= due &&
          Date.now() - due < 300000 &&
          !localStorage.getItem(tag)
        ) {
          try {
            new Notification(e.title, {
              body: e.display.replace("T", " "),
              tag,
            });
            localStorage.setItem(tag, "sent");
          } catch {}
        }
      }
}
function Logo() {
  return (
    <div className="brand row">
      <img src="/mark.svg" alt="" />
      LIFE OS
    </div>
  );
}
function Icon({ name }) {
  const paths = {
    Search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
    Theme: "M21 14A10 10 0 0 1 10 3a9 9 0 1 0 11 11Z",
    Settings:
      "M3 7h6m4 0h8M3 17h11m4 0h3M13 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    Previous: "M15 5l-7 7 7 7",
    Next: "M9 5l7 7-7 7",
  };
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth="1.8"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}
export default function Home() {
  const [, renderCloud] = useState(0);
  const [area, setArea] = useState("Home");
  function go(name) {
    location.hash = encodeURIComponent(name);
    window.scrollTo(0, 0);
  }
  const [d, pick] = useState(null),
    [data, load] = useState(null),
    [error, report] = useState(""),
    [auth, unlock] = useState(false);
  const [mode, view] = useState("Month"),
    [dialog, show] = useState(""),
    [draft, edit] = useState(null),
    [hours, configure] = useState([8, 22]);
  const [search, find] = useState(false),
    [q, query] = useState(""),
    [filter, choose] = useState(""),
    [type, setType] = useState("");
  const [prompt, ask] = useState(""),
    [reply, tell] = useState(null),
    [thinking, think] = useState(false);
  const latest = useRef(0),
    anchor = useRef(null);
  async function refresh() {
    const id = ++latest.current;
    try {
      const snapshot = await api(
        "calendar?anchor=" +
          key(anchor.current || new Date()) +
          "&tz=" +
          encodeURIComponent(zone()),
      );
      if (id !== latest.current) return;
      load(snapshot);
      report("");
      unlock(true);
      if (Math.abs(+anchor.current - Date.now()) < 86400000 * 160)
        localAlerts([...snapshot.events, ...snapshot.alerts]);
      else if (localStorage.phoneReminders || localStorage.foreground)
        localAlerts(
          snapshot.alerts.concat(
            (
              await api(
                "calendar?anchor=" +
                  key(new Date()) +
                  "&tz=" +
                  encodeURIComponent(zone()),
              )
            ).events,
          ),
        );
    } catch (e) {
      if (e.code === 401 || (hosted && e.code === 403)) {
        unlock(false);
        load(null);
        if (hosted && e.code === 403)
          report("This Google account has no access to this workspace.");
      } else report("Calendar unavailable. Retrying…");
    }
  }
  const [signing, setSigning] = useState(false);
  const [google, setGoogle] = useState(null);
  const [setupError, setSetupError] = useState("");
  const [offerRedirect, setOfferRedirect] = useState(false);
  async function login(sameTab = false) {
    if (signing) return;
    if (!google) {
      if (setupError) window.location.reload();
      return;
    }
    setSigning(true);
    report("");
    let signedIn = false;
    try {
      const identity = await google.loginGoogle(sameTab);
      if (sameTab) return;
      signedIn = true;
      if (!hosted) {
        try {
          await api("login", { idToken: await identity.getIdToken() });
        } finally {
          await google.logoutGoogle();
        }
      }
      await refresh();
    } catch (e) {
      setOfferRedirect(hosted && !signedIn);
      const code = loginCode(e);
      const message =
        {
          "auth/configuration-not-found":
            "Enable Authentication and Google sign-in in the Firebase console.",
          "auth/operation-not-allowed":
            "Enable Google sign-in in Firebase Authentication.",
          "auth/unauthorized-domain":
            "Add this website to Authorized domains in Firebase Authentication.",
          "auth/popup-blocked": "Allow pop-ups for LIFE OS and try again.",
          "auth/cancelled-popup-request":
            "Close other sign-in windows and try again.",
          "auth/web-storage-unsupported":
            "Allow cookies and site storage for LIFE OS, then reload.",
          "auth/operation-not-supported-in-this-environment":
            "Open LIFE OS directly in Chrome or Safari.",
          "auth/internal-error":
            "Google sign-in couldn't start. Try a new browser window with extensions disabled.",
          "auth/too-many-requests":
            "Too many sign-in attempts. Wait a few minutes before retrying.",
          "auth/popup-closed-by-user": "Sign-in cancelled.",
          "auth/network-request-failed":
            "Check your internet connection and try again.",
        }[code] ||
        (signedIn && typeof e?.code === "number"
          ? e.message
          : signedIn
            ? "Google signed in, but LIFE OS couldn't open your workspace. Check the server connection."
            : sameTab
              ? "Google couldn’t open in this tab. Try the main sign-in button."
              : hosted
                ? "The sign-in window failed. Try signing in here using the link below."
                : "Couldn’t open Google. Check pop-up permissions and try again.");
      report(code ? message + " (" + code + ")" : message);
    } finally {
      setSigning(false);
    }
  }
  useEffect(() => {
    let now = new Date();
    pick(now);
    anchor.current = now;
    document.body.classList.toggle("dark", localStorage.theme === "dark");
    configure(JSON.parse(localStorage.hours || "[8,22]"));
    // Keep the popup call directly in the user's click, even on a cold load.
    import("./firebase").then(
      async (module) => {
        try {
          await module.finishRedirect();
        } catch (error) {
          report(
            "Google didn’t finish signing in. Try the main sign-in button. (" +
              loginCode(error) +
              ")",
          );
        } finally {
          setGoogle(module);
        }
      },
      (e) =>
        setSetupError(
          e?.code === "auth/invalid-api-key"
            ? "Check the Firebase API key in the website deployment."
            : "Couldn’t load Google sign-in. Check your connection and reload LIFE OS.",
        ),
    );
    window.lifeLocal = (enabled) => {
      lastQueue = "";
      if (enabled) localStorage.setItem("phoneReminders", "yes");
      else {
        localStorage.removeItem("phoneReminders");
        native({ action: "schedule", items: [] });
      }
      refresh();
    };
    window.lifePush = (target) =>
      register(target)
        .then(() => alert("Push reminders enabled."))
        .catch((e) => alert(e.message));
    if (location.search.includes("google=connected")) {
      show("settings");
      history.replaceState({}, "", "/");
    }
    native({ action: "ready" });
    const timer = setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    const route = () => {
      let name;
      try {
        name = decodeURIComponent(location.hash.slice(1));
      } catch {}
      setArea(
        areas.includes(name) ||
          Object.hasOwn(pages, name) ||
          name === "Check-in"
          ? name
          : "Home",
      );
      pick(
        name === "Calendar" && anchor.current
          ? new Date(anchor.current)
          : new Date(),
      );
      edit(null);
      find(false);
      if (!location.search.includes("google=connected") && location.hash)
        show("");
    };
    route();
    window.addEventListener("hashchange", route);
    return () => {
      window.removeEventListener("hashchange", route);
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  useEffect(() => {
    if (d) {
      anchor.current = d;
      refresh();
    }
  }, [d]);
  if (!d) return null;
  if (!auth || !data)
    return (
      <Gate
        login={login}
        allowRedirect={offerRedirect && !setupError}
        error={setupError || error}
        signing={signing}
        preparing={!google && !setupError}
        reload={!!setupError}
      />
    );
  const day = key(d),
    today = key(new Date()),
    events = data.events;
  const dayItems = events.filter((e) => active(e, day));
  const next = events
    .filter((e) => e.display.slice(0, 10) > day && e.status === "Scheduled")
    .slice(0, 4);
  const first =
    mode === "Week" ? d : new Date(d.getFullYear(), d.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7,
    count =
      mode === "Week"
        ? 7
        : Math.ceil(
            (offset +
              new Date(
                first.getFullYear(),
                first.getMonth() + 1,
                0,
              ).getDate()) /
              7,
          ) * 7;
  const matches = events.filter(
    (e) =>
      (!filter || filter === e.cat) &&
      (!type || type === e.kind) &&
      [e.title, e.notes, e.place, e.status]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  function move(n) {
    if (mode !== "Month") return pick(add(d, n * (mode === "Week" ? 7 : 1)));
    pick(
      new Date(
        d.getFullYear(),
        d.getMonth() + n,
        Math.min(
          d.getDate(),
          new Date(d.getFullYear(), d.getMonth() + n + 1, 0).getDate(),
        ),
        12,
      ),
    );
  }
  function open(e) {
    show("");
    edit(e);
  }
  function list(items, include = false) {
    return items.map((e) => (
      <button
        className={"item " + e.cat}
        key={e.id + e.display}
        onClick={() => open(e)}
      >
        <span>
          <span className={e.status === "Scheduled" ? "" : "done"}>
            {e.title}
          </span>
          <small>
            {include && fmt(date(e.display)) + " · "}
            {e.allDay
              ? "All day"
              : e.display.slice(11) +
                " – " +
                (e.finish.slice(0, 10) !== e.display.slice(0, 10)
                  ? fmt(date(e.finish)) + " "
                  : "") +
                e.finish.slice(11)}
            {e.place ? " · " + e.place : ""}
            {e.kind !== "Event" ? " · " + e.kind : ""}
            {e.kind === "Deadline" &&
              e.status === "Scheduled" &&
              e.endEpoch * 1000 < Date.now() && (
                <strong className="danger"> · Overdue</strong>
              )}
            {e.status !== "Scheduled" ? " · " + e.status : ""}
            {e.repeat ? " · ↻" : ""}
          </small>
        </span>
      </button>
    ));
  }
  const agenda = (
    <>
      <div className="label">{day === today ? "Today" : "Selected day"}</div>
      <h2>{fmt(d, { weekday: "long", month: "short", day: "numeric" })}</h2>
      <div className="list">
        {dayItems.length ? (
          list(dayItems)
        ) : (
          <button className="empty" onClick={() => edit(fresh(day))}>
            ＋ Plan your day
          </button>
        )}
      </div>
    </>
  );
  const upcoming = (
    <>
      <h3>
        Upcoming{" "}
        <svg viewBox="0 0 48 28" width="42" height="26" aria-hidden>
          <path d="M1 23Q27 24 42 6" stroke="currentColor" fill="none" />
          <path
            fill="currentColor"
            d="M13 23Q2 18 6 8Q16 15 13 23M21 20Q14 10 20 3Q28 11 21 20M30 15Q28 1 44 2Q41 12 30 15M25 20Q34 12 44 18Q35 26 25 20M10 23Q21 18 27 26Q16 30 10 23"
          />
        </svg>
      </h3>
      <div className="list">
        {next.length ? (
          list(next, true)
        ) : (
          <p className="muted">No upcoming plans in this window.</p>
        )}
      </div>
    </>
  );
  function assistantDraft(item) {
    show("");
    edit({ ...item, assistant: true });
    tell(null);
  }
  async function send(useModel) {
    think(true);
    try {
      let text =
        useModel && cloudOn(data)
          ? (
              await api("voice/think", {
                mode: "calendar",
                text: prompt,
                consent: true,
              })
            ).text
          : useModel
            ? (await api("interpret", { text: prompt })).text
            : prompt;
      const live = await api(
        "calendar?anchor=" + today + "&tz=" + encodeURIComponent(zone()),
      );
      const result = await assist(text, live.events, hours);
      if (result.draft) assistantDraft(result.draft);
      else tell(result);
    } catch (e) {
      tell({ message: e.message });
    } finally {
      think(false);
    }
  }
  function voice() {
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (window.ReactNativeWebView || !Speech) {
      document.querySelector("#command").focus();
      tell({
        message: "Tap the microphone on your keyboard to dictate a command.",
      });
      return;
    }
    const r = new Speech();
    r.lang = localStorage.lifeLanguage || "en-IN";
    r.onresult = (e) => {
      ask(e.results[0][0].transcript);
      tell(null);
    };
    r.onerror = () =>
      tell({
        message:
          "Voice unavailable. Type your request or use keyboard dictation.",
      });
    r.start();
    tell({ message: "Listening…" });
  }
  const handlers = {
    ...(area === "Calendar" ? { Search: () => find(!search) } : {}),
    Settings: () => show("settings"),
    Theme: () => {
      localStorage.theme = document.body.classList.toggle("dark")
        ? "dark"
        : "light";
    },
  };
  return (
    <>
      {Object.hasOwn(pages, area) ? (
        <SimpleLife
          key={area}
          {...{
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
          }}
        />
      ) : area === "Check-in" ? (
        <VoiceHome
          data={data}
          hours={hours}
          go={go}
          settings={handlers.Settings}
          theme={handlers.Theme}
          refresh={refresh}
          error={error}
          blocked={!!dialog}
        />
      ) : (
        <>
          <header>
            <button className="brandButton" onClick={() => go("Home")}>
              <Logo />
            </button>
            <div className="divider desktop" />
            <b className="desktop">{area}</b>
            <div className="space" />
            {area !== "Calendar" && (
              <button
                className="plain bell"
                aria-label="Open notifications"
                onClick={() => go("Notifications")}
              >
                <Glyph name="Notifications" />
                {inbox(data.items, events, today).length > 0 && <i />}
              </button>
            )}
            {Object.keys(handlers).map((k) => (
              <button
                key={k}
                title={k}
                aria-label={k}
                className="plain"
                onClick={handlers[k]}
              >
                <Icon name={k} />
              </button>
            ))}
            <button className="primary" onClick={() => edit(fresh(day))}>
              ＋ New<span className="desktop"> event</span>
            </button>
          </header>
          <div className="shell">
            <Menu area={area} go={go} />
            {area !== "Calendar" ? (
              <div className="workspace">
                {error && <div className="notice">{error}</div>}
                <Hub
                  key={area}
                  area={area}
                  go={go}
                  data={data}
                  refresh={refresh}
                  hours={hours}
                  edit={edit}
                  pick={pick}
                  d={d}
                  settings={handlers.Settings}
                  request={(s) => {
                    ask(s);
                    tell(null);
                    show("assistant");
                  }}
                />
              </div>
            ) : (
              <main>
                {(error || data.google.error || data.issues.length > 0) && (
                  <button className="notice" onClick={handlers.Settings}>
                    {error ||
                      data.google.error ||
                      "Review conflicting Google edits"}
                  </button>
                )}
                <div className="controls">
                  <h1>
                    {fmt(d, { month: "long" })} <span>{d.getFullYear()}</span>
                  </h1>
                  {["Previous", "Next"].map((k, i) => (
                    <button
                      key={k}
                      className="plain"
                      aria-label={k}
                      onClick={() => move(i ? 1 : -1)}
                    >
                      <Icon name={k} />
                    </button>
                  ))}
                  <button onClick={() => pick(new Date())}>Today</button>
                  <div className="space" />
                  <button className="ask" onClick={() => show("assistant")}>
                    ✧ Ask LIFE
                  </button>
                  <nav>
                    {["Month", "Week", "Day"].map((v) => (
                      <button
                        key={v}
                        className={mode === v && !search ? "chosen" : ""}
                        onClick={() => {
                          view(v);
                          find(false);
                        }}
                      >
                        {v}
                      </button>
                    ))}
                  </nav>
                </div>
                {search && (
                  <div id="search" className="row">
                    <input
                      autoFocus
                      type="search"
                      value={q}
                      onChange={(e) => query(e.target.value)}
                      placeholder="Search events, places or status"
                    />
                    <select
                      aria-label="Filter category"
                      value={filter}
                      onChange={(e) => choose(e.target.value)}
                    >
                      <option value="">Categories</option>
                      {cats.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter type"
                      value={type}
                      onChange={(e) => setType(e.target.value)}
                    >
                      <option value="">Types</option>
                      {kinds.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                    <button onClick={() => find(false)}>Close</button>
                  </div>
                )}
                <section
                  id="layout"
                  className={mode === "Day" && !search ? "dayMode" : ""}
                >
                  <article>
                    {search ? (
                      <div className="pad">
                        <h2>{matches.length} results</h2>
                        <small>
                          {fmt(add(d, -200))} – {fmt(add(d, 400))} · change
                          month to shift the search window
                        </small>
                        {list(matches, true)}
                      </div>
                    ) : mode === "Day" ? (
                      <div className="pad">
                        <h3>Daily planner</h3>
                        <hr />
                        {agenda}
                        <hr />
                        <button
                          onClick={() => edit({ ...fresh(day), kind: "Task" })}
                        >
                          ＋ Schedule task
                        </button>
                        <button
                          onClick={() =>
                            edit({
                              ...fresh(day),
                              kind: "Deadline",
                              cat: "Important",
                            })
                          }
                        >
                          ＋ Deadline
                        </button>
                        {events.some(
                          (e) =>
                            e.kind === "Deadline" && e.status === "Scheduled",
                        ) && (
                          <>
                            <hr />
                            <h3>Open deadlines</h3>
                            {list(
                              events.filter(
                                (e) =>
                                  e.kind === "Deadline" &&
                                  e.status === "Scheduled",
                              ),
                              true,
                            )}
                          </>
                        )}
                        <div className="mobile">
                          <hr />
                          {upcoming}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className={"grid " + mode.toLowerCase()}>
                          {[
                            "Mon",
                            "Tue",
                            "Wed",
                            "Thu",
                            "Fri",
                            "Sat",
                            "Sun",
                          ].map((w) => (
                            <div key={w} className="weekday">
                              {w}
                            </div>
                          ))}
                          {Array.from({ length: count }, (_, i) => {
                            const at = add(first, i - offset),
                              k = key(at),
                              items = events.filter(
                                (e) => active(e, k) && e.status !== "Cancelled",
                              );
                            return (
                              <button
                                key={k}
                                aria-label={k + ", " + items.length + " events"}
                                className={
                                  "cell " + (day === k ? "selected" : "")
                                }
                                onClick={() => pick(at)}
                                onDoubleClick={() => edit(fresh(k))}
                              >
                                <span
                                  className={
                                    "date " +
                                    (k === today
                                      ? "active"
                                      : mode === "Month" &&
                                          at.getMonth() !== d.getMonth()
                                        ? "other"
                                        : "")
                                  }
                                >
                                  {at.getDate()}
                                </span>
                                {items
                                  .slice(0, mode === "Week" ? 8 : 2)
                                  .map((e) => (
                                    <span
                                      key={e.id + e.display}
                                      className={
                                        "chip " +
                                        e.cat +
                                        (e.status === "Completed"
                                          ? " done"
                                          : "")
                                      }
                                    >
                                      <span className="chipText">
                                        {mode === "Week" && !e.allDay && (
                                          <small>{e.display.slice(11)}</small>
                                        )}
                                        {e.title}
                                      </span>
                                    </span>
                                  ))}
                                {items.length > (mode === "Week" ? 8 : 2) && (
                                  <small className="desktop">
                                    +{items.length - (mode === "Week" ? 8 : 2)}{" "}
                                    more
                                  </small>
                                )}
                              </button>
                            );
                          })}
                        </div>
                        <div className="row legend">
                          {cats.map((c) => (
                            <span className={"row " + c} key={c}>
                              <i className="dot" />
                              {c}
                            </span>
                          ))}
                        </div>
                      </>
                    )}
                  </article>
                  <aside>
                    <img className="scene" alt="" src="/garden.svg" />
                    <div className="pad">
                      {(mode !== "Day" || search) && (
                        <>
                          {agenda}
                          <hr />
                        </>
                      )}
                      {upcoming}
                    </div>
                  </aside>
                </section>
                <footer>
                  {zone()} ·{" "}
                  {data.google.calendar
                    ? "Google sync enabled"
                    : data.google.connected
                      ? "Choose a Google calendar in Settings"
                      : "Google disconnected"}
                </footer>
              </main>
            )}
          </div>
        </>
      )}
      {draft && (
        <Editor
          initial={draft}
          close={() => edit(null)}
          events={events}
          hours={hours}
          linked={!!data.google.calendar}
          saved={(s) => {
            edit(null);
            pick(
              area === "Calendar" || area === "Planner" || area === "Plan"
                ? date(s)
                : new Date(),
            );
            ask("");
            tell(null);
          }}
        />
      )}
      {dialog === "settings" && (
        <Settings
          go={go}
          data={data}
          hours={hours}
          setHours={configure}
          close={() => {
            show("");
            renderCloud((c) => c + 1);
          }}
          refresh={refresh}
          logout={async () => {
            if (localStorage.push)
              await register(JSON.parse(localStorage.push), true);
            if (hosted) await (await import("./firebase")).logoutGoogle();
            else await api("logout", {});
            sessionStorage.removeItem("life.focus");
            localStorage.removeItem("lifeCloud");
            localStorage.removeItem("phoneReminders");
            native({ action: "forget" });
            location.reload();
          }}
        />
      )}
      {dialog === "assistant" && (
        <Modal title="Ask LIFE" close={() => show("")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(false);
            }}
          >
            <label>
              Your personal scheduling assistant
              <textarea
                id="command"
                autoFocus
                required
                value={prompt}
                onChange={(e) => ask(e.target.value)}
                rows={3}
                placeholder="Schedule my DSA practice tomorrow at 10 AM"
              />
            </label>
            <div className="row">
              <button type="button" onClick={voice}>
                Voice
              </button>
              {(cloudOn(data) || data.model) && (
                <button type="button" onClick={() => send(true)}>
                  {cloudOn(data) ? "Cloud AI" : "Local AI"}
                </button>
              )}
              <div className="space" />
              <button className="primary" disabled={thinking}>
                {thinking ? "Checking…" : "Ask LIFE"}
              </button>
            </div>
            <small>
              Review each change before saving. Voice uses your browser or
              keyboard dictation service.
            </small>
          </form>
          {reply ? (
            <div className="list" role="status">
              {reply.message}
              {reply.list && list(reply.list, true)}
              {reply.options?.map((s) => (
                <button
                  className="item Health"
                  key={s.start}
                  onClick={() => assistantDraft({ ...reply.base, ...s })}
                >
                  {s.start.replace("T", " ")} – {s.end.slice(11)}
                </button>
              ))}
            </div>
          ) : (
            <div className="list">
              {[
                "Schedule my DSA practice tomorrow at 10 AM",
                "What do I have scheduled this week?",
                "Find free time for reading",
                "Move my workout to the evening",
                "Remind me about my interview one day before",
              ].map((s) => (
                <button className="item Study" key={s} onClick={() => ask(s)}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
