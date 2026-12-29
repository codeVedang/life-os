import { useState, useEffect } from "react";
import { api, native, zone } from "./tools";
import { Modal } from "./editor";
import { hosted } from "./tools";

export async function register(target, remove = false) {
  await api("device", { target, remove });
  if (remove) localStorage.removeItem("push");
  else localStorage.setItem("push", JSON.stringify(target));
}
export default function Settings({
  go,
  data,
  refresh,
  close,
  hours,
  setHours,
  logout,
}) {
  const [message, say] = useState(""),
    [busy, wait] = useState(false),
    [history, log] = useState(null);
  const g = data.google;
  const [cloud, enable] = useState(
    data.cloud && localStorage.lifeCloud === "yes",
  );
  const [language, choose] = useState(localStorage.lifeLanguage || "en-IN");
  async function run(fn) {
    wait(true);
    say("");
    try {
      await fn();
      await refresh();
    } catch (e) {
      say(e.message);
    } finally {
      wait(false);
    }
  }
  async function push() {
    if (hosted && data.fcm) {
      if (
        !("Notification" in window) ||
        (await Notification.requestPermission()) !== "granted"
      )
        throw Error("Allow notifications on this device first.");
      await navigator.serviceWorker.register("/sw.js");
      const fcm = await (
        await import("./firebase")
      ).pushToken(await navigator.serviceWorker.ready, data.fcm);
      if (!fcm) throw Error("No notification token was issued.");
      await register({ fcm });
      localStorage.removeItem("foreground");
      say("Firebase reminders enabled here.");
      return;
    }
    if (window.ReactNativeWebView) {
      native({ action: "push" });
      return;
    }
    if (
      !("Notification" in window) ||
      (await Notification.requestPermission()) !== "granted"
    )
      throw Error("Allow notifications in browser settings first.");
    if (!data.vapid) {
      localStorage.setItem("foreground", "yes");
      say(
        "Enabled while the calendar is open. Configure web push for closed tabs.",
      );
      return;
    }
    const sw = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;
    const sub = await sw.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: data.vapid,
    });
    await register(sub.toJSON());
    localStorage.removeItem("foreground");
    say("Web push is enabled.");
  }
  return (
    <Modal title="Settings" close={close}>
      <fieldset disabled={busy}>
        <details>
          <summary>More tools</summary>
          <div className="extraTools">
            {[
              "Calendar",
              "Notifications",
              "Notes",
              "Check-in",
              "Assistant",
              "Career",
              "Learning",
              "Family & pets",
              "Planner",
              "Habits",
              "Reports",
              "Dashboard",
            ].map((name) => (
              <button
                key={name}
                onClick={() => {
                  close();
                  go(name);
                }}
              >
                {{
                  Planner: "Time blocks",
                  Habits: "Habits & goals",
                  Reports: "Weekly reports",
                  "Check-in": "Voice check-in",
                }[name] || name}
              </button>
            ))}
          </div>
        </details>
        <details>
          <summary>Voice and AI</summary>
          <label className="row">
            <input
              type="checkbox"
              defaultChecked={localStorage.reviewSpeech === "yes"}
              onChange={(e) => {
                localStorage.reviewSpeech = e.target.checked ? "yes" : "no";
              }}
            />
            Review and edit each transcript before sending
          </label>
          <label>
            Speech language
            <select
              value={language}
              onChange={(e) => {
                choose(e.target.value);
                localStorage.lifeLanguage = e.target.value;
              }}
            >
              <option value="en-IN">English (India)</option>
              <option value="auto">Hinglish / Auto (Groq)</option>
              <option value="hi-IN">Hindi</option>
              <option value="en-US">English (US)</option>
            </select>
          </label>
          <small>
            Auto uses English (India) for browser dictation. Browser dictation
            may use your browser’s speech provider. The microphone starts only
            when you tap. Type instead at any time.
          </small>
          {data.cloud ? (
            <>
              <label className="row">
                <input
                  type="checkbox"
                  checked={cloud}
                  onChange={(e) => {
                    if (
                      e.target.checked &&
                      !confirm(
                        "Allow Groq to process recordings, messages and relevant personal context for this device?",
                      )
                    )
                      return;
                    enable(e.target.checked);
                    localStorage.lifeCloud = e.target.checked ? "yes" : "no";
                  }}
                />
                Use Groq cloud on this device (Whisper Large V3)
              </label>
              <small>
                Check-ins send voice clips and text, including saved goals and
                preferences. Assistant answers can use relevant notes, calendar
                entries and chat history. Résumé review sends the entered résumé
                and job description. Turn off to use built-in rules.
              </small>
            </>
          ) : (
            <small>
              Cloud AI is disconnected. Built-in commands and browser dictation
              are available. No local AI model is required.
            </small>
          )}
          <div>Calendar time zone · {zone()}</div>
          <label>Assistant scheduling hours (this device)</label>
          <div className="row">
            {["From", "To"].map((t, i) => (
              <label key={t}>
                {t}
                <select
                  value={hours[i]}
                  onChange={(e) => {
                    const h = [...hours];
                    h[i] = +e.target.value;
                    setHours(h);
                    localStorage.setItem("hours", JSON.stringify(h));
                  }}
                >
                  {Array.from({ length: 25 }, (_, n) => (
                    <option
                      key={n}
                      disabled={i ? n <= hours[0] : n >= hours[1]}
                      value={n}
                    >
                      {n}:00
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </details>
        <h3>Notifications</h3>
        <small>
          Reminders include the event title. All-day reminders count back from
          midnight.
        </small>
        {localStorage.push ||
        localStorage.foreground ||
        localStorage.phoneReminders ? (
          <button
            onClick={() =>
              run(async () => {
                if (localStorage.push) {
                  const target = JSON.parse(localStorage.push);
                  await register(target, true);
                  if (target.fcm)
                    await (await import("./firebase")).clearPush();
                }
                localStorage.removeItem("foreground");
                if (localStorage.phoneReminders) window.lifeLocal(false);
                say("Reminders disabled here.");
              })
            }
          >
            Disable reminders here
          </button>
        ) : (
          <button onClick={() => run(push)}>Enable reminders here</button>
        )}
        <h3>Google Calendar</h3>
        {!g.ready && (
          <small>
            Disconnected. Set the OAuth credentials and encryption key on the
            server to enable connection.
          </small>
        )}
        {g.ready && !g.connected && (
          <button
            onClick={() =>
              run(async () => {
                const { url } = await api("google/start", {});
                if (window.ReactNativeWebView)
                  native({ action: "google", url });
                else location.assign(url);
              })
            }
          >
            Connect Google Calendar
          </button>
        )}
        {g.connected &&
          (!g.calendar ? (
            <>
              <small>
                Select one calendar you own. Existing LIFE OS events will be
                copied there. Later edits and deletions sync both ways.
              </small>
              {g.choices.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    if (confirm("Enable two-way sync with " + c.name + "?"))
                      run(async () => {
                        await api(
                          "google/select?calendar=" + encodeURIComponent(c.id),
                          {},
                        );
                        await api("google/sync", {});
                      });
                  }}
                >
                  {c.name}
                </button>
              ))}
            </>
          ) : (
            <>
              <div>
                {g.calendar}
                <small>
                  {g.last
                    ? "Last synced " + new Date(g.last).toLocaleString()
                    : "Waiting for first sync"}
                </small>
              </div>
              {g.error && <div role="alert">{g.error}</div>}
              <button onClick={() => run(() => api("google/sync", {}))}>
                Sync now
              </button>
            </>
          ))}
        {data.issues.map((r) => (
          <div className="notice" key={r.id}>
            Different edits · {r.deleted ? "Local deletion" : r.title} /{" "}
            {r.remote}
            <div className="row">
              {["local", "google"].map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    if (
                      confirm(
                        "Keep the " + k + " version and discard the other?",
                      )
                    )
                      run(() =>
                        api(
                          "resolve?id=" +
                            r.id +
                            "&version=" +
                            r.version +
                            "&keep=" +
                            k,
                          {},
                        ),
                      );
                  }}
                >
                  Keep {k}
                </button>
              ))}
            </div>
          </div>
        ))}
        {g.connected && (
          <button
            onClick={() => {
              if (
                confirm(
                  "Stop sync and keep both copies? Reconnect to the same calendar later.",
                )
              )
                run(async () => {
                  const res = await api("google/disconnect", {});
                  say(
                    res.revoked
                      ? "Disconnected"
                      : "Disconnected locally. Check access in your Google account.",
                  );
                });
            }}
          >
            Disconnect
          </button>
        )}
        <button onClick={() => run(async () => log(await api("history")))}>
          External change history
        </button>
        {history && (
          <div className="log">
            {history.length
              ? history.map((v, i) => (
                  <small key={i}>
                    {new Date(v.stamp).toLocaleString()} · {v.action} {v.event}
                  </small>
                ))
              : "No external changes"}
          </div>
        )}
        <button onClick={() => run(logout)}>Lock LIFE OS</button>
      </fieldset>
      {(busy || message) && <p role="status">{busy ? "Working…" : message}</p>}
    </Modal>
  );
}
