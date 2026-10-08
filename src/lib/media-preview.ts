import { useEffect, useState } from 'react';

/* Live input level (0..1) of a MediaStream, from a Web Audio analyser. */
export const useStreamLevel = (stream: MediaStream | null | undefined, enabled: boolean) => {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!enabled || !stream || !stream.getAudioTracks?.().length) {
      setLevel(0);
      return;
    }
    const AudioCtx: typeof AudioContext | undefined =
      window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    let ctx: AudioContext | null = null;
    let raf = 0;
    let last = 0;
    try {
      ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        if (now - last < 66) return;
        last = now;
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const v = (data[i] - 128) / 128;
          sum += v * v;
        }
        setLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
      };
      raf = requestAnimationFrame(tick);
    } catch (err) {
      console.warn('Mic level meter unavailable', err);
    }
    return () => {
      cancelAnimationFrame(raf);
      void ctx?.close().catch(() => null);
    };
  }, [stream, enabled]);
  return level;
};

/* A short tone on the chosen output device, for "Test" beside the speaker. */
export const playTestTone = async (speakerDeviceId: string) => {
  const AudioCtx: typeof AudioContext | undefined =
    window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioCtx) return false;
  const ctx = new AudioCtx();
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  const destination = ctx.createMediaStreamDestination();
  oscillator.type = 'sine';
  oscillator.frequency.value = 523.25;
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.05);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
  oscillator.connect(gain).connect(destination);
  const audio = new Audio();
  audio.srcObject = destination.stream;
  try {
    if (speakerDeviceId && typeof (audio as any).setSinkId === 'function') {
      await (audio as any).setSinkId(speakerDeviceId);
    }
    oscillator.start();
    await audio.play();
    oscillator.stop(ctx.currentTime + 1);
    window.setTimeout(() => {
      audio.pause();
      void ctx.close().catch(() => null);
    }, 1100);
    return true;
  } catch (err) {
    console.warn('Speaker test failed', err);
    void ctx.close().catch(() => null);
    return false;
  }
};
