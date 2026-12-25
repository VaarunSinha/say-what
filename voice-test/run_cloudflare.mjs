// Transcribe test clips with the two production candidates, using the same
// code and settings as the Worker.
//
//   node voice-test/run_cloudflare.mjs whisper            (synthetic clips)
//   node voice-test/run_cloudflare.mjs nova3 real         (clips in voice-test/real/)
//
// Needs CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN (Workers AI) in .dev.vars.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { extname, basename } from "node:path";
import { loadEnv } from "../scripts/env.mjs";
import { transcribe, STT_USD_PER_MINUTE } from "../src/stt.js";

const [model = "whisper", folder = "audio"] = process.argv.slice(2);
const env = loadEnv();
if (!env.AI) {
  console.error("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in .dev.vars first.");
  process.exit(1);
}
if (!["whisper", "nova3"].includes(model)) {
  console.error("Model must be whisper or nova3.");
  process.exit(1);
}
env.STT_PROVIDER = model;

const TYPES = { ".wav": "audio/wav", ".webm": "audio/webm", ".mp4": "audio/mp4", ".m4a": "audio/mp4", ".ogg": "audio/ogg" };
const dir = new URL(`./${folder}/`, import.meta.url);
const files = readdirSync(dir).filter((f) => TYPES[extname(f)]).sort();
const rows = [];
let ms = 0;
let seconds = 0;
for (const file of files) {
  const [id, voice, condition] = basename(file, extname(file)).split("_");
  const started = Date.now();
  const heard = await transcribe(env, new Uint8Array(readFileSync(new URL(file, dir))), TYPES[extname(file)]);
  ms += Date.now() - started;
  seconds += heard.seconds || 0;
  rows.push({ id, voice, condition, heard: heard.text });
  process.stdout.write(`\r${rows.length}/${files.length}`);
}
mkdirSync(new URL("./results/", import.meta.url), { recursive: true });
const name = `results/${model}${folder === "audio" ? "" : `-${folder}`}.json`;
writeFileSync(new URL(`./${name}`, import.meta.url), JSON.stringify(rows, null, 1));
const usd = (seconds / 60) * STT_USD_PER_MINUTE[model];
console.log(`\n${rows.length} clips, avg ${Math.round(ms / (rows.length || 1))} ms, ${seconds.toFixed(0)} s of audio, about $${usd.toFixed(4)}`);
console.log(`Score with: python3 -I voice-test/score.py voice-test/${name}`);
