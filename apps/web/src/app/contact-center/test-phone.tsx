"use client";
import { useState, useEffect, useRef } from "react";
import type { Device, Call } from "@twilio/voice-sdk";
import { usPhone } from "./outbound";
import {
  startCallback,
  registerTestPhone,
  ringingSource,
} from "./voice-actions";
import type { Session } from "./agent-desk";
import type { Item } from "./domain";
const digits = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
export default function TestPhone({
  onStatus,
  target,
  panelRef,
  items,
  open,
  begin,
  finish,
  wrapping,
  visible,
  available,
}: {
  onStatus?: (s: string) => void;
  target?: Item;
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
  const requested = useRef<{ result: Promise<string>; item: Item } | null>(
    null,
  );
  const [out, setOut] = useState<Item>();
  const [pending, setPending] = useState(false);
  async function dial(x: Item) {
    if (
      call.current ||
      blocked.current ||
      requested.current ||
      state !== "Ready" ||
      !available ||
      !confirm(
        "Call " +
          x.name +
          " at " +
          x.phone +
          " from the Loop test line? Carrier fees apply. Confirm permission to call.",
      )
    )
      return;
    setPending(true);
    note("Connecting your browser. Confirm Dial cell when prompted.");
    const request = {
      item: x,
      result: startCallback(x.id, x.revision)
        .then((r) => {
          if (r.sid) return r.sid;
          note(r.error || "Call unavailable.");
          return "";
        })
        .catch(() => {
          note("Unable to start the call.");
          return "";
        }),
    };
    requested.current = request;
    const sid = await request.result;
    function reset() {
      if (requested.current === request) {
        requested.current = null;
        setPending(false);
        if (sid) note("Agent connection expired. The cell was not dialed.");
      }
    }
    if (!sid) reset();
    else window.setTimeout(reset, 23000);
  }
  const blocked = useRef(false);
  useEffect(() => {
    blocked.current = wrapping;
  }, [wrapping]);
  function cleanup() {
    version.current++;
    const old = device.current;
    device.current = null;
    call.current = null;
    requested.current = null;
    setPending(false);
    setOut(undefined);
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
        const req = requested.current;
        let outbound: Item | undefined;
        setOut(undefined);
        setOrigin(null);
        void ringingSource(incoming.parameters.CallSid || "")
          .then((x) => {
            if (call.current === incoming) setOrigin(x);
          })
          .catch(() => {});
        from(incoming.parameters.From || "Unknown caller");
        if (req) {
          set("Checking");
          void req.result.then((sid) => {
            if (call.current !== incoming) return;
            if (
              sid &&
              sid === incoming.parameters.CallSid &&
              requested.current === req
            ) {
              outbound = req.item;
              setOut(outbound);
              from(outbound.phone);
              requested.current = null;
              setPending(false);
            } else if (
              digits(incoming.parameters.From || "") === "4433028681"
            ) {
              incoming.reject();
              return;
            }
            set("Ringing");
          });
        } else if (digits(incoming.parameters.From || "") === "4433028681") {
          incoming.reject();
          call.current = null;
          from("");
          set("Ready");
          note("Unrecognized callback declined.");
          return;
        } else set("Ringing");
        note("");
        let accepted = false;
        function end() {
          if (call.current !== incoming) return;
          call.current = null;
          setOut(undefined);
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
              outbound: outbound?.id,
              caller:
                outbound?.phone || incoming.parameters.From || "Unknown caller",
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
  useEffect(() => {
    onStatus?.(wrapping ? "Wrap-up" : state);
  }, [state, wrapping, onStatus]);
  const matches = digits(caller)
    ? items.filter((i) => digits(i.phone) === digits(caller))
    : [];
  const match = matches.length === 1 ? matches[0] : undefined;
  // Keep the device registered as the agent navigates. Only interrupt a different page for a live call.
  if (
    !visible &&
    !target &&
    !pending &&
    !["Checking", "Ringing", "Answering", "Connected"].includes(state)
  )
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
      {target && state === "Ready" && (
        <div className="row">
          <button
            className="primary"
            disabled={pending || !available || !usPhone(target.phone)}
            onClick={() => dial(target)}
          >
            Call contact
          </button>
          <small>
            {usPhone(target.phone) || "Valid US number required"} · Approved
            test cells only
          </small>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {caller && (
        <p>
          <strong>
            {out
              ? "Outbound · " + out.name
              : origin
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
              {out ? "Dial cell" : "Answer"}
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
