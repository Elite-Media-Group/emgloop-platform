"use client";
import { createPortal } from "react-dom";
import type { Call } from "@twilio/voice-sdk";
import { useEffect, useRef, useState } from "react";
type Config = { langs: string[]; processLocally: true };
type Recognition = {
  lang: string;
  processLocally: boolean;
  continuous: boolean;
  start: (track: MediaStreamTrack) => void;
  abort: () => void;
  onerror: () => void;
  onend: () => void;
  onresult: (event: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void;
};
type Engine = {
  new (): Recognition;
  available: (options: Config) => Promise<string>;
  install: (options: Config) => Promise<boolean>;
};
export default function Captions({
  phonePanel,
  onCaller,
  onRevoke,
  call,
  ended,
  started,
}: {
  phonePanel: HTMLDivElement | null;
  onCaller: (s: string) => void;
  onRevoke: () => void;
  call?: Call;
  ended: boolean;
  started: number;
}) {
  const [consent, allow] = useState(false),
    [text, write] = useState(""),
    [msg, set] = useState("English · on-device only. No audio recording."),
    [busy, run] = useState(false);
  const stop = useRef<((why: string) => void) | null>(null);
  useEffect(() => {
    if (ended) stop.current?.("Call ended. Review the text before saving.");
  }, [ended]);
  useEffect(() => () => stop.current?.(""), []);
  async function begin() {
    if (!call || ended || !consent || stop.current) return;
    const engines: Recognition[] = [];
    let closed = false;
    function finish(why: string) {
      if (closed) return;
      closed = true;
      stop.current = null;
      for (const e of engines)
        try {
          e.abort();
        } catch {}
      if (why) {
        set(why);
        run(false);
      }
    }
    stop.current = finish;
    run(true);
    try {
      const w = window as unknown as {
        SpeechRecognition?: Engine;
        webkitSpeechRecognition?: Engine;
      };
      const R = w.SpeechRecognition || w.webkitSpeechRecognition;
      if (!R?.available || !("processLocally" in R.prototype))
        return finish(
          "Local transcription unavailable in this browser. Take notes instead.",
        );
      const config: Config = { langs: ["en-US"], processLocally: true };
      const state = await R.available(config);
      if (closed) return;
      if (state === "downloadable" || state === "downloading") {
        set("Preparing the English language pack…");
        if (!(await R.install(config)))
          return finish("English language pack unavailable. Use notes.");
      } else if (state !== "available")
        return finish("Local speech recognition unavailable. Use notes.");
      if (closed) return;
      for (const [speaker, stream] of [
        ["Caller", call.getRemoteStream()],
        ["Agent", call.getLocalStream()],
      ] as const) {
        const track = stream?.getAudioTracks()[0];
        if (!track || track.readyState !== "live")
          return finish("Waiting for both audio streams. Try again.");
        const rec = new R();
        engines.push(rec);
        rec.lang = "en-US";
        rec.processLocally = true;
        rec.continuous = true;
        if (!rec.processLocally)
          return finish("Local mode unavailable. Use notes.");
        rec.onerror = () =>
          finish(
            "Speech recognition interrupted. Review captured lines and use notes or restart.",
          );
        rec.onend = () => finish("Transcription stopped. Restart if needed.");
        rec.onresult = (ev) => {
          if (closed) return;
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const line = ev.results[i];
            if (line?.isFinal) {
              const seconds = Math.floor((Date.now() - started) / 1000);
              const entry =
                speaker +
                " · " +
                Math.floor(seconds / 60) +
                ":" +
                String(seconds % 60).padStart(2, "0") +
                "  " +
                line[0].transcript;
              if (speaker === "Caller") onCaller(line[0].transcript);
              write((t) => (t ? t + "\n" + entry : entry));
            }
          }
        };
        rec.start(track);
      }
      set("Listening on this device · check speaker labels and wording.");
    } catch {
      finish("Could not start local transcription. Use notes or try again.");
    }
  }
  const controls = (
    <div className="cc-phone-transcription">
      <div>
        <strong>Transcription</strong>
        <small role="status">{msg}</small>
      </div>
      <label className="row">
        <input
          type="checkbox"

          value="yes"
          checked={consent}
          onChange={(e) => {
            allow(e.target.checked);
            if (!e.target.checked) onRevoke();
            if (!e.target.checked)
              stop.current?.("Stopped. Transcript excluded.");
          }}
        />
        All participants agreed to transcription and local intake assistance
      </label>
      <button
        className={busy ? "" : "primary"}
        type="button"
        disabled={!consent || !call}
        onClick={() => (busy ? stop.current?.("Paused.") : begin())}
      >
        {busy ? "Stop transcription" : "Start local transcription"}
      </button>
    </div>
  );
  return (
    <>
      {!ended && (phonePanel ? createPortal(controls, phonePanel) : controls)}
      {(text || ended) && (
        <div className="cc-captions">
          <h2>Transcript</h2>
          {ended && <small role="status">{msg}</small>}
          {ended && consent && (
            <input type="hidden" name="consent" value="yes" />
          )}
          {text && (
            <>
              <textarea
                aria-label="Review transcript"
                rows={7}
                value={text}
                onChange={(e) => write(e.target.value)}
                name={undefined}
              />
              {ended && consent && (
                <label className="row">
                  <input type="checkbox" name="include" value="yes" />
                  Include reviewed transcript in CRM
                </label>
              )}
              <input type="hidden" name="draft" value={text} />
            </>
          )}
        </div>
      )}
    </>
  );
}
