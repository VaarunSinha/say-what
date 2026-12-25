// The section 5 voice test on Amazon Transcribe, through the same code the game uses.
//   eval "$(aws configure export-credentials --format env)" && node voice-test/run_transcribe.mjs
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { transcribe } from "../src/stt.js";

const root = new URL("./", import.meta.url);
const env = { ...process.env, STT_PROVIDER: "transcribe" };
const files = readdirSync(new URL("audio/", root)).filter((f) => f.endsWith(".wav")).sort();
const rows = [];
let next = 0;
async function worker() {
  while (next < files.length) {
    const file = files[next++];
    const [id, voice, condition] = file.replace(".wav", "").split("_");
    const bytes = new Uint8Array(readFileSync(new URL(`audio/${file}`, root)));
    const started = Date.now();
    const { text } = await transcribe(env, bytes, "audio/wav");
    rows.push({ id, voice, condition, heard: text, ms: Date.now() - started });
  }
}
await Promise.all(Array.from({ length: 4 }, worker));
rows.sort((a, b) => `${a.id}${a.voice}${a.condition}`.localeCompare(`${b.id}${b.voice}${b.condition}`));
writeFileSync(new URL("results/aws-transcribe.json", root), JSON.stringify(rows, null, 1));
const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
console.log(`${rows.length} clips, median ${ms[ms.length >> 1]} ms, slowest ${ms.at(-1)} ms`);
