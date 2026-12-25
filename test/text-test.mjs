// How well does the decision model judge grammar? Runs every sentence in
// test/sentences.json through the same engine the game uses.
//
//   npm run test:text                      Jev (needs TYPESAFE_API_KEY)
//   npm run test:text -- --url http://localhost:8787    through a running server
//   npm run test:text -- --decider stub    check this script only (not a measurement)
//
// Keys come from .dev.vars. Calling a model costs a little money.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { loadEnv } from "../scripts/env.mjs";
import { judgeSentence, TOPIC_IDS } from "../public/js/engine.js";
import { chooseDecider } from "../src/decide.js";
import { stubDecider } from "../dev/stub-decider.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const sentences = read("./sentences.json");
const topics = Object.fromEntries(TOPIC_IDS.map((id) => [id, read(`../public/topics/${id}.json`)]));

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const url = option("--url");
const wanted = option("--decider");

let decider = null;
if (!url) {
  const env = loadEnv();
  decider = wanted === "stub" ? stubDecider : chooseDecider(env);
  if (!decider) {
    console.error(
      "No model to test. Put TYPESAFE_API_KEY in .dev.vars, or pass --url for a running server.",
    );
    process.exit(2);
  }
}

async function judge({ topic, round, text }) {
  const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const started = Date.now();
  if (url) {
    for (;;) {
      const sent = Date.now();
      const res = await fetch(new URL("/api/judge", url), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ topic, round, sentence: text }),
      });
      const out = await res.json();
      if (res.ok) return { ...out, ms: Date.now() - sent };
      if (out.error !== "too_fast") throw new Error(out.error);
      // The game's own per-minute limit: wait for it to pass.
      await new Promise((done) => setTimeout(done, 10000));
    }
  }
  const verdict = await judgeSentence(topics[topic], round, text, async (...request) => {
    const out = await decider.ask(...request);
    for (const key of Object.keys(usage)) usage[key] += out[key];
    return out;
  });
  return { ...verdict, ...usage, ms: Date.now() - started, provider: decider.id };
}

const rows = [];
for (const item of sentences) {
  try {
    const out = await judge(item);
    rows.push({ ...item, got: out.outcome, rowId: out.rowId, picks: out.answers ?? out.picks, ms: out.ms,
      inputTokens: out.inputTokens, outputTokens: out.outputTokens, costUsd: out.costUsd, provider: out.provider, cached: out.cached });
  } catch (error) {
    rows.push({ ...item, got: "error", rowId: error.message, ms: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 });
  }
  process.stdout.write(`\r${rows.length}/${sentences.length}`);
}

const provider = rows.find((r) => r.provider)?.provider || "none";
const share = (list) => `${list.filter((r) => r.got === r.expect).length}/${list.length}`;
const percent = (list) => `${((100 * list.filter((r) => r.got === r.expect).length) / (list.length || 1)).toFixed(1)}%`;
const shownWrong = rows.filter((r) => r.kind === "correct" && r.got === "wrong");
const failures = rows.filter((r) => r.got !== r.expect);
const sorted = rows.map((r) => r.ms).sort((a, b) => a - b);
const sum = (key) => rows.reduce((n, r) => n + (r[key] || 0), 0);

const report = [
  `# Text test: ${provider}`,
  "",
  `Run on ${new Date().toISOString().slice(0, 10)} with ${rows.length} sentences.`,
  "",
  "| Sentences | Judged as expected |",
  "|---|---|",
  `| All | ${share(rows)} (${percent(rows)}) |`,
  ...["correct", "wrong", "odd"].map((kind) => {
    const list = rows.filter((r) => r.kind === kind);
    return `| ${kind} | ${share(list)} (${percent(list)}) |`;
  }),
  "",
  `**Correct sentences shown as wrong: ${shownWrong.length}**`,
  "",
  `Response time: median ${sorted[Math.floor(sorted.length / 2)]} ms, 95th percentile ${sorted[Math.floor(sorted.length * 0.95)]} ms.`,
  `Tokens: ${sum("inputTokens")} in, ${sum("outputTokens")} out. Cost: $${sum("costUsd").toFixed(5)} in total, $${(sum("costUsd") / rows.length).toFixed(7)} per sentence.`,
  "",
  "## Failures",
  "",
  ...(failures.length
    ? failures.map((r) => `- \`${r.topic}/${r.round}\` "${r.text}": expected ${r.expect}, got ${r.got} (${r.rowId})`)
    : ["None."]),
  "",
].join("\n");

console.log(`\n\n${report}`);
if (provider === "stub" || wanted === "stub") {
  console.log("This was the keyword stand-in. It says nothing about any model, so nothing was saved.");
} else {
  const name = provider.replace(/[^a-z0-9.-]+/gi, "-");
  mkdirSync(new URL("./results/", import.meta.url), { recursive: true });
  writeFileSync(new URL(`./results/${name}.md`, import.meta.url), report);
  writeFileSync(new URL(`./results/${name}.json`, import.meta.url), JSON.stringify(rows, null, 1));
  console.log(`Saved to test/results/${name}.md`);
}
process.exit(shownWrong.length || rows.some((r) => r.got === "error") ? 1 : 0);
