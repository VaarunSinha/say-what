// Calls AWS JSON APIs with a Signature Version 4 signed fetch. WebCrypto only,
// so it needs no SDK and also bundles for Cloudflare.

const encoder = new TextEncoder();
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (text) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));

async function hmac(key, text) {
  const raw = typeof key === "string" ? encoder.encode(key) : key;
  const imported = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", imported, encoder.encode(text));
}

/** `env` supplies the usual AWS_* credential variables, as Lambda does. */
export async function awsCall(env, { service, target, payload, path = "/", jsonVersion = "1.1", timeoutMs = 8000 }) {
  const region = env.AWS_REGION || "us-east-1";
  const host = `${service}.${region}.amazonaws.com`;
  const body = JSON.stringify(payload);
  const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope = `${amzDate.slice(0, 8)}/${region}/${service}/aws4_request`;

  // Names must stay in alphabetical order: the signature depends on it.
  const headers = {
    "content-type": `application/x-amz-json-${jsonVersion}`,
    host,
    "x-amz-date": amzDate,
    ...(env.AWS_SESSION_TOKEN && { "x-amz-security-token": env.AWS_SESSION_TOKEN }),
    "x-amz-target": target,
  };
  const signed = Object.keys(headers).join(";");
  const canonical = Object.entries(headers).map(([k, v]) => `${k}:${v}\n`).join("");
  const request = ["POST", path, "", canonical, signed, await sha256(body)].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256(request)].join("\n");

  let key = `AWS4${env.AWS_SECRET_ACCESS_KEY}`;
  for (const part of scope.split("/")) key = await hmac(key, part);

  const { host: _, ...sent } = headers;
  const res = await fetch(`https://${host}${path}`, {
    method: "POST",
    headers: {
      ...sent,
      authorization: `AWS4-HMAC-SHA256 Credential=${env.AWS_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signed}, Signature=${hex(await hmac(key, toSign))}`,
    },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const name = String(out.__type || res.status).split("#").pop();
    throw Object.assign(new Error(`${service}: ${name} ${out.message || out.Message || ""}`.trim()), { awsName: name });
  }
  return out;
}
