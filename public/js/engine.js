// The one engine behind every topic. Pure functions, shared by the page, the
// Worker and the text test, so all three judge a sentence the same way.

export const MAX_SENTENCE = 200;
export const START_SUSPICION = 40;

export const GAMES = {
  literally: ["cook", "bored", "look", "throw"],
  alibi: ["alibi-past-simple", "alibi-past-continuous", "alibi-past-perfect"],
};
export const TOPIC_IDS = [...GAMES.literally, ...GAMES.alibi];

const LANGUAGE_QUESTION = {
  instructions: "Which language are the words in? English with grammar mistakes is still English.",
  options: {
    english: "The words are English, however badly formed",
    another_language: "Mostly Hindi, Spanish or another language, in any script",
  },
};

export function normalize(sentence) {
  return String(sentence)
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}' ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Checks that need no model. Returns a verdict, or null to go on. */
export function precheck(topic, sentence) {
  const text = String(sentence).trim();
  if (!normalize(text)) return special("silence");
  if (text.length > MAX_SENTENCE) return special("tooLong");
  // Any letter outside the Latin alphabet, or Spanish-only punctuation.
  if (/(?=\p{L})(?!\p{Script=Latin})./u.test(text) || /[¿¡ñ]/i.test(text)) return special("notEnglish");
  if (topic.verbForms) {
    const words = normalize(text).split(" ").map((w) => w.split("'")[0]);
    if (!topic.verbForms.some((v) => words.includes(v))) return special("verbMissing");
  }
  return null;
}

const special = (key) => ({ rowId: `@${key}`, outcome: "off" });

export function questionsFor(topic) {
  return { language: LANGUAGE_QUESTION, ...topic.questions };
}

export function matchRow(topic, roundId, answers) {
  if (answers.language === "another_language") return special("notEnglish");
  const row = topic.rows.find(
    (r) =>
      (!r.rounds || r.rounds.includes(roundId)) &&
      Object.entries(r.when).every(([q, want]) => [want].flat().includes(answers[q])),
  );
  return row ? { rowId: row.id, outcome: row.outcome } : special("unclear");
}

/** What the decision model is told besides the questions. */
export function stateFor(topic, roundId, sentence) {
  const round = topic.rounds.find((r) => r.id === roundId);
  return [
    "A learner of English is playing a game and answers out loud.",
    `Question asked in the game: ${JSON.stringify(round.situation.en)}`,
    `Learner's sentence, exactly as said: ${JSON.stringify(String(sentence).trim())}`,
  ].join("\n");
}

/**
 * Judge one sentence. `ask(state, questions, reversed)` calls the decision model
 * and resolves to { answers }. Before anything is called wrong, the model is
 * asked again with its choices in the opposite order; if the two readings lead
 * to different results, the learner gets the benefit of the doubt.
 */
export async function judgeSentence(topic, roundId, sentence, ask) {
  const early = precheck(topic, sentence);
  if (early) return { ...early, answers: null, asked: 0 };

  const state = stateFor(topic, roundId, sentence);
  const questions = questionsFor(topic);
  const first = await ask(state, questions, false);
  const verdict = matchRow(topic, roundId, first.answers);
  if (verdict.outcome !== "wrong") return { ...verdict, answers: first.answers, asked: 1 };

  const second = await ask(state, questions, true);
  const again = matchRow(topic, roundId, second.answers);
  if (again.rowId !== verdict.rowId) {
    return { ...special("unclear"), answers: first.answers, asked: 2, disagreed: true };
  }
  return { ...verdict, answers: first.answers, asked: 2 };
}

/** Change in the detective's suspicion for one answer. */
export function suspicionChange(row, outcome) {
  if (row && typeof row.points === "number") return row.points;
  if (outcome === "right") return -10;
  if (outcome === "wrong") return 25;
  return 0;
}

export const clampSuspicion = (n) => Math.max(0, Math.min(100, n));

export function endingKey(suspicion) {
  if (suspicion <= 30) return "endingFree";
  if (suspicion <= 69) return "endingUnsure";
  return "endingGuilty";
}

/**
 * Progress label for a topic.
 * `record` maps round id to { kind, wrong, passed }.
 */
export function topicLabel(record) {
  const rounds = Object.values(record || {});
  if (!rounds.length) return "notPlayed";
  const unaided = rounds.filter((r) => r.kind !== "try");
  const judged = unaided.length ? unaided : rounds;
  const firstTime = judged.every((r) => r.passed && r.wrong === 0);
  if (firstTime) return unaided.length ? "proven" : "rightWithHints";
  // "Still learning" only while the latest try without hints has not come right.
  if (!judged.at(-1).passed) return "keepGoing";
  return unaided.length ? "notProven" : "fixedWithHelp";
}

/** A Literally topic comes back at the end only if its Test was missed. */
export function needsComeback(record) {
  const test = record?.test;
  return !!test && (!test.passed || test.wrong > 0);
}
