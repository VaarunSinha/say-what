// Sound effects made with the Web Audio API, so there are no files to download.
// Nothing plays while the microphone is open: the recording would pick it up.

const KEY = "saywhat.sound";

let ctx = null;
let on = localStorage.getItem(KEY) !== "off";

export const soundOn = () => on;

export function setSound(value) {
  on = value;
  localStorage.setItem(KEY, value ? "on" : "off");
}

/** One note that slides from `from` to `to` Hz and fades out. */
function tone(from, to, start, length, type = "sine", volume = 0.18) {
  const at = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length);
}

const notes = (list, gap, length, type, volume) =>
  list.forEach((hz, i) => tone(hz, hz, i * gap, length, type, volume));

const SOUNDS = {
  tap: () => tone(520, 420, 0, 0.06, "sine", 0.08),
  right: () => notes([523, 659, 784, 1047], 0.08, 0.28, "triangle"),
  // A cartoon "boing" then a drop: the sentence came true.
  wrong: () => {
    tone(180, 520, 0, 0.16, "square", 0.08);
    tone(520, 90, 0.16, 0.42, "sawtooth", 0.09);
  },
  off: () => notes([330, 277], 0.14, 0.18, "sine", 0.14),
  // The detective gets more suspicious.
  suspect: () => notes([196, 185, 147], 0.18, 0.34, "sawtooth", 0.09),
  finish: () => notes([523, 659, 784, 659, 784, 1047], 0.11, 0.3, "triangle"),
};

export function sfx(name) {
  if (!on) return;
  try {
    ctx ||= new AudioContext();
    if (ctx.state === "suspended") ctx.resume();
    SOUNDS[name]();
  } catch {
    // Sound is decoration; the game carries on without it.
  }
}
