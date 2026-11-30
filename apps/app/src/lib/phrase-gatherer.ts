// Turns iOS's continuous speech results into phrases to send. In continuous
// mode iOS may send a growing interim transcript for a long time and a final
// result only now and then (or only when listening stops). After a final, the
// next transcript is sometimes just the new speech and sometimes everything
// heard since the mic started (cumulative). So the hook sends on a pause, not
// on a final: whatever words were heard since the last send. The count of sent
// words is kept for the whole listening session, so a cumulative transcript
// never sends old words again.

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const norm = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");

/** True when `text` starts with (nearly) all of `before`, i.e. it repeats it. */
function repeats(before: string[], text: string[]): boolean {
  if (!before.length || text.length < before.length) return false;
  let same = 0;
  before.forEach((w, i) => {
    if (norm(w) === norm(text[i] ?? "")) same++;
  });
  // iOS revises a word now and then ("two" to "2"), so allow a few changes.
  return same / before.length >= 0.75;
}

export class PhraseGatherer {
  /** Final results so far this session. */
  private finals: string[] = [];
  /** The latest interim result, without any repeat of the finals. */
  private interim: string[] = [];
  /** How many words of finals + interim were already sent. */
  private sent = 0;

  private heard() {
    return [...this.finals, ...this.interim];
  }

  /** Takes a result and returns the unsent words, to show while listening. */
  result(text: string, isFinal: boolean): string {
    const w = words(text);
    const cumulative = repeats(this.finals, w);
    if (isFinal) {
      this.finals = cumulative ? w : [...this.finals, ...w];
      this.interim = [];
    } else {
      this.interim = cumulative ? w.slice(this.finals.length) : w;
    }
    return this.unsent();
  }

  unsent(): string {
    return this.heard().slice(this.sent).join(" ");
  }

  /** The words heard since the last take, or null when there are none. */
  take(): string | null {
    const all = this.heard();
    const fresh = all.slice(this.sent).join(" ");
    this.sent = Math.max(this.sent, all.length);
    return fresh || null;
  }

  /** The mic stopped: the next session starts from nothing. */
  reset() {
    this.finals = [];
    this.interim = [];
    this.sent = 0;
  }
}
