import { useEffect, useRef, useState } from "react";
import { cloudOn } from "./intent";
import { requestApi } from "./tools";
export const elapsed = (s) =>
  [Math.floor(s / 60), s % 60].map((x) => String(x).padStart(2, "0")).join(":");
export function Recorder({
  data,
  onAnswer,
  onError,
  busy,
  typing,
  onType,
  active,
  initial = "",
  disabled = false,
}) {
  const [mode, set] = useState("idle"),
    [value, write] = useState(initial),
    [seconds, tick] = useState(0),
    [partial, show] = useState("");
  const mic = useRef(null),
    wave = useRef(null),
    last = useRef(onAnswer);
  last.current = onAnswer;
  const cloud = cloudOn(data);
  useEffect(() => () => cancel(false), []);
  useEffect(() => {
    if (disabled || typing) cancel();
  }, [disabled, typing]);
  useEffect(() => {
    active?.(mode !== "idle");
  }, [mode]);
  function release(s) {
    clearInterval(s.sampleTimer);
    clearInterval(s.timer);
    clearTimeout(s.finishTimer);
    s.stream?.getTracks().forEach((t) => t.stop());
    s.meter?.close().catch(() => {});
    s.meter = null;
  }
  function monitor(s) {
    try {
      const ctx = (s.meter = new AudioContext());
      const meter = ctx.createAnalyser();
      meter.fftSize = 2048;
      ctx.createMediaStreamSource(s.stream).connect(meter);
      const samples = new Float32Array(meter.fftSize);
      const levels = Array(46).fill(0);
      s.sampleTimer = setInterval(() => {
        if (ctx.state !== "running" || mic.current !== s) return;
        meter.getFloatTimeDomainData(samples);
        let power = 0;
        for (const v of samples) power += v * v;
        const rms = Math.sqrt(power / samples.length);
        s.samples++;
        s.peak = Math.max(s.peak, rms);
        levels.shift();
        levels.push(Math.min(1, Math.sqrt(rms * 8)));
        if (wave.current) {
          Array.from(wave.current.children).forEach((bar, i) => {
            bar.style.height = 6 + levels[i] * 94 + "%";
          });
        }
      }, 40);
    } catch {
      // MediaRecorder still works in browsers without a Web Audio meter.
    }
  }
  function cancel(reset = true) {
    const s = mic.current;
    mic.current = null;
    if (s) {
      s.request?.abort();
      s.recognition?.abort();
      if (s.recorder?.state === "recording") s.recorder.stop();
      release(s);
    }
    if (reset) {
      set("idle");
      show("");
    }
  }
  function fail(s, message) {
    if (mic.current !== s) return;
    cancel();
    onError(message);
  }
  function submit(s, text) {
    if (mic.current !== s) return;
    if (!text?.trim()) {
      fail(s, "I didn’t catch that. Try again or use keyboard dictation.");
      return;
    }
    cancel();
    if (localStorage.reviewSpeech === "yes" || s.unfinished) {
      write(text.trim());
      onType();
      if (s.unfinished)
        onError(
          "The browser returned a partial transcript. Check it before continuing.",
        );
      return;
    }
    last.current(text.trim());
  }
  function startClock(s) {
    set("recording");
    s.started = Date.now();
    s.timer = setInterval(() => {
      let n = Math.floor((Date.now() - s.started) / 1000);
      tick(n);
      if (n >= 120) stop();
    }, 300);
  }
  async function stop() {
    const s = mic.current;
    if (!s || s.ending) return;
    s.ending = true;
    clearInterval(s.timer);
    set("working");
    if (s.recorder) {
      s.recorder.stop();
      release(s);
    } else if (s.recognition) {
      s.recognition.stop();
      s.finishTimer = setTimeout(() => submit(s, s.text), 2500);
    }
  }
  async function record() {
    if (mic.current || busy) return;
    onError("");
    tick(0);
    show("");
    const s = { text: "", samples: 0, peak: 0 };
    const language = localStorage.lifeLanguage || "en-IN";
    mic.current = s;
    set("waiting");
    try {
      if (cloud) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            noiseSuppression: true,
            echoCancellation: true,
            autoGainControl: true,
            channelCount: 1,
          },
        });
        if (s !== mic.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        s.stream = stream;
        const r = (s.recorder = new MediaRecorder(stream));
        const chunks = [];
        r.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        r.onerror = () => fail(s, "The microphone stopped. Please try again.");
        r.onstop = async () => {
          if (mic.current !== s) return;
          release(s);
          if (s.samples >= 10 && s.peak < 0.001) {
            fail(
              s,
              "Your microphone is too quiet. Check the selected mic or move closer and try again.",
            );
            return;
          }
          set("working");
          try {
            const mime =
              r.mimeType.split(";")[0] ||
              chunks[0]?.type.split(";")[0] ||
              "audio/mp4";
            s.request = new AbortController();
            const hint =
              language === "hi-IN" ? "hi" : language === "auto" ? "auto" : "en";
            const response = await requestApi(
              "voice/transcribe?language=" + hint,
              {
                method: "POST",
                signal: s.request.signal,
                headers: {
                  "X-Life": "calendar",
                  "X-Voice-Consent": "yes",
                  "Content-Type": mime,
                },
                body: new Blob(chunks, { type: mime }),
              },
            );
            const info = await response.json();
            if (!response.ok) throw Error(info.detail);
            submit(s, info.text);
          } catch (e) {
            fail(s, e.message);
          }
        };
        r.start();
        monitor(s);
        startClock(s);
      } else {
        const Speech =
          window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Speech) {
          cancel();
          onType();
          onError(
            "Use the microphone on your keyboard to dictate in this browser.",
          );
          return;
        }
        const rec = (s.recognition = new Speech());
        rec.lang = language === "auto" ? "en-IN" : language;
        rec.continuous = true;
        rec.interimResults = true;
        rec.onstart = () => {
          if (mic.current === s) startClock(s);
        };
        rec.onresult = (e) => {
          if (mic.current !== s) return;
          s.unfinished = Array.from(e.results).some((r) => r.isFinal === false);
          s.text = Array.from(e.results)
            .map((r) => r[0].transcript)
            .join(" ")
            .trim();
          show(s.text);
        };
        rec.onerror = (e) =>
          fail(
            s,
            {
              "not-allowed":
                "Allow microphone access in browser settings or use Type instead.",
              network:
                "Browser speech is offline. Use keyboard dictation or Type instead.",
              "no-speech": "No speech detected. Tap to try again.",
            }[e.error] ||
              "Speech unavailable. Use keyboard dictation or type instead.",
          );
        rec.onend = () => submit(s, s.text);
        rec.start();
      }
    } catch {
      fail(
        s,
        "Could not start recording. Check microphone permission and your HTTPS connection.",
      );
    }
  }
  if (typing)
    return (
      <form
        className="textAnswer"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim()) {
            onAnswer(value.trim());
            write("");
          }
        }}
      >
        <textarea
          autoFocus
          aria-label="Your answer"
          maxLength={3000}
          placeholder="Your answer…"
          rows="3"
          value={value}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              e.currentTarget.form.requestSubmit();
            }
          }}
        />
        <button className="vButton" disabled={busy || !value.trim()}>
          {busy ? "Working…" : "Continue →"}
        </button>
      </form>
    );
  return (
    <div className="vRecorder">
      {mode === "recording" ? (
        <>
          <button
            className="vButton vLive"
            aria-label="Stop and use answer"
            onClick={stop}
          >
            <span className="vStop" />
            <span className="vWave" ref={wave} aria-hidden>
              {Array.from({ length: 46 }, (_, n) => (
                <i
                  key={n}
                  style={{
                    animation: cloud ? "none" : undefined,
                    height: cloud
                      ? "6%"
                      : 12 +
                        Math.abs(Math.sin(n * 0.38) * Math.cos(n * 0.52)) * 84 +
                        "%",
                    animationDelay: -(n % 13) * 0.13 + "s",
                  }}
                />
              ))}
            </span>
            <b>{elapsed(seconds)}</b>
          </button>
          <div className="vBetween">
            <span>Listening…</span>
            <button onClick={() => cancel()}>Cancel</button>
          </div>
          {partial && <p className="partial">{partial}</p>}
        </>
      ) : mode !== "idle" ? (
        <div className="vBetween">
          <span>
            {mode === "waiting" ? "Waiting for microphone…" : "Transcribing…"}
          </span>
          <button onClick={() => cancel()}>Cancel</button>
        </div>
      ) : (
        <button
          className="vButton"
          aria-label="Tap to answer"
          disabled={busy}
          onClick={record}
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden
          >
            <rect x="9" y="2" width="6" height="13" rx="3" />
            <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6" />
          </svg>
          {busy ? "Working…" : "Tap to answer"}
        </button>
      )}
    </div>
  );
}
