/* Rest timer beeps with WebAudio.
 * iOS needs the AudioContext to be resumed (and a sound played) inside a user gesture once: call unlock()
 * from the first tap. Honest limitation (SPEC 4.4): iOS does not play audio while the screen is locked or
 * the app is in the background, so the end beep is only heard with the screen on; the wake lock keeps it on.
 * Never throws: where AudioContext is missing every call is a no-op. */

const STORAGE_KEY = 'vf.audio.enabled';

let ctx = null;
let unlocked = false; // a silent buffer has been played inside a gesture
let enabled = readEnabled();

function readEnabled() {
  try { return globalThis.localStorage?.getItem(STORAGE_KEY) !== '0'; } catch { return true; }
}

const getContext = () => {
  if (ctx) return ctx;
  const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctor) return null;
  try { ctx = new Ctor(); } catch { ctx = null; }
  return ctx;
};

const tone = (c, freq, startAt, duration, gain = 0.3) => {
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  // Short attack and release so the beep does not click.
  g.gain.setValueAtTime(0, startAt);
  g.gain.linearRampToValueAtTime(gain, startAt + 0.01);
  g.gain.setValueAtTime(gain, startAt + duration - 0.02);
  g.gain.linearRampToValueAtTime(0, startAt + duration);
  osc.connect(g).connect(c.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.01);
};

const play = fn => {
  if (!enabled) return;
  const c = getContext();
  if (!c) return;
  try {
    // iOS reports 'interrupted' after a call or backgrounding; anything not running gets resumed.
    // Outside a gesture that may stay pending: a beep queued now would then sound late, on some later tap.
    if (c.state !== 'running') {
      unlocked = false;
      c.resume().catch(() => {});
      return;
    }
    fn(c, c.currentTime + 0.01);
  } catch { /* audio is a nicety, never break the workout */ }
};

/**
 * Call from a user gesture (first tap): creates/resumes the AudioContext and plays a silent buffer,
 * which iOS requires before any later sound is allowed.
 * @returns {Promise<void>}
 */
export async function unlock() {
  const c = getContext();
  if (!c || (c.state === 'running' && unlocked)) return;
  try {
    if (c.state !== 'running') await c.resume();
    unlocked = c.state === 'running';
    const buf = c.createBuffer(1, 1, 22050);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(c.destination);
    src.start(0);
  } catch { /* ignore */ }
}

/** Short 880 Hz beep for 3, 2, 1. */
export function countdownBeep() {
  play((c, t) => tone(c, 880, t, 0.12));
}

/** Two 1320 Hz tones when the rest is over. */
export function endBeep() {
  play((c, t) => {
    tone(c, 1320, t, 0.18, 0.35);
    tone(c, 1320, t + 0.26, 0.18, 0.35);
  });
}

/**
 * Turns beeps on or off (remembered on this device).
 * @param {boolean} on
 */
export function setEnabled(on) {
  enabled = Boolean(on);
  try { globalThis.localStorage?.setItem(STORAGE_KEY, enabled ? '1' : '0'); } catch { /* private mode */ }
}

/** @returns {boolean} whether beeps are on */
export function isEnabled() {
  return enabled;
}
