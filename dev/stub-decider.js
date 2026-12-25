// A keyword stand-in for the decision model, so the game can be clicked through
// offline. It is NOT a grammar judge: never deploy it, never quote its accuracy.

const has = (s, re) => re.test(s);

const PAST = /\b(was|were|went|ate|watched|had|did|didn't|saw|came|took|left|washed|cooked|played|slept|read|got|made|met|ran|finished|stayed|talked|phoned|called|sat|drank)\b/;
const FUTURE = /\b(will|won't|'ll|going to)\b|'ll\b/;
const PRESENT = /\b(am|is|are|go|goes|eat|eats|watch|watches|sleep|sleeps|do|does|play|plays|cook|cooks|take|takes|leave|leaves|wash|washes)\b|'m\b/;
const PEOPLE = "(?:(?:my|the|your|a) )?(?:family|mum|mom|dad|grandma|grandmother|nani|friends?|brother|sister|parents|everyone|them|him|her|you)";

const rules = {
  language: (s) => (has(s, /\b(hola|estoy|soy|mi |para|hai|hoon|mera|meri|mujhe)\b/) ? "another_language" : "english"),
  shape: (s) =>
    s.split(" ").length >= 2 && (has(s, /\b(was|were|am|is|are|had|has|have|did|will)\b|\w+ed\b|'m\b|'d\b|\b(went|ate|took|left|saw|came|ran|read|got|sat|slept|made)\b/) || has(s, /^(i|we|they|he|she|my \w+) (\w+ly )?(eat|watch|sleep|cook|play|go|do|read)s?\b/))
      ? "full_sentence"
      : "fragment",

  role: (s) => {
    if (has(s, new RegExp(`\\bwith ${PEOPLE}`))) return "cooks_with_you";
    if (has(s, new RegExp(`\\bfor ${PEOPLE}`)) || has(s, new RegExp(`\\bcook(?:s|ed|ing)? ${PEOPLE} (?:a |some |an )?(?:nice |good )?(?:dinner|lunch|food|meal|pizza|rice)`))) return "eats_it";
    if (has(s, new RegExp(`\\bto ${PEOPLE}`))) return "said_to";
    if (has(s, new RegExp(`\\bcook(?:s|ed|ing)? ${PEOPLE}`))) return "food";
    return "nobody_named";
  },
  who: (s) =>
    has(s, /grandma|grandmother|nani/) ? "grandma" : has(s, /friend/) ? "friend" : has(s, /family|mum|mom|dad|brother|sister|parents/) ? "family" : "other",

  subject: (s) => (has(s, /^(?:yes |no )?(i|i'm)\b/) ? "I" : s.split(" ").length <= 2 ? "none" : "something_else"),
  ending: (s) => (has(s, /\b(bored|tired|surprised|excited)\b/) ? "ed" : has(s, /\b(boring|tiring|surprising|exciting)\b/) ? "ing" : "none"),
  feeling: (s) => (has(s, /\bbor/) ? "bored" : has(s, /\btir|sleepy|exhaust/) ? "tired" : has(s, /surpri|shock/) ? "surprised" : "other"),

  phrase: (s) => {
    const m = s.match(/\blook(?:s|ing|ed)?(?: (\w+))?/);
    if (!m) return "other_words";
    if (["at", "for", "after"].includes(m[1])) return m[1];
    if (["tired", "happy", "good", "up", "into", "like", "sad", "bored"].includes(m[1])) return "other_words";
    return "no_small_word";
  },

  aim: (s) => {
    const thrown = "(?:throw|throws|throwing|threw)";
    if (has(s, new RegExp(`\\b${thrown} (?:my |the |your )?(?:grandma|grandmother|brother|dad|mum|him|her|you|friend)(?: (?:at|to)\\b|$)`))) return "threw_a_person";
    if (has(s, /\bat (?:my |the |your )?\w+/)) return "at";
    if (has(s, /\bto (?:my |the |your )?(?:grandma|grandmother|brother|dad|mum|him|her|you|friend|kid)/)) return "to";
    if (has(s, new RegExp(`\\b${thrown} (?:(?:my |the |your )?(?:grandma|grandmother|brother|dad|mum|friend)|him|her|you) (?:the|a) `))) return "to";
    return "nobody_named";
  },

  tense: (s) =>
    has(s, FUTURE) ? "future" : has(s, /\b(am|did) (went|ate|go)\b|\bgoed\b|\beated\b/) ? "unclear" : has(s, PAST) ? "past" : has(s, PRESENT) ? "present" : "unclear",
  place: (s) => ["home", "park", "cinema", "restaurant", "office", "party"].find((p) => s.includes(p)) || "other",
  activity: (s) =>
    has(s, /watch|film|movie|tv/) ? "watch" : has(s, /\b(eat|ate|eating|pizza|dinner|food)\b/) ? "eat" : has(s, /sleep|slept/) ? "sleep" : has(s, /cook/) ? "cook" : "other",
  cake: (s) =>
    has(s, /^(?:when [^,]*? (?:arrived|came) )?i\b.*\b(ate|eat|eaten|eating|took|taken|stole|stolen)\b.*\bcake\b|^i (had )?(ate|eaten|took|taken) (it|the cake)/) && !has(s, /\b(not|didn't|never)\b/)
      ? "speaker_had_the_cake"
      : "no_such_claim",

  form: (s) => {
    if (has(s, /\b(was|were) \w+ing\b/)) return "was_were_ing";
    if (has(s, FUTURE)) return "future";
    if (has(s, /\b(am|is|are) \w+ing\b|'m \w+ing\b/)) return "present";
    if (has(s, /\b(was|were) (at|in|on|home|tired|with|there|bored|happy)\b/)) return "state_only";
    if (has(s, PAST)) return "simple_past";
    return "present";
  },
  agreement: (s) => (has(s, /\b(i|he|she|it) were\b|\b(they|we|you|parents) was\b/) ? "mismatched" : "matches"),

  order: (s) => {
    const main = s.replace(/^when .*?\b(arrived|came)\b ?/, "");
    if (has(main, /\b(has|have)\b/)) return "has_or_have";
    if (has(main, /(\bhad|'d) (already )?(left|gone|taken|eaten|washed|run|finished|stolen)\b/)) return "had_before";
    if (has(main, /\b(left|went|took|ate|washed|ran|finished|stole)\b/)) return "simple_past";
    return "other";
  },
  action: (s) => {
    const main = s.replace(/^when .*?\b(arrived|came)\b ?/, "");
    return has(main, /\b(left|gone|went|ran|escaped|leave)\b/) ? "leave" : has(main, /\b(took|taken|ate|eaten|stole|stolen|finished)\b/) ? "take_or_eat" : has(main, /wash|clean/) ? "wash" : "other";
  },
};

export const stubDecider = {
  id: "stub",
  async ask(state, questions) {
    const quoted = state.match(/exactly as said: (".*")$/m)?.[1] ?? '""';
    const s = JSON.parse(quoted).toLowerCase().replace(/[’]/g, "'").replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
    const answers = {};
    for (const [id, q] of Object.entries(questions)) {
      const picked = rules[id]?.(s);
      answers[id] = picked && Object.hasOwn(q.options, picked) ? picked : Object.keys(q.options).at(-1);
    }
    return { answers, inputTokens: 0, outputTokens: 0, costUsd: 0 };
  },
};
