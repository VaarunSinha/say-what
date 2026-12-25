// One small SQLite Durable Object: rate limits, the daily spending cap, the
// sentence cache, "That was right!" reports and per-turn measurements.
// No audio, no IP addresses, no accounts.
import { DurableObject } from "cloudflare:workers";

const KEEP_TURNS = 5000;
const KEEP_CACHE = 20000;
const KEEP_FEEDBACK = 2000;

export class Ledger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS spend (day TEXT PRIMARY KEY, usd REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS visits (day TEXT, visitor TEXT, total INTEGER NOT NULL,
        minute INTEGER NOT NULL, in_minute INTEGER NOT NULL, PRIMARY KEY (day, visitor));
      CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback (at INTEGER, topic TEXT, round TEXT, sentence TEXT, shown TEXT);
      CREATE TABLE IF NOT EXISTS turns (at INTEGER, kind TEXT, provider TEXT, ms INTEGER,
        input_tokens INTEGER, output_tokens INTEGER, audio_seconds REAL, usd REAL, cached INTEGER);
    `);
  }

  rows(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }

  /** Count a request and set aside its estimated cost, or say why not. */
  reserve({ visitor, estimateUsd, perMinute, perDay, budgetUsd }) {
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const minute = Math.floor(now / 60000);
    this.sql.exec("DELETE FROM visits WHERE day < ?", day);

    const seen = this.rows("SELECT total, minute, in_minute FROM visits WHERE day = ? AND visitor = ?", day, visitor)[0];
    const total = seen?.total ?? 0;
    const inMinute = seen?.minute === minute ? seen.in_minute : 0;
    if (total >= perDay) return { ok: false, reason: "daily_limit" };
    if (inMinute >= perMinute) return { ok: false, reason: "too_fast" };

    const spent = this.rows("SELECT usd FROM spend WHERE day = ?", day)[0]?.usd ?? 0;
    if (spent + estimateUsd > budgetUsd) return { ok: false, reason: "budget" };

    this.sql.exec(
      "INSERT INTO visits VALUES (?, ?, 1, ?, 1) ON CONFLICT (day, visitor) DO UPDATE SET total = total + 1, minute = ?, in_minute = ?",
      day, visitor, minute, minute, inMinute + 1,
    );
    this.addSpend(day, estimateUsd);
    return { ok: true, day };
  }

  addSpend(day, usd) {
    this.sql.exec("INSERT INTO spend VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET usd = usd + ?", day, usd, usd);
  }

  cacheGet(key) {
    const hit = this.rows("SELECT value FROM cache WHERE key = ?", key)[0];
    return hit ? JSON.parse(hit.value) : null;
  }

  cachePut(key, value) {
    this.sql.exec("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)", key, JSON.stringify(value), Date.now());
    this.trim("cache", KEEP_CACHE);
  }

  trim(table, keep) {
    this.sql.exec(`DELETE FROM ${table} WHERE rowid <= (SELECT MAX(rowid) FROM ${table}) - ?`, keep);
  }

  logTurn(t) {
    this.sql.exec(
      "INSERT INTO turns VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      Date.now(), t.kind, t.provider, t.ms, t.inputTokens ?? 0, t.outputTokens ?? 0, t.audioSeconds ?? 0, t.costUsd ?? 0, t.cached ? 1 : 0,
    );
    this.trim("turns", KEEP_TURNS);
  }

  addFeedback(f) {
    this.sql.exec("INSERT INTO feedback VALUES (?, ?, ?, ?, ?)", Date.now(), f.topic, f.round, f.sentence, f.shown);
    this.trim("feedback", KEEP_FEEDBACK);
  }

  report() {
    return {
      spendByDay: this.rows("SELECT day, usd FROM spend ORDER BY day DESC LIMIT 14"),
      turns: this.rows(`
        SELECT kind, provider, COUNT(*) AS turns, SUM(cached) AS cached, ROUND(AVG(ms)) AS avg_ms,
               MAX(ms) AS max_ms, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
               ROUND(SUM(audio_seconds), 1) AS audio_seconds, SUM(usd) AS usd
        FROM turns GROUP BY kind, provider`),
      feedback: this.rows("SELECT at, topic, round, sentence, shown FROM feedback ORDER BY at DESC LIMIT 200"),
    };
  }
}
