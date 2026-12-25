// Calls to the Worker. Failures become { code } so screens can explain them.

async function call(path, init) {
  let res;
  try {
    res = await fetch(path, { method: "POST", signal: AbortSignal.timeout(20000), ...init });
  } catch {
    throw { code: "offline" };
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw { code: body.error || "server_error" };
  return body;
}

export const transcribe = (blob, seconds) =>
  call("/api/transcribe", {
    headers: { "content-type": blob.type, "x-audio-seconds": seconds.toFixed(2) },
    body: blob,
  });

const jsonBody = (data) => ({ headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

export const judge = (topic, round, sentence) => call("/api/judge", jsonBody({ topic, round, sentence }));

export const sendFeedback = (topic, round, sentence, shown) =>
  call("/api/feedback", jsonBody({ topic, round, sentence, shown }));
