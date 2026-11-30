import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import * as React from "react";
import { api, ApiError } from "./api";
import type { Draft, Section } from "./recipe-draft";
import type { Tag } from "./tags";
import { applyVoiceForm, fromVoiceSection, toVoiceForm, toVoiceSection } from "./voice-draft";

// "Talk it through" on the recipe form. iOS speech recognition hears one
// phrase at a time (on the device when it can); each finished phrase goes to
// the server with the form so far, and the answer fills the form. The mic
// stays on across Basics, Ingredients and Steps until the cook pauses it,
// says "that's it", or starts typing.

export const HINTS: Record<Section, string> = {
  Basics: "Just talk. Try “Grandma's biscuits, a bread, makes a dozen.”",
  Ingredients: "Say them one after another, like “two cups flour, a tablespoon of baking powder.”",
  Steps: "Say each step. “Next step” starts the next one.",
};

type Options = {
  token: string | null;
  draft: Draft;
  setDraft: (update: (d: Draft) => Draft) => void;
  tags: readonly Tag[];
  section: Section;
  setSection: (s: Section) => void;
  /** Keys of fields and rows the last phrase changed, to flash them. */
  onChanged?: (keys: Set<string>) => void;
};

export function useTalkItThrough({ token, draft, setDraft, tags, section, setSection, onChanged }: Options) {
  const [listening, setListening] = React.useState(false);
  const [interim, setInterim] = React.useState("");
  const [status, setStatus] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  // The latest values, for callbacks that outlive a render.
  const latest = React.useRef({ token, draft, tags, section, setDraft, setSection, onChanged });
  React.useEffect(() => {
    latest.current = { token, draft, tags, section, setDraft, setSection, onChanged };
  });
  const want = React.useRef(false);
  const onDevice = React.useRef(true);
  const queue = React.useRef<string[]>([]);
  const working = React.useRef(false);

  const begin = React.useCallback(() => {
    const names = latest.current.tags.map((t) => t.name);
    ExpoSpeechRecognitionModule.start({
      lang: "en-US",
      interimResults: true,
      continuous: false,
      addsPunctuation: true,
      iosTaskHint: "dictation",
      contextualStrings: ["next step", "that's it", "go back to", ...names].slice(0, 100),
      requiresOnDeviceRecognition: onDevice.current && ExpoSpeechRecognitionModule.supportsOnDeviceRecognition(),
    });
  }, []);

  const stop = React.useCallback((message: string | null = null) => {
    want.current = false;
    setListening(false);
    setInterim("");
    setStatus(message);
    try {
      ExpoSpeechRecognitionModule.stop();
    } catch {
      // Not running.
    }
  }, []);

  const pump = React.useCallback(async () => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try {
      while (queue.current.length) {
        const phrase = queue.current.shift()!;
        const { token: t, draft: d, tags: tg, section: s } = latest.current;
        if (!t) return stop("Sign in to talk a recipe through.");
        try {
          const result = await api.voice(t, { phrase, section: toVoiceSection(s), form: toVoiceForm(d, tg) });
          let changed = new Set<string>();
          latest.current.setDraft((current) => {
            const applied = applyVoiceForm(current, result.form, latest.current.tags);
            changed = applied.changed;
            return applied.draft;
          });
          latest.current.onChanged?.(changed);
          latest.current.setSection(fromVoiceSection(result.section));
          setStatus(result.heard);
          if (result.command === "done") {
            queue.current = [];
            return stop("All done. Check it over, then Save.");
          }
        } catch (e) {
          queue.current = [];
          const offline = e instanceof ApiError && e.status === 0;
          return stop(offline ? "You're offline. You can keep typing." : "Voice isn't working right now. You can keep typing.");
        }
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  }, [stop]);

  useSpeechRecognitionEvent("result", (event) => {
    const text = event.results[0]?.transcript?.trim() ?? "";
    setInterim(text);
    if (event.isFinal && text) {
      setInterim("");
      queue.current.push(text);
      void pump();
    }
  });
  // One phrase per recognition: start the next as soon as this one ends.
  useSpeechRecognitionEvent("end", () => {
    if (want.current) setTimeout(() => want.current && begin(), 120);
  });
  useSpeechRecognitionEvent("error", (event) => {
    if (event.error === "no-speech" || event.error === "speech-timeout" || event.error === "aborted") return;
    if (event.error === "not-allowed" && onDevice.current) {
      // On-device recognition isn't installed for this language: use Apple's servers.
      onDevice.current = false;
      return;
    }
    if (event.error === "interrupted") return stop("Paused for a call or alarm. Tap the mic to keep going.");
    stop(event.error === "not-allowed" ? "Allow the microphone and speech recognition in Settings to talk a recipe through." : "The mic stopped. Tap it to keep going.");
  });

  React.useEffect(
    () => () => {
      want.current = false;
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {
        // Not running.
      }
    },
    [],
  );

  const start = React.useCallback(async () => {
    setStatus(null);
    try {
      const permission = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!permission.granted) return stop("Allow the microphone and speech recognition in Settings to talk a recipe through.");
      if (!ExpoSpeechRecognitionModule.isRecognitionAvailable()) return stop("Speech recognition isn't available on this device.");
    } catch {
      return stop("Speech recognition isn't available here.");
    }
    want.current = true;
    setListening(true);
    begin();
  }, [begin, stop]);

  return {
    listening,
    busy,
    start,
    pause: () => stop(null),
    /** Why the mic stopped, shown by the Talk it through button. */
    message: listening ? null : status,
    /** What to show in the voice bar now. */
    transcript: interim ? `“…${interim}”` : busy ? "Filling it in…" : (status ?? HINTS[section]),
  };
}
