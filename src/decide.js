// The decision model behind one function. It only ever picks from lists.
//
// A decider is { id, ask(state, questions, reversed) } and resolves to
// { answers: { questionId: optionKey }, inputTokens, outputTokens, costUsd }.

const JEV_URL = "https://api.typesafe.ai/v1/systemone";
const JEV_USD_PER_M_INPUT = 0.042;

const ordered = (options, reversed) => {
  const entries = Object.entries(options);
  return reversed ? entries.reverse() : entries;
};

function checkAnswers(questions, picked) {
  const answers = {};
  for (const [id, q] of Object.entries(questions)) {
    if (!Object.hasOwn(q.options, picked[id])) throw new Error(`model gave no valid answer for "${id}"`);
    answers[id] = picked[id];
  }
  return answers;
}

export function jevDecider(env) {
  const model = env.JEV_MODEL || "jev-latest";
  return {
    id: `jev:${model}`,
    async ask(state, questions, reversed) {
      const res = await fetch(env.JEV_URL || JEV_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${env.TYPESAFE_API_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({
          state,
          model,
          questions: Object.fromEntries(
            Object.entries(questions).map(([id, q]) => [
              id,
              { type: "choice", instructions: q.instructions, criteria: Object.fromEntries(ordered(q.options, reversed)) },
            ]),
          ),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`Jev: ${res.status}`);
      const out = await res.json();
      const picked = Object.fromEntries(Object.entries(out.answers || {}).map(([id, a]) => [id, a.choice]));
      const inputTokens = out.usage?.input_tokens ?? 0;
      return {
        answers: checkAnswers(questions, picked),
        inputTokens,
        outputTokens: out.usage?.output_tokens ?? 0,
        costUsd: (inputTokens * JEV_USD_PER_M_INPUT) / 1e6,
      };
    },
  };
}

/** Jev, or nothing: without a key there is no judge. */
export function chooseDecider(env) {
  return env.TYPESAFE_API_KEY ? jevDecider(env) : null;
}
