import * as React from "react";
import type { Timer } from "./timers";

// Browsers can't schedule a notification for later, so while the page is open
// it watches the timers and, when one ends: chimes, shows a system
// notification (if allowed; it reaches the lock screen on an installed iPhone
// web app and the desktop's notification center), and flashes the tab title.
// A closed tab can't ring: the cook-mode screen says so.

let audio: AudioContext | null = null;

function chime() {
  try {
    audio ??= new AudioContext();
    const ctx = audio;
    void ctx.resume();
    // Three soft two-note chimes, like a kitchen timer.
    for (let i = 0; i < 3; i++) {
      for (const [offset, freq] of [
        [0, 880],
        [0.18, 1320],
      ] as const) {
        const t = ctx.currentTime + i * 0.9 + offset;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.65);
      }
    }
  } catch {
    // No audio (autoplay blocked before any tap): the notification still shows.
  }
}

/** Ask for notification permission. Call from a tap (starting a timer), as browsers require. */
export function askToNotify() {
  try {
    // Unlock audio during the tap, so the chime can play later.
    audio ??= new AudioContext();
    void audio.resume();
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
  } catch {
    // Not supported.
  }
}

function notify(t: Timer) {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const n = new Notification(`${t.label} is done`, { body: t.recipeTitle ?? "Timer", tag: t.id, requireInteraction: true });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // iOS Safari outside a home-screen web app has no Notification constructor.
  }
}

function flashTitle(label: string) {
  const original = document.title;
  let on = false;
  const id = setInterval(() => {
    on = !on;
    document.title = on ? `⏰ ${label} is done` : original;
  }, 1000);
  const stop = () => {
    clearInterval(id);
    document.title = original;
    window.removeEventListener("focus", stop);
    document.removeEventListener("pointerdown", stop);
  };
  window.addEventListener("focus", stop);
  document.addEventListener("pointerdown", stop);
  setTimeout(stop, 60_000);
}

/** Rings each running timer once when it reaches zero. */
export function useWebTimerAlarm(timers: Timer[]) {
  const rung = React.useRef(new Set<string>());
  React.useEffect(() => {
    const running = timers.filter((t) => t.endsAt !== null);
    if (!running.length) return;
    const check = () => {
      const now = Date.now();
      for (const t of running) {
        const key = `${t.id}:${t.endsAt}`;
        if (t.endsAt! <= now && !rung.current.has(key)) {
          rung.current.add(key);
          // A timer that ended long ago (the tab was closed) doesn't ring on reopening.
          if (now - t.endsAt! < 60_000) {
            chime();
            notify(t);
            flashTitle(t.label);
          }
        }
      }
    };
    check();
    const id = setInterval(check, 500);
    return () => clearInterval(id);
  }, [timers]);
}
