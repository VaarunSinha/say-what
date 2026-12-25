// Runs the same app as the Cloudflare Worker behind a Lambda function URL.
// CloudFront serves the page from S3 and forwards only /api/* here.
import { createApp } from "../src/app.js";
import { awsCall } from "../src/aws-sign.js";
import { dynamoLedger } from "./ledger.js";

const app = createApp();

let jevKey = "";
let checkedAt = 0;

/** Read from Parameter Store, so the key never sits in code or function settings. */
async function readJevKey() {
  if (Date.now() - checkedAt < (jevKey ? 300_000 : 15_000)) return jevKey;
  try {
    const out = await awsCall(process.env, {
      service: "ssm",
      target: "AmazonSSM.GetParameter",
      payload: { Name: process.env.JEV_PARAMETER, WithDecryption: true },
    });
    jevKey = out.Parameter.Value.trim();
  } catch (error) {
    if (error.awsName !== "ParameterNotFound") console.error(error.message);
    jevKey = "";
  }
  checkedAt = Date.now();
  return jevKey;
}

const reply = (statusCode, error) => ({
  statusCode,
  headers: { "content-type": "application/json", "cache-control": "no-store" },
  body: JSON.stringify({ error }),
});

export async function handler(event) {
  // The function URL is public, so only requests that came through CloudFront are served.
  if (event.headers["x-origin-secret"] !== process.env.ORIGIN_SECRET) return reply(403, "forbidden");

  const headers = new Headers(event.headers);
  // CloudFront appends the address it saw, so the last entry can't be forged by the visitor.
  headers.set("cf-connecting-ip", (event.headers["x-forwarded-for"] || "").split(",").pop().trim() || "unknown");

  const { method } = event.requestContext.http;
  const query = event.rawQueryString ? `?${event.rawQueryString}` : "";
  // The site may answer on several names. The app compares Origin with the URL's host,
  // so use the one the page is on, but only if it is one of ours.
  const hosts = process.env.PUBLIC_HOST.split(",");
  const origin = headers.get("origin") || "";
  const host = hosts.find((h) => origin === `https://${h}`) || hosts[0];
  const request = new Request(`https://${host}${event.rawPath}${query}`, {
    method,
    headers,
    body: method === "GET" || method === "HEAD" || !event.body
      ? undefined
      : Buffer.from(event.body, event.isBase64Encoded ? "base64" : "utf8"),
  });

  const ledger = dynamoLedger(process.env);
  const env = {
    ...process.env,
    TYPESAFE_API_KEY: await readJevKey(),
    LEDGER: { idFromName: () => "global", get: () => ledger },
  };
  // Lambda freezes once it has answered, so background writes are awaited first.
  const background = [];
  const response = await app.fetch(request, env, { waitUntil: (p) => background.push(p) });
  await Promise.allSettled(background);

  return {
    statusCode: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  };
}
