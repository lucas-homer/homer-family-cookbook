import type { Timer } from "./timers";

// Native apps get scheduled notifications (timers.tsx); the web's alarm is in web-alarm.web.ts.
export function useWebTimerAlarm(_timers: Timer[]) {}
export function askToNotify() {}
