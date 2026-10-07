// Alarm for new critical incidents: two short tones through WebAudio, no audio files.

let ctx: AudioContext | null = null;

function tone(audio: AudioContext, freq: number, start: number, duration: number) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = 'square';
  osc.frequency.value = freq;
  // Short attack and release: no clicks.
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.12, start + 0.01);
  gain.gain.setValueAtTime(0.12, start + duration - 0.03);
  gain.gain.linearRampToValueAtTime(0, start + duration);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);
  osc.stop(start + duration);
}

/** Two tones (high, low). Silently does nothing if the browser blocks audio. */
export function playAlarm(): void {
  try {
    ctx ??= new AudioContext();
    // Browsers keep the context suspended until the first user gesture on the page.
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime + 0.02;
    tone(ctx, 880, t, 0.16);
    tone(ctx, 660, t + 0.2, 0.22);
  } catch {
    // No WebAudio (tests, old browsers): the visual alarm is enough.
  }
}
