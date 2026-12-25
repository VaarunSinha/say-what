import { awsCall } from "./aws-sign.js";

// Speech to text behind one function, so the model can be swapped.
// Nothing here stores audio. No formatting or "smart" options, and no prompt:
// either could change the learner's words and hide the mistake.

export const STT_USD_PER_MINUTE = { whisper: 0.0005, nova3: 0.0052, transcribe: 0.007, local: 0 };

export function sttProvider(env) {
  const name = env.STT_PROVIDER || "whisper";
  if (name === "local") return env.LOCAL_STT_URL ? "local" : null;
  if (name === "transcribe") return env.AWS_ACCESS_KEY_ID ? "transcribe" : null;
  return env.AI ? name : null;
}

function toBase64(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Resolves to { text, seconds, provider }. `seconds` is null if unknown. */
export async function transcribe(env, bytes, contentType) {
  const provider = sttProvider(env);

  if (provider === "local") {
    const res = await fetch(env.LOCAL_STT_URL, {
      method: "POST",
      headers: { "content-type": contentType },
      body: bytes,
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`local speech server: ${res.status}`);
    const out = await res.json();
    return { text: String(out.text || "").trim(), seconds: out.duration ?? null, provider };
  }

  if (provider === "transcribe") {
    // Smart formatting (numbers, dates) is always on in this API and can't be turned off.
    const out = await awsCall(env, {
      service: "transcribe",
      target: "Transcribe.TranscribeAudio",
      path: "/synctranscriptions",
      payload: { Language: "en", Media: { MediaBytes: toBase64(bytes) } },
      timeoutMs: 15000,
    });
    const text = out?.TranscriptResponse?.Results?.Transcript;
    // The response has no audio length, so the caller uses the length the page measured.
    return { text: String(text || "").trim(), seconds: null, provider };
  }

  if (provider === "nova3") {
    const out = await env.AI.run("@cf/deepgram/nova-3", {
      audio: { body: new Response(bytes).body, contentType },
      language: "en",
      smart_format: false,
      punctuate: false,
      numerals: false,
    });
    const text = out?.results?.channels?.[0]?.alternatives?.[0]?.transcript;
    return { text: String(text || "").trim(), seconds: out?.metadata?.duration ?? null, provider };
  }

  const out = await env.AI.run("@cf/openai/whisper-large-v3-turbo", {
    audio: toBase64(bytes),
    task: "transcribe",
    language: "en",
    condition_on_previous_text: false,
  });
  return {
    text: String(out?.text || "").trim(),
    seconds: out?.transcription_info?.duration ?? null,
    provider: "whisper",
  };
}
