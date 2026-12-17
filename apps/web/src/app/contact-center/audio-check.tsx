"use client";
import { useEffect, useState, useRef } from "react";
export default function AudioCheck() {
  const [message, set] = useState(
    "Listen for a short tone, then speak to check your input level. No audio is saved or sent.",
  );
  const [busy, run] = useState(false);
  const meter = useRef<HTMLMeterElement>(null);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  async function check(mic: boolean) {
    if (cleanup.current) return;
    let stream: MediaStream | undefined,
      context: AudioContext | undefined,
      frame = 0,
      timeout = 0,
      done = false;
    function stop() {
      done = true;
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      stream?.getTracks().forEach((t) => t.stop());
      void context?.close();
      cleanup.current = null;
    }
    function finish(text: string) {
      if (done) return;
      stop();
      set(text);
      run(false);
      if (meter.current) meter.current.value = 0;
    }
    cleanup.current = stop;
    run(true);
    try {
      const ctx = (context = new AudioContext());
      await ctx.resume();
      if (done) return;
      if (!mic) {
        set("Playing a short test tone…");
        const tone = ctx.createOscillator(),
          gain = ctx.createGain();
        gain.gain.value = 0.045;
        tone.connect(gain).connect(ctx.destination);
        tone.onended = () =>
          finish(
            "Heard the tone? Your selected speaker is working. Otherwise check the output device and volume.",
          );
        tone.start();
        tone.stop(ctx.currentTime + 0.5);
        return;
      }
      set("Allow microphone access to begin.");
      timeout = window.setTimeout(
        () => finish("Microphone request timed out. Check site permissions."),
        30000,
      );
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: false,
      });
      if (done) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      clearTimeout(timeout);
      set("Speak for five seconds. Watch the level move.");
      const analyser = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buffer = new Uint8Array(analyser.fftSize);
      let peak = 0;
      function tick() {
        if (done) return;
        analyser.getByteTimeDomainData(buffer);
        let power = 0;
        for (const x of buffer) power += (x - 128) ** 2;
        const level = Math.sqrt(power / buffer.length);
        peak = Math.max(peak, level);
        if (meter.current) meter.current.value = Math.min(100, level * 6);
        frame = requestAnimationFrame(tick);
      }
      tick();
      timeout = window.setTimeout(
        () =>
          finish(
            peak > 2
              ? "Input detected. Microphone released."
              : "Very little sound detected. Check mute and the selected microphone.",
          ),
        5000,
      );
    } catch {
      finish(
        mic
          ? "Microphone unavailable. Check browser permission and your input device."
          : "Unable to play the tone. Check your browser audio settings.",
      );
    }
  }
  return (
    <section>
      <h2>Headset check</h2>
      <p role="status">{message}</p>
      <div className="row">
        <button disabled={busy} onClick={() => check(false)}>
          Test speaker
        </button>
        <button disabled={busy} onClick={() => check(true)}>
          Test microphone
        </button>
        <meter
          min="0"
          max="100"
          ref={meter}
          aria-label="Microphone level"
          style={{ width: 160 }}
        />
      </div>
    </section>
  );
}
