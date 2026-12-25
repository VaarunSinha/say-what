// Topic files are bundled into the Worker, so the server never trusts questions
// sent by the page.
import cook from "../public/topics/cook.json";
import bored from "../public/topics/bored.json";
import look from "../public/topics/look.json";
import throwTopic from "../public/topics/throw.json";
import pastSimple from "../public/topics/alibi-past-simple.json";
import pastContinuous from "../public/topics/alibi-past-continuous.json";
import pastPerfect from "../public/topics/alibi-past-perfect.json";

export const TOPICS = Object.fromEntries(
  [cook, bored, look, throwTopic, pastSimple, pastContinuous, pastPerfect].map((t) => [t.id, t]),
);
