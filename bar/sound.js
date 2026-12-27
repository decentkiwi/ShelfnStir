// Small synthesized sounds, so there are no audio files. Off until asked for.
let context = null;
let noise = null;
export const sound = { on: false };

export function toggleSound() {
  sound.on = !sound.on;
  if (sound.on && !context) {
    context = new AudioContext();
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  }
  return sound.on;
}

function hiss(frequency, sharpness, volume, seconds) {
  const source = context.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = frequency;
  filter.Q.value = sharpness;
  const gain = context.createGain();
  const now = context.currentTime;
  gain.gain.setValueAtTime(volume, now);
  source.connect(filter).connect(gain).connect(context.destination);
  source.start(now, Math.random() * 0.8);
  if (seconds) {
    gain.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
    source.stop(now + seconds);
  }
  return { source, filter, gain };
}

// Runs until the returned function is called. The pitch climbs as a glass fills.
export function pouring() {
  if (!sound.on) return () => {};
  const { source, filter, gain } = hiss(700, 3, 0.09);
  filter.frequency.linearRampToValueAtTime(1500, context.currentTime + 2.5);
  return () => {
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.12);
    source.stop(context.currentTime + 0.15);
  };
}

export function rattle() {
  if (sound.on) hiss(2600 + Math.random() * 1400, 1.2, 0.16, 0.09);
}

export function clink(pitch = 1) {
  if (!sound.on) return;
  [2100, 3380, 5210].forEach((frequency, i) => {
    const tone = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    tone.frequency.value = frequency * pitch;
    gain.gain.setValueAtTime(0.05 / (i + 1), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    tone.connect(gain).connect(context.destination);
    tone.start(now);
    tone.stop(now + 0.5);
  });
}
