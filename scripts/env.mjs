// For the measuring scripts: keys from .dev.vars, and Workers AI over REST so
// they can call the same code the Worker runs.
import { readFileSync } from "node:fs";

export function loadEnv() {
  const env = { ...process.env };
  try {
    for (const line of readFileSync(new URL("../.dev.vars", import.meta.url), "utf8").split("\n")) {
      const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*"?([^"#]*?)"?\s*$/);
      if (match && match[2]) env[match[1]] ||= match[2];
    }
  } catch {
    // No .dev.vars: use the shell's environment only.
  }
  if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN) env.AI = restAi(env);
  return env;
}

function restAi({ CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token }) {
  const base = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/`;
  return {
    async run(model, input) {
      let url = base + model;
      const headers = { authorization: `Bearer ${token}` };
      let body;
      if (input.audio?.body) {
        // Audio models like Nova-3 take the file as the body and options in the URL.
        const { audio, ...options } = input;
        url += `?${new URLSearchParams(Object.entries(options).map(([k, v]) => [k, String(v)]))}`;
        headers["content-type"] = audio.contentType;
        body = Buffer.from(await new Response(audio.body).arrayBuffer());
      } else {
        headers["content-type"] = "application/json";
        body = JSON.stringify(input);
      }
      const res = await fetch(url, { method: "POST", headers, body, signal: AbortSignal.timeout(60000) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || out.success === false) {
        throw new Error(`Workers AI ${res.status}: ${out.errors?.[0]?.message || "request failed"}`);
      }
      return out.result;
    },
  };
}
