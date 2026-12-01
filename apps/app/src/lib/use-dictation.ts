import AsyncStorage from "@react-native-async-storage/async-storage";
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from "expo-speech-recognition";
import * as React from "react";
import { api, ApiError } from "./api";
import type { Draft, Section } from "./recipe-draft";
import type { Tag } from "./tags";
import { PhraseGatherer } from "./phrase-gatherer";
import { applyVoiceForm, fromVoiceSection, toVoiceForm, toVoiceSection } from "./voice-draft";

// "Dictate" on the recipe form (it was called "Talk it through"). iOS speech recognition listens
// continuously (Apple's servers when online: on-device misheard more, e.g.
// "legumes" as "lagoons"). It cuts speech into utterances at short pauses, so
// the hook gathers them until the cook has paused for PAUSE_MS and sends that
// as one phrase, with the form so far, to the server; the answer fills the
// form. Restarting the recognizer per phrase clipped words ("it yields 4 to 6
// servings" arrived as "No"). The mic stays on across Basics, Ingredients and
// Steps until the cook pauses it, says "that's it", or starts typing.

const PAUSE_MS = 1500;
const TOAST_MS = 2600;

export const HINTS: Record<Section, string> = {
  Basics: "Start with the name, like “Grandma's biscuits, a bread, makes a dozen.”",
  Ingredients: "Say them one after another, like “two cups flour, a tablespoon of baking powder.”",
  Steps: "Say each step. “Next step” starts the next one.",
};

/** When the tab already has content (editing, or an imported recipe): say what to change. */
export const FIX_HINTS: Record<Section, string> = {
  Basics: "Say what to change, like “it makes two dozen” or “add the Christmas tag.”",
  Ingredients: "Say what to fix, like “make it three cups of flour” or “add a pinch of salt.”",
  Steps: "Say what to fix, like “bake it for 25 minutes” or “add a step: let it cool.”",
};

function hasContent(draft: Draft, section: Section) {
  if (section === "Basics") return !!draft.title.trim();
  if (section === "Ingredients") return draft.ingredients.some((i) => i.name.trim());
  return draft.steps.some((st) => st.text.trim());
}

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

export function useDictation({ token, draft, setDraft, tags, section, setSection, onChanged }: Options) {
  const [listening, setListening] = React.useState(false);
  const [interim, setInterim] = React.useState("");
  const [status, setStatus] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  // What each answer did ("Added 2 tags"), shown as toasts for TOAST_MS.
  const [toasts, setToasts] = React.useState<{ id: number; text: string; leaving?: boolean }[]>([]);
  const toastId = React.useRef(0);
  const toast = React.useCallback((text: string) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-2), { id, text }]);
    // Fade out, then remove.
    setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, leaving: true } : x))), TOAST_MS);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), TOAST_MS + 300);
  }, []);

  // The latest values, for callbacks that outlive a render.
  const latest = React.useRef({ token, draft, tags, section, setDraft, setSection, onChanged });
  React.useEffect(() => {
    latest.current = { token, draft, tags, section, setDraft, setSection, onChanged };
  });
  const want = React.useRef(false);
  const queue = React.useRef<string[]>([]);
  // What was heard and not sent yet, and the timer that sends it on a pause.
  const gatherer = React.useRef(new PhraseGatherer());
  const flushTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const working = React.useRef(false);

  const begin = React.useCallback(() => {
    const names = latest.current.tags.map((t) => t.name);
    ExpoSpeechRecognitionModule.start({
      lang: "en-US",
      interimResults: true,
      continuous: true,
      addsPunctuation: true,
      iosTaskHint: "dictation",
      contextualStrings: ["next step", "that's it", "go back to", ...names].slice(0, 100),
      requiresOnDeviceRecognition: false,
    });
  }, []);

  const stop = React.useCallback((message: string | null = null) => {
    want.current = false;
    if (flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current = null;
    gatherer.current.reset();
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
        if (!t) return stop("Sign in to dictate a recipe.");
        try {
          const result = await api.voice(t, { phrase, section: toVoiceSection(s), form: toVoiceForm(d, tg) });
          // Apply to the newest draft and keep it in the ref right away: the
          // next queued phrase is sent before React re-renders, and sending
          // the older form made later answers undo earlier ones.
          const applied = applyVoiceForm(latest.current.draft, result.form, latest.current.tags);
          latest.current.draft = applied.draft;
          latest.current.setDraft(() => applied.draft);
          latest.current.onChanged?.(applied.changed);
          latest.current.section = fromVoiceSection(result.section);
          latest.current.setSection(latest.current.section);
          if (result.command !== "done") toast(result.heard);
          if (result.command === "done") {
            queue.current = [];
            toast("All done. Check it over, then Save.");
            return stop(null);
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
  }, [stop, toast]);

  const flush = React.useCallback(() => {
    if (flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current = null;
    const text = gatherer.current.take();
    setInterim("");
    if (!text) return;
    queue.current.push(text);
    void pump();
  }, [pump]);

  useSpeechRecognitionEvent("result", (event) => {
    const text = event.results[0]?.transcript?.trim() ?? "";
    setInterim(gatherer.current.result(text, event.isFinal));
    // Send once the cook pauses, whether or not iOS has called it final.
    if (flushTimer.current) clearTimeout(flushTimer.current);
    flushTimer.current = setTimeout(flush, PAUSE_MS);
  });
  // Recognition ends on a time limit or error: send what was heard, and start again.
  useSpeechRecognitionEvent("end", () => {
    flush();
    gatherer.current.reset();
    if (want.current) setTimeout(() => want.current && begin(), 120);
  });
  useSpeechRecognitionEvent("error", (event) => {
    if (event.error === "no-speech" || event.error === "speech-timeout" || event.error === "aborted") return;
    if (event.error === "interrupted") return stop("Paused for a call or alarm. Tap the mic to keep going.");
    stop(event.error === "not-allowed" ? "Allow the microphone and speech recognition in Settings to dictate a recipe." : "The mic stopped. Tap it to keep going.");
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
      if (!permission.granted) return stop("Allow the microphone and speech recognition in Settings to dictate a recipe.");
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
    pause: () => {
      // Send what was already heard before the mic stops.
      flush();
      stop(null);
    },
    /** Why the mic stopped, shown above the Dictate button. */
    message: listening ? null : status,
    /** What each answer did, newest last. */
    toasts,
    /** What to show in the voice bar now. */
    transcript: interim ? `“…${interim}”` : busy ? "Filling it in…" : (hasContent(draft, section) ? FIX_HINTS : HINTS)[section],
  };
}

const INTRO_KEY = "hfc.dictate-intro-seen";

/**
 * Whether to show the one-time "You talk, it types" card. Hidden until
 * storage answers, so it never flashes for someone who has seen it.
 */
export function useDictateIntro() {
  const [show, setShow] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    AsyncStorage.getItem(INTRO_KEY)
      .then((v) => live && setShow(v == null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const dismiss = React.useCallback(() => {
    setShow(false);
    void AsyncStorage.setItem(INTRO_KEY, "1").catch(() => {});
  }, []);
  return { show, dismiss };
}
