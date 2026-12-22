/**
 * Gonzi's sentences, spoken in order as they arrive. Each one's voice is asked
 * for at once, so the next is usually ready when the one before it ends.
 */
export function sentenceVoice<T = Blob>(fetchWav: (text: string) => Promise<T | null>, play: (wav: T) => Promise<void>) {
  let chain: Promise<void> = Promise.resolve();
  let stopped = false;
  let said = 0;
  return {
    say(text: string): void {
      if (stopped || !text.trim()) return;
      said += 1;
      const wav = fetchWav(text).catch(() => null);
      chain = chain.then(async () => {
        const blob = await wav;
        if (!stopped && blob) await play(blob).catch(() => undefined);
      });
    },
    /** How many sentences have been handed over. */
    count: () => said,
    /** Settles once everything said so far has been spoken. */
    done: () => chain,
    stop(): void {
      stopped = true;
    },
  };
}

export type SentenceVoice<T = Blob> = ReturnType<typeof sentenceVoice<T>>;
