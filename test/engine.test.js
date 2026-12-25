import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import * as engine from "../public/js/engine.js";
import * as play from "../public/js/session.js";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const topics = Object.fromEntries(engine.TOPIC_IDS.map((id) => [id, read(`../public/topics/${id}.json`)]));
const strings = read("../public/i18n.json");
const threeLanguages = (entry, where) => {
  for (const lang of ["en", "hi", "es"]) assert.ok(entry?.[lang], `${where} is missing ${lang}`);
};
const artExists = (name, where) =>
  assert.ok(existsSync(new URL(`../public/art/${name}.webp`, import.meta.url)), `${where}: no art "${name}"`);
const checkLayers = (layers, where) => {
  for (const layer of layers) {
    if (layer.group) checkLayers(layer.group, where);
    else if (layer.img) artExists(layer.img, where);
  }
};

test("every screen text has English, Hindi and Spanish", () => {
  for (const [key, entry] of Object.entries(strings)) threeLanguages(entry, `i18n ${key}`);
});

test("topic files are complete: text in three languages, known answers, real art", () => {
  for (const topic of Object.values(topics)) {
    threeLanguages(topic.rule, `${topic.id} rule`);
    for (const round of topic.rounds) {
      threeLanguages(round.situation, `${topic.id}/${round.id} situation`);
      assert.ok(round.say.length, `${topic.id}/${round.id} needs a model sentence`);
      if (round.scene) {
        artExists(round.scene.bg, round.id);
        checkLayers(round.scene.layers, `${topic.id}/${round.id}`);
      }
    }
    for (const row of topic.rows) {
      const where = `${topic.id} row ${row.id}`;
      assert.ok(["right", "wrong", "off"].includes(row.outcome), where);
      threeLanguages(row.line, `${where} line`);
      for (const [q, want] of Object.entries(row.when)) {
        for (const value of [want].flat()) {
          assert.ok(Object.hasOwn(topic.questions[q].options, value), `${where}: ${q} has no option ${value}`);
        }
      }
      if (row.art && row.art !== "$flashback") {
        if (row.art.bg !== "$round") artExists(row.art.bg, where);
        checkLayers(row.art.layers, where);
      }
    }
    for (const [place, bg] of Object.entries(topic.flashback?.place || {})) artExists(bg, place);
    for (const layers of Object.values(topic.flashback?.activity || {})) checkLayers(layers, topic.id);
  }
});

test("a situation never contains the model sentence", () => {
  for (const topic of Object.values(topics)) {
    for (const round of topic.rounds) {
      const shown = engine.normalize(round.situation.en);
      for (const sentence of round.say) assert.ok(!shown.includes(engine.normalize(sentence)), `${topic.id}/${round.id}`);
    }
  }
});

test("checks that need no model", () => {
  const { cook } = topics;
  assert.equal(engine.precheck(cook, "  ...  ").rowId, "@silence");
  assert.equal(engine.precheck(cook, "cook ".repeat(60)).rowId, "@tooLong");
  assert.equal(engine.precheck(cook, "मैं खाना बनाऊँगा").rowId, "@notEnglish");
  assert.equal(engine.precheck(cook, "I love my family").rowId, "@verbMissing");
  assert.equal(engine.precheck(cook, "I'm cooking for my family"), null);
});

const answersFor = (role) => async () => ({ answers: { language: "english", role, who: "family" } });

test("wrong is only shown when both readings agree", async () => {
  const agreed = await engine.judgeSentence(topics.cook, "try", "I will cook my family", answersFor("food"));
  assert.deepEqual([agreed.outcome, agreed.rowId, agreed.asked], ["wrong", "food-family", 2]);

  const picks = ["food", "eats_it"];
  const split = await engine.judgeSentence(topics.cook, "try", "I will cook my family", async (s, q, reversed) =>
    answersFor(picks[Number(reversed)])(),
  );
  assert.deepEqual([split.outcome, split.rowId], ["off", "@unclear"]);
});

test("the picture shows whoever the learner named", () => {
  const pick = (who, round = "try") => engine.matchRow(topics.cook, round, { language: "english", role: "food", who }).rowId;
  assert.deepEqual([pick("family", "test"), pick("grandma"), pick("friend")], ["food-family", "food-grandma", "food-friend"]);
  assert.deepEqual([pick("other", "try"), pick("other", "test")], ["food-try", "food-test"]);
});

test("a right answer is judged once", async () => {
  const verdict = await engine.judgeSentence(topics.cook, "try", "I will cook for my family", answersFor("eats_it"));
  assert.deepEqual([verdict.outcome, verdict.asked], ["right", 1]);
});

test("another language is never a mistake", () => {
  const row = engine.matchRow(topics.cook, "try", { language: "another_language", role: "food" });
  assert.equal(row.outcome, "off");
});

test("suspicion moves and stays between 0 and 100", () => {
  assert.equal(engine.suspicionChange({ points: 20 }, "right"), 20);
  assert.equal(engine.suspicionChange({}, "right"), -10);
  assert.equal(engine.suspicionChange({}, "wrong"), 25);
  assert.equal(engine.suspicionChange(undefined, "off"), 0);
  assert.equal(engine.clampSuspicion(130), 100);
  assert.deepEqual([0, 30, 31, 69, 70].map(engine.endingKey), ["endingFree", "endingFree", "endingUnsure", "endingUnsure", "endingGuilty"]);
});

test("progress labels", () => {
  const r = (kind, wrong, passed) => ({ kind, wrong, passed });
  assert.equal(engine.topicLabel(undefined), "notPlayed");
  assert.equal(engine.topicLabel({ try: r("try", 0, true) }), "rightWithHints");
  assert.equal(engine.topicLabel({ try: r("try", 1, true) }), "fixedWithHelp");
  assert.equal(engine.topicLabel({ try: r("try", 1, true), test: r("test", 0, true) }), "proven");
  assert.equal(engine.topicLabel({ test: r("test", 1, true) }), "notProven");
  assert.equal(engine.topicLabel({ test: r("test", 2, false) }), "keepGoing");
  assert.equal(engine.topicLabel({ test: r("test", 2, false), comeback: r("comeback", 0, true) }), "notProven");
});

test("Literally: comebacks only for topics whose Test was missed", () => {
  const session = play.newSession("literally", topics);
  assert.equal(session.steps.length, 8);
  while (!session.done) {
    const step = play.currentStep(session);
    const topic = topics[step.topic];
    const round = topic.rounds.find((x) => x.id === step.round);
    if (step.topic === "look" && round.kind === "test") play.applyOutcome(session, topic, round, {}, "wrong");
    play.applyOutcome(session, topic, round, {}, "right");
    play.advance(session);
  }
  assert.deepEqual(session.steps.slice(8).map((s) => [s.topic, s.round]), [["look", "comeback"]]);
  assert.equal(session.incidents, 1);
});

test("Alibi: each chapter opens with the detective and ends with a comeback", () => {
  const session = play.newSession("alibi", topics);
  const rounds = session.steps.filter((s) => s.type === "round");
  assert.equal(session.steps.length - rounds.length, 3);
  for (const id of engine.GAMES.alibi) assert.equal(rounds.filter((s) => s.topic === id).at(-1).round, "comeback");
});

test("\"That was right!\" takes the mistake back", () => {
  const session = play.newSession("alibi", topics);
  const topic = topics["alibi-past-simple"];
  const round = topic.rounds[0];
  const before = play.applyOutcome(session, topic, round, {}, "wrong");
  assert.equal(session.suspicion, 65);
  play.undoOutcome(session, topic, round, before);
  assert.deepEqual([session.suspicion, session.incidents, session.records[topic.id][round.id].passed], [40, 0, true]);
});

test("owning up to the cake in correct grammar raises suspicion in every chapter", () => {
  const right = {
    "alibi-past-simple": { shape: "full_sentence", tense: "past" },
    "alibi-past-continuous": { shape: "full_sentence", form: "was_were_ing", agreement: "matches" },
    "alibi-past-perfect": { shape: "full_sentence", order: "had_before", action: "take_or_eat" },
  };
  for (const [id, answers] of Object.entries(right)) {
    const picks = { language: "english", ...answers, cake: "speaker_had_the_cake" };
    const verdict = engine.matchRow(topics[id], "test", picks);
    const row = topics[id].rows.find((r) => r.id === verdict.rowId);
    assert.equal(verdict.outcome, "right", id);
    assert.equal(engine.suspicionChange(row, verdict.outcome), 20, id);
  }
});
