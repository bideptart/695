/* The "zip" tone: a short beep the moment a campaign call is auto-answered.
 *
 * With auto-answer on, a customer who picked up is simply on the line a
 * couple of seconds later, and nothing tells the agent so - established
 * dialers play a short tone into the agent's ear first, so "hello?" is not
 * the first thing either side hears. Generated here, not a file: nothing to
 * load, nothing to cache, nothing to fail.
 *
 * Browser-only; a call from anywhere without AudioContext is a no-op. */
export const ZIP_TONE_HZ = 880;
export const ZIP_TONE_MS = 150;

export const playZipTone = (): void => {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx: AudioContext = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = ZIP_TONE_HZ;
    /* A soft envelope: audible, never a shock in a headset. */
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + ZIP_TONE_MS / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + ZIP_TONE_MS / 1000 + 0.02);
    osc.onended = () => {
      void ctx.close().catch(() => undefined);
    };
  } catch {
    /* A tone that cannot play must never stop the answer. */
  }
};
