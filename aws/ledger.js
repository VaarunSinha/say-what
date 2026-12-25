// The Cloudflare ledger (src/ledger.js) on DynamoDB: the same rate limits, daily
// spending cap, sentence cache and "That was right!" reports. Old items expire
// by themselves; per-turn measurements go to the logs.
import { awsCall } from "../src/aws-sign.js";

const DAY = 86400;

export function dynamoLedger(env) {
  const call = (action, payload) =>
    awsCall(env, {
      service: "dynamodb",
      jsonVersion: "1.0",
      target: `DynamoDB_20120810.${action}`,
      payload: { TableName: env.TABLE, ...payload },
    });
  const expires = (days) => ({ N: String(Math.floor(Date.now() / 1000) + days * DAY) });
  const key = (pk) => ({ pk: { S: pk } });

  /** Add to a counter unless it is already above `max`. Atomic. */
  async function add(pk, amount, max) {
    try {
      await call("UpdateItem", {
        Key: key(pk),
        UpdateExpression: "ADD n :amount SET #ttl = :ttl",
        ExpressionAttributeNames: { "#ttl": "ttl" },
        ExpressionAttributeValues: {
          ":amount": { N: String(amount) },
          ":ttl": expires(14),
          ...(max !== undefined && { ":max": { N: String(max) } }),
        },
        ...(max !== undefined && { ConditionExpression: "attribute_not_exists(n) OR n <= :max" }),
      });
      return true;
    } catch (error) {
      if (error.awsName === "ConditionalCheckFailedException") return false;
      throw error;
    }
  }

  const put = (pk, fields, days) => call("PutItem", { Item: { ...key(pk), ...fields, ttl: expires(days) } });

  return {
    async reserve({ visitor, estimateUsd, perMinute, perDay, budgetUsd }) {
      const now = new Date();
      const day = now.toISOString().slice(0, 10);
      const minute = Math.floor(now.getTime() / 60000);
      if (!(await add(`visits#${day}#${visitor}`, 1, perDay - 1))) return { ok: false, reason: "daily_limit" };
      if (!(await add(`minute#${minute}#${visitor}`, 1, perMinute - 1))) return { ok: false, reason: "too_fast" };
      if (!(await add(`spend#${day}`, estimateUsd.toFixed(8), (budgetUsd - estimateUsd).toFixed(8)))) {
        return { ok: false, reason: "budget" };
      }
      return { ok: true, day };
    },
    addSpend: (day, usd) => add(`spend#${day}`, usd.toFixed(8)),
    async cacheGet(hash) {
      const { Item } = await call("GetItem", { Key: key(`cache#${hash}`) });
      return Item ? JSON.parse(Item.value.S) : null;
    },
    cachePut: (hash, value) => put(`cache#${hash}`, { value: { S: JSON.stringify(value) } }, 30),
    logTurn: async (turn) => console.log(JSON.stringify({ turn })),
    addFeedback: (f) =>
      put(
        `feedback#${new Date().toISOString()}#${crypto.randomUUID().slice(0, 8)}`,
        Object.fromEntries(Object.entries(f).map(([k, v]) => [k, { S: String(v) }])),
        90,
      ),
  };
}
