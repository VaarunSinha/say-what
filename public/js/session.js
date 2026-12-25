// The order of play, and what each answer does to the score. No DOM here.
import {
  GAMES, START_SUSPICION, needsComeback, suspicionChange, clampSuspicion,
} from "./engine.js";

const roundStep = (topic, round) => ({ type: "round", topic, round });

export function newSession(game, topics, startTopic) {
  const ids = GAMES[game];
  const from = Math.max(0, ids.indexOf(startTopic));
  const order = [...ids.slice(from), ...ids.slice(0, from)];
  const steps = [];
  for (const id of order) {
    if (game === "literally") {
      steps.push(roundStep(id, "try"), roundStep(id, "test"));
    } else {
      steps.push({ type: "intro", topic: id });
      steps.push(...topics[id].rounds.map((r) => roundStep(id, r.id)));
    }
  }
  return {
    game,
    order,
    steps,
    i: 0,
    records: {},
    incidents: 0,
    suspicion: START_SUSPICION,
    comebacksAdded: game !== "literally",
    done: false,
    stats: { answers: 0, ms: 0, inputTokens: 0, outputTokens: 0, audioSeconds: 0, usd: 0, provider: "" },
  };
}

export const currentStep = (session) => session.steps[session.i];

export function advance(session) {
  session.i++;
  if (session.i < session.steps.length) return;
  if (!session.comebacksAdded) {
    session.comebacksAdded = true;
    const back = session.order.filter((id) => needsComeback(session.records[id]));
    session.steps.push(...back.map((id) => roundStep(id, "comeback")));
    if (session.i < session.steps.length) return;
  }
  session.done = true;
}

export function recordFor(session, topic, round) {
  const rounds = (session.records[topic.id] ||= {});
  return (rounds[round.id] ||= { kind: round.kind, wrong: 0, passed: false });
}

/** Apply a judged answer. Returns what is needed to undo it on an objection. */
export function applyOutcome(session, topic, round, row, outcome) {
  const record = recordFor(session, topic, round);
  const before = { wrong: record.wrong, incidents: session.incidents, suspicion: session.suspicion };
  if (outcome === "right") record.passed = true;
  if (outcome === "wrong") {
    record.wrong++;
    session.incidents++;
  }
  if (session.game === "alibi") {
    session.suspicion = clampSuspicion(session.suspicion + suspicionChange(row, outcome));
  }
  return { ...before, change: session.suspicion - before.suspicion };
}

/** "That was right!": the learner gets the benefit of the doubt. */
export function undoOutcome(session, topic, round, before) {
  const record = recordFor(session, topic, round);
  record.wrong = before.wrong;
  record.passed = true;
  session.incidents = before.incidents;
  session.suspicion = before.suspicion;
}

export function addStats(session, turn) {
  const s = session.stats;
  s.answers += turn.answers || 0;
  s.ms += turn.ms || 0;
  s.inputTokens += turn.inputTokens || 0;
  s.outputTokens += turn.outputTokens || 0;
  s.audioSeconds += turn.audioSeconds || 0;
  s.usd += turn.costUsd || 0;
  if (turn.provider) s.provider = turn.provider;
}
