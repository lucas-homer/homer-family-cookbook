// Turns iOS's continuous speech results into phrases to send. In continuous
// mode iOS may send a growing interim transcript for a long time and a final
// result only now and then (or only when listening stops), and after a final
// the interim covers just the new speech. So the hook sends on a pause, not on
// a final: whatever words were heard since the last send.

const words = (s: string) => s.split(/\s+/).filter(Boolean);

export class PhraseGatherer {
  /** Final results not yet cleared. */
  private finals = "";
  /** The latest interim result (the speech since the last final). */
  private interim = "";
  /** How many words of finals + interim were already sent. */
  private sent = 0;

  private heard() {
    return words(`${this.finals} ${this.interim}`);
  }

  /** Takes a result and returns the unsent words, to show while listening. */
  result(text: string, isFinal: boolean): string {
    if (isFinal) {
      this.finals = `${this.finals} ${text}`.trim();
      this.interim = "";
    } else {
      this.interim = text.trim();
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
    this.sent = all.length;
    // Nothing is mid-utterance: start counting afresh.
    if (!this.interim) this.reset();
    return fresh || null;
  }

  reset() {
    this.finals = "";
    this.interim = "";
    this.sent = 0;
  }
}
