// Hold-to-talk. Records one short clip and hands it over. Nothing is kept.
import { h, t, icon } from "./ui.js";

const MAX_MS = 10000;
const MIN_MS = 350;
const QUIET_PEAK = 0.008;
const TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

let stream = null;
let audioContext = null;

export const micSupported = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

export function releaseMic() {
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  audioContext?.close().catch(() => {});
  audioContext = null;
}

async function openStream() {
  if (stream?.getTracks().some((track) => track.readyState === "live")) return stream;
  stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  });
  return stream;
}

/** Loudness while recording, so silence is never sent off to be guessed at. */
function meter(source, onLevel) {
  let peak = 0;
  let samples = 0;
  let frame = 0;
  let node;
  try {
    audioContext ||= new AudioContext();
    audioContext.resume();
    node = audioContext.createMediaStreamSource(source);
    const analyser = audioContext.createAnalyser();
    analyser.fftSize = 1024;
    node.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    const tick = () => {
      analyser.getFloatTimeDomainData(data);
      const rms = Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length);
      if (audioContext?.state === "running") samples++;
      peak = Math.max(peak, rms);
      onLevel(Math.min(1, rms * 8));
      frame = requestAnimationFrame(tick);
    };
    tick();
  } catch {
    // No meter: record anyway.
  }
  return () => {
    cancelAnimationFrame(frame);
    node?.disconnect();
    return { silent: samples > 8 && peak < QUIET_PEAK };
  };
}

/**
 * onClip(blob, seconds) gets the recording. onNotice(key) reports silence,
 * a blocked microphone and so on.
 */
export function createMic({ onClip, onNotice }) {
  let held = false;
  let opening = false;
  let recorder = null;
  let started = 0;
  let limit = 0;
  let stopMeter = null;

  const label = h("p", { class: "mic-label", "aria-live": "polite" }, t("micReady"));
  const button = h(
    "button",
    { class: "mic", type: "button", "aria-label": t("micReady") },
    h("span", { class: "mic-halo" }),
    h("span", { class: "mic-ring" }),
    h("span", { class: "mic-face" }, icon("mic")),
  );
  const root = h("div", { class: "mic-wrap" }, button, label);

  const idle = () => {
    button.classList.remove("is-live");
    label.textContent = t("micReady");
  };

  function begin() {
    const mimeType = TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    const chunks = [];
    recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 32000 });
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      const ms = performance.now() - started;
      const { silent } = stopMeter();
      const type = recorder.mimeType || mimeType || "audio/webm";
      recorder = null;
      if (!root.isConnected) return; // the learner left this screen
      idle();
      if (ms < MIN_MS || silent || !chunks.length) return onNotice("silence");
      onClip(new Blob(chunks, { type }), Math.min(ms, MAX_MS) / 1000);
    };
    stopMeter = meter(stream, (level) => button.style.setProperty("--level", level.toFixed(3)));
    recorder.start();
    started = performance.now();
    button.classList.add("is-live");
    label.textContent = t("recording");
    limit = setTimeout(stop, MAX_MS);
  }

  async function start() {
    if (held || recorder || opening) return;
    held = true;
    const asked = performance.now();
    opening = true;
    if (!stream) label.textContent = t("micPermission");
    try {
      await openStream();
    } catch {
      held = false;
      idle();
      return onNotice("micBlocked");
    } finally {
      opening = false;
    }
    // A permission prompt swallows the hold; don't start recording behind it.
    if (!held) {
      label.textContent = performance.now() - asked > 600 ? t("micAllowed") : t("holdHint");
      return;
    }
    begin();
  }

  function stop() {
    held = false;
    clearTimeout(limit);
    if (recorder?.state === "recording") recorder.stop();
  }

  button.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    try {
      button.setPointerCapture(e.pointerId);
    } catch {
      // Some synthetic events have no live pointer.
    }
    start();
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) button.addEventListener(type, stop);
  button.addEventListener("contextmenu", (e) => e.preventDefault());
  button.addEventListener("keydown", (e) => {
    if ((e.key === " " || e.key === "Enter") && !e.repeat) {
      e.preventDefault();
      start();
    }
  });
  button.addEventListener("keyup", (e) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      stop();
    }
  });

  return root;
}
