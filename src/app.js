import { judgeSentence, normalize, MAX_SENTENCE } from "../public/js/engine.js";
import { TOPICS } from "./topics.js";
import { transcribe, sttProvider, STT_USD_PER_MINUTE } from "./stt.js";
import { chooseDecider } from "./decide.js";

const MAX_AUDIO_BYTES = 600_000; // about 10 seconds at any phone's bitrate
const MAX_AUDIO_SECONDS = 12;
const MIN_BYTES_PER_SECOND = 750; // 6 kbps, the thinnest a speech clip realistically gets
const JUDGE_ESTIMATE_USD = 0.0005; // set aside before the call, corrected after

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const fail = (error, status) => json({ error }, status);

const ledgerFor = (env) => env.LEDGER.get(env.LEDGER.idFromName("global"));

async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A per-day hash, so the IP address itself is never stored. */
async function visitorOf(request) {
  const ip = request.headers.get("cf-connecting-ip") || "local";
  const day = new Date().toISOString().slice(0, 10);
  return (await sha256(`${day}|${ip}`)).slice(0, 24);
}

async function reserve(env, request, estimateUsd) {
  return ledgerFor(env).reserve({
    visitor: await visitorOf(request),
    estimateUsd,
    perMinute: Number(env.VISITOR_PER_MINUTE || 30),
    perDay: Number(env.VISITOR_PER_DAY || 250),
    budgetUsd: Number(env.DAILY_BUDGET_USD || 0.5),
  });
}

async function handleTranscribe(request, env, ctx) {
  const provider = sttProvider(env);
  if (!provider) return fail("speech_unavailable", 503);

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.startsWith("audio/")) return fail("not_audio", 415);
  if (Number(request.headers.get("content-length") || 0) > MAX_AUDIO_BYTES) return fail("too_long", 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (!bytes.length) return fail("silence", 400);
  if (bytes.length > MAX_AUDIO_BYTES) return fail("too_long", 413);

  const perSecond = (STT_USD_PER_MINUTE[provider] ?? 0.0052) / 60;
  // The length isn't known until the model has run, so set aside the longest this many bytes could be.
  const estimate = perSecond * Math.max(10, bytes.length / MIN_BYTES_PER_SECOND);
  const slot = await reserve(env, request, estimate);
  if (!slot.ok) return fail(slot.reason, 429);

  const started = Date.now();
  let heard;
  try {
    heard = await transcribe(env, bytes, contentType);
  } catch (error) {
    console.error("transcribe failed:", error.message);
    await ledgerFor(env).addSpend(slot.day, -estimate);
    return fail("speech_unavailable", 502);
  }
  const ms = Date.now() - started;
  const claimed = Math.min(Number(request.headers.get("x-audio-seconds")) || 0, 10);
  const seconds = heard.seconds ?? (claimed || 10);
  const costUsd = seconds * perSecond;

  const ledger = ledgerFor(env);
  ctx.waitUntil(
    Promise.all([
      ledger.addSpend(slot.day, costUsd - estimate),
      ledger.logTurn({ kind: "speech", provider: heard.provider, ms, audioSeconds: seconds, costUsd }),
    ]),
  );
  if (seconds > MAX_AUDIO_SECONDS) return fail("too_long", 413);
  return json({ text: heard.text.slice(0, MAX_SENTENCE), seconds, ms, costUsd, provider: heard.provider });
}

function readTurn(body) {
  const topic = Object.hasOwn(TOPICS, body?.topic) ? TOPICS[body.topic] : null;
  const round = topic?.rounds.find((r) => r.id === body.round);
  const sentence = typeof body?.sentence === "string" ? body.sentence.trim() : "";
  if (!topic || !round || !sentence || sentence.length > MAX_SENTENCE) return null;
  return { topic, round, sentence };
}

async function handleJudge(request, env, ctx, decider) {
  const turn = readTurn(await request.json().catch(() => null));
  if (!turn) return fail("bad_request", 400);
  const { topic, round, sentence } = turn;
  if (!decider) return fail("model_unavailable", 503);

  const started = Date.now();
  const ledger = ledgerFor(env);
  // The topic's own questions, rows and round are part of the key, so editing a topic file retires old answers.
  const content = JSON.stringify([topic.version, topic.questions, topic.rows, round]);
  const key = await sha256([decider.id, topic.id, content, normalize(sentence)].join("|"));
  const cached = await ledger.cacheGet(key);
  if (cached) {
    const ms = Date.now() - started;
    ctx.waitUntil(ledger.logTurn({ kind: "judge", provider: decider.id, ms, cached: true }));
    return json({ ...cached, cached: true, ms, costUsd: 0, provider: decider.id });
  }

  const usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  let slot = null;
  const ask = async (state, questions, reversed) => {
    // Reserve only when a model is really about to be called.
    if (!slot) {
      slot = await reserve(env, request, JUDGE_ESTIMATE_USD);
      if (!slot.ok) throw Object.assign(new Error(slot.reason), { limit: slot.reason });
    }
    const out = await decider.ask(state, questions, reversed);
    usage.inputTokens += out.inputTokens;
    usage.outputTokens += out.outputTokens;
    usage.costUsd += out.costUsd;
    return out;
  };

  let verdict;
  try {
    verdict = await judgeSentence(topic, round.id, sentence, ask);
  } catch (error) {
    if (error.limit) return fail(error.limit, 429);
    console.error("judge failed:", error.message);
    if (slot?.ok) ctx.waitUntil(ledger.addSpend(slot.day, usage.costUsd - JUDGE_ESTIMATE_USD));
    return fail("model_unavailable", 502);
  }

  const ms = Date.now() - started;
  const result = { rowId: verdict.rowId, outcome: verdict.outcome, picks: verdict.answers };
  if (verdict.asked) {
    ctx.waitUntil(
      Promise.all([
        ledger.addSpend(slot.day, usage.costUsd - JUDGE_ESTIMATE_USD),
        ledger.logTurn({ kind: "judge", provider: decider.id, ms, ...usage }),
        ledger.cachePut(key, result),
      ]),
    );
  }
  return json({ ...result, cached: false, ms, ...usage, provider: decider.id });
}

async function handleFeedback(request, env) {
  const body = await request.json().catch(() => null);
  const turn = readTurn(body);
  if (!turn) return fail("bad_request", 400);
  const slot = await reserve(env, request, 0);
  if (!slot.ok) return fail(slot.reason, 429);
  await ledgerFor(env).addFeedback({
    topic: turn.topic.id,
    round: turn.round.id,
    sentence: turn.sentence,
    shown: String(body.shown || "").slice(0, 40),
  });
  return json({ saved: true });
}

async function handleReport(request, env) {
  // Off unless the owner sets ADMIN_TOKEN.
  if (!env.ADMIN_TOKEN) return fail("not_found", 404);
  const given = await sha256(request.headers.get("authorization") || "");
  if (given !== (await sha256(`Bearer ${env.ADMIN_TOKEN}`))) return fail("unauthorized", 401);
  return json(await ledgerFor(env).report());
}

/** `makeDecider` lets the local dev entry swap in its stand-in. */
export function createApp({ makeDecider = chooseDecider } = {}) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

      if (request.method === "GET" && url.pathname === "/api/admin/report") return handleReport(request, env);
      if (request.method !== "POST") return fail("not_found", 404);

      // Other websites may not spend this project's quota from their visitors' browsers.
      const origin = request.headers.get("origin");
      if (origin && !(URL.canParse(origin) && new URL(origin).host === url.host)) return fail("forbidden", 403);

      try {
        if (url.pathname === "/api/transcribe") return await handleTranscribe(request, env, ctx);
        if (url.pathname === "/api/judge") return await handleJudge(request, env, ctx, makeDecider(env));
        if (url.pathname === "/api/feedback") return await handleFeedback(request, env);
      } catch (error) {
        console.error(url.pathname, error.message);
        return fail("server_error", 500);
      }
      return fail("not_found", 404);
    },
  };
}
