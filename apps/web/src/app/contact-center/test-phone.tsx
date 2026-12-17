"use client";
import { useState, useEffect, useRef } from "react";
import type { Device, Call } from "@twilio/voice-sdk";
import { registerTestPhone, ringingSource } from "./voice-actions";
import type { Session } from "./agent-desk";
import type { Item } from "./domain";
const digits = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
export default function TestPhone({
  panelRef,
  items,
  open,
  begin,
  finish,
  wrapping,
  visible,
  available,
}: {
  panelRef: (node: HTMLDivElement | null) => void;
  items: Item[];
  begin: (s: Session) => void;
  finish: () => void;
  wrapping: boolean;
  open: (x: Item) => void;
  visible: boolean;
  available: boolean;
}) {
  const [origin, setOrigin] = useState<import("./sources").Attribution | null>(
    null,
  );
  const [state, set] = useState("Offline"),
    [caller, from] = useState(""),
    [muted, mute] = useState(false),
    [message, note] = useState("");
  const call = useRef<Call | null>(null),
    device = useRef<Device | null>(null),
    version = useRef(0);
  const blocked = useRef(false);
  useEffect(() => {
    blocked.current = wrapping;
  }, [wrapping]);
  function cleanup() {
    version.current++;
    const old = device.current;
    device.current = null;
    call.current = null;
    old?.destroy();
  }
  function stop(reason = "") {
    if (call.current) finish();
    cleanup();
    set("Offline");
    from("");
    mute(false);
    note(reason);
  }
  useEffect(() => () => cleanup(), []);
  useEffect(() => {
    if (!available && !call.current) stop();
  }, [available]);
  async function connect() {
    if (!available || device.current) return;
    const attempt = ++version.current;
    set("Connecting");
    note("");
    const error = () => {
      if (attempt === version.current)
        stop(
          "Phone disconnected. Check the microphone and connection, then reconnect.",
        );
    };
    try {
      const token = await registerTestPhone();
      if (attempt !== version.current) return;
      if (!token) {
        stop(
          "Pilot access unavailable. Ask EMG to check the test configuration.",
        );
        return;
      }
      const { Device } = await import("@twilio/voice-sdk");
      if (attempt !== version.current) return;
      const phone = (device.current = new Device(token, {
        tokenRefreshMs: 60000,
      }));
      phone.on("error", error);
      phone.on("registered", () => {
        if (device.current === phone && !call.current) set("Ready");
      });
      phone.on("unregistered", () => {
        if (device.current === phone && !call.current) error();
      });
      phone.on("tokenWillExpire", async () => {
        try {
          const refresh = await registerTestPhone();
          if (device.current !== phone) return;
          if (refresh) phone.updateToken(refresh);
          else error();
        } catch {
          error();
        }
      });
      phone.on("incoming", (incoming: Call) => {
        if (device.current !== phone || call.current || blocked.current) {
          incoming.ignore();
          return;
        }
        call.current = incoming;
        setOrigin(null);
        void ringingSource(incoming.parameters.CallSid || "")
          .then((x) => {
            if (call.current === incoming) setOrigin(x);
          })
          .catch(() => {});
        from(incoming.parameters.From || "Unknown caller");
        set("Ringing");
        note("");
        let accepted = false;
        function end() {
          if (call.current !== incoming) return;
          call.current = null;
          from("");
          mute(false);
          set("Ready");
          if (accepted) {
            blocked.current = true;
            finish();
          } else note("Call ended before answer.");
        }
        incoming.on("accept", () => {
          if (call.current === incoming && !accepted) {
            accepted = true;
            set("Connected");
            begin({
              caller: incoming.parameters.From || "Unknown caller",
              started: Date.now(),
              call: incoming,
              key: incoming.parameters.CallSid || crypto.randomUUID(),
            });
          }
        });
        incoming.on("disconnect", end);
        incoming.on("cancel", end);
        incoming.on("reject", end);
        incoming.on("error", error);
      });
      await phone.register();
    } catch {
      error();
    }
  }
  useEffect(() => {
    if (!available && state === "Ready") stop();
  }, [available, state]);
  const matches = digits(caller)
    ? items.filter((i) => digits(i.phone) === digits(caller))
    : [];
  const match = matches.length === 1 ? matches[0] : undefined;
  // Keep the device registered as the agent navigates. Only interrupt a different page for a live call.
  if (!visible && !["Ringing", "Answering", "Connected"].includes(state))
    return null;
  return (
    <section className={caller ? "cc-answer-controls" : ""}>
      <div className="spread">
        <h2>
          {wrapping ? "After-call work · new calls paused" : "Agent phone"}
        </h2>
        <span role="status" className="pill">
          {wrapping ? "Wrap-up" : state}
        </span>
      </div>
      {state === "Offline" && (
        <p>
          {available
            ? "Connect to receive test calls on this device. Keep this tab open."
            : "Set your status to Available to receive test calls."}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {caller && (
        <p>
          <strong>
            {origin
              ? [origin.source, origin.firm_code, origin.campaign].join(" · ")
              : "Source pending"}
          </strong>
          <br />
          <b>{match?.name || "Incoming test call"}</b> · {caller}{" "}
          {match?.dnc ? " · Do not contact" : ""}
        </p>
      )}
      <div className="row">
        {state === "Offline" && (
          <button className="primary" disabled={!available} onClick={connect}>
            Connect phone
          </button>
        )}
        {state === "Ringing" && (
          <>
            <button
              className="primary"
              onClick={() => {
                call.current?.accept();
                set("Answering");
              }}
            >
              Answer
            </button>
            <button onClick={() => call.current?.reject()}>Decline</button>
          </>
        )}
        {state === "Connected" && (
          <button
            onClick={() => {
              call.current?.mute(!muted);
              mute(!muted);
            }}
          >
            {muted ? "Unmute" : "Mute"}
          </button>
        )}
        {["Connected", "Answering"].includes(state) && (
          <button onClick={() => call.current?.disconnect()}>Hang up</button>
        )}
        {match && <button onClick={() => open(match)}>Open contact</button>}
        {["Connecting", "Ready"].includes(state) && (
          <button onClick={() => stop()}>Disconnect phone</button>
        )}
      </div>
      {state === "Connected" && <div ref={panelRef} />}
    </section>
  );
}
