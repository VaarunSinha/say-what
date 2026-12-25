// The game screens: a chapter intro, a round, and the results.
import { h, t, bi, icon, getLang } from "./ui.js";
import { renderScene, preloadTopic } from "./scene.js";
import { createMic, micSupported } from "./mic.js";
import { sfx } from "./sound.js";
import * as api from "./api.js";
import { MAX_SENTENCE, topicLabel, endingKey } from "./engine.js";
import { currentStep, advance, recordFor, applyOutcome, undoOutcome, addStats } from "./session.js";
import { load, save } from "./store.js";

const NOTICES = {
  silence: "silence",
  micBlocked: "micBlocked",
  too_long: "tooLong",
  speech_unavailable: "speechDown",
  model_unavailable: "modelDown",
  server_error: "modelDown",
  offline: "modelDown",
  too_fast: "tooFast",
  daily_limit: "dailyLimit",
  budget: "dailyLimit",
};

const alibi = (session) => session.game === "alibi";

function detectiveFor(suspicion) {
  if (suspicion <= 30) return "detective-satisfied";
  if (suspicion <= 69) return "detective-suspicious";
  return "detective-pointing";
}

function roundScene(session, round) {
  if (!alibi(session)) return round.scene;
  return {
    bg: "interrogation-room",
    layers: [{ img: detectiveFor(session.suspicion), x: 50, w: 58, anim: "pop" }],
  };
}

/** The picture for a verdict, or null to leave the round's scene up. */
function verdictScene(session, topic, round, row, picks) {
  if (!row?.art) return null;
  let art = row.art;
  if (art === "$flashback") {
    const { place, activity } = topic.flashback;
    art = {
      bg: place[picks?.place] || place.other,
      layers: activity[picks?.activity] || activity.other,
    };
  } else if (art.bg === "$round") {
    art = { ...art, bg: round.scene.bg };
  }
  return renderScene(art, {
    banner: row.banner,
    tone: row.outcome,
    dim: row.dim,
    flashback: row.art === "$flashback",
  });
}

function meterBar(session) {
  if (!alibi(session)) {
    return h("div", { class: "incidents", title: t("incidents") }, h("span", null, "?!"), h("b", null, String(session.incidents)));
  }
  const value = session.suspicion;
  return h(
    "div",
    { class: "suspicion", role: "meter", "aria-valuenow": value, "aria-valuemin": 0, "aria-valuemax": 100, "aria-label": t("suspicion") },
    h("span", null, t("suspicion")),
    h("b", null, `${value}%`),
    h("i", null, h("u", { style: `width:${value}%` })),
  );
}

function topBar(session, topic, goHome) {
  const rounds = session.steps.filter((s) => s.type === "round");
  const done = session.steps.slice(0, session.i).filter((s) => s.type === "round").length;
  const count = t("count", { i: Math.min(done + 1, rounds.length), n: rounds.length });
  return h(
    "div",
    { class: "play-top" },
    h("button", { class: "round-btn", type: "button", "aria-label": t("home"), onclick: goHome }, icon("back")),
    h(
      "div",
      { class: "play-title" },
      h("b", { lang: "en" }, `${alibi(session) ? "Alibi" : "Literally"} · ${topic.title}`),
      h("span", null, count),
      h("i", null, h("u", { style: `width:${(done / rounds.length) * 100}%` })),
    ),
    meterBar(session),
  );
}

function renderIntro(ctx, topic) {
  const { session, redraw, goHome } = ctx;
  const chapter = session.order.indexOf(topic.id) + 1;
  const first = topic.id === "alibi-past-simple";
  const line = topic.intro || "opening";
  return h(
    "main",
    { class: "play play-alibi" },
    topBar(session, topic, goHome),
    h(
      "section",
      { class: "panel panel-night intro" },
      h("p", { class: "eyebrow" }, t("chapter", { i: chapter, n: session.order.length })),
      h("h2", { lang: "en" }, topic.title),
      h(
        "div",
        { class: "intro-stage" },
        renderScene({
          bg: first ? "cake-room" : "interrogation-room",
          layers: first
            ? [{ img: "detective-satisfied", x: 30, w: 52, anim: "pop" }, { img: "empty-plate", x: 74, w: 28, y: -4, anim: "drop" }]
            : [{ img: detectiveFor(session.suspicion), x: 50, w: 56, anim: "pop" }],
        }),
      ),
      h("div", { class: "speech" }, h("small", null, t("detective")), bi(line, { englishFirst: true })),
      h(
        "button",
        {
          class: "btn btn-white btn-big",
          type: "button",
          onclick: () => {
            advance(session);
            save();
            redraw();
          },
        },
        t(first ? "startQuestions" : "continue"),
      ),
    ),
  );
}

function renderRound(ctx, step) {
  const { session, topics, redraw, goHome } = ctx;
  const topic = topics[step.topic];
  const round = topic.rounds.find((r) => r.id === step.round);
  const data = load();
  let attempts = 0;
  let typing = data.typeMode || !micSupported();
  let token = 0; // ignores replies that arrive after the learner moved on

  preloadTopic(topic);

  const top = h("div", null, topBar(session, topic, goHome));
  const stage = h("div", { class: "stage" });
  const card = h("div", { class: "talk", "aria-live": "polite" });

  const tag = h("span", { class: `tag tag-${round.kind}` }, t(`${round.kind}Tag`));
  const situation = alibi(session)
    ? h("div", { class: "speech" }, h("small", null, t("detective")), bi(round.situation, { englishFirst: true, cls: "situation" }))
    : bi(round.situation, { cls: "situation" });

  const showScene = (scene) => {
    stage.replaceChildren(scene || renderScene(roundScene(session, round)));
  };

  const show = (...children) => {
    card.replaceChildren(tag, ...children.filter(Boolean));
  };

  const next = () => {
    advance(session);
    save();
    if (session.done) sfx("finish");
    redraw();
  };

  const button = (label, onclick, cls = "btn-violet", withArrow = false) =>
    h("button", { class: `btn ${cls}`, type: "button", onclick }, label, withArrow ? icon("arrow") : null);

  const sayBubble = (sentence, labelKey) =>
    h("figure", { class: "heard" }, h("figcaption", null, t(labelKey)), h("blockquote", { lang: "en" }, sentence));

  function ask(notice) {
    token++;
    if (session.held) {
      delete session.held;
      save();
    }
    showScene();
    const note = notice ? bi(notice, { cls: "notice", vars: { verb: topic.verb } }) : null;
    let input;

    if (typing) {
      const field = h("input", {
        type: "text",
        lang: "en",
        maxlength: MAX_SENTENCE,
        placeholder: t("placeholder"),
        "aria-label": t("placeholder"),
        autocomplete: "off",
        autocorrect: "off",
        autocapitalize: "off",
        spellcheck: "false",
        enterkeyhint: "send",
      });
      input = h(
        "form",
        {
          class: "typed",
          onsubmit: (e) => {
            e.preventDefault();
            if (field.value.trim()) submit(field.value.trim());
          },
        },
        field,
        h("button", { class: "btn btn-violet", type: "submit" }, t("submit")),
      );
      queueMicrotask(() => field.focus({ preventScroll: true }));
    } else {
      input = createMic({
        onClip: hear,
        onNotice: (key) => {
          if (key === "micBlocked") typing = true;
          ask(NOTICES[key]);
        },
      });
    }

    const toggle = micSupported()
      ? h(
          "button",
          {
            class: "linkish",
            type: "button",
            onclick: () => {
              typing = !typing;
              data.typeMode = typing;
              save();
              ask();
            },
          },
          icon(typing ? "mic" : "keyboard"),
          t(typing ? "speakInstead" : "typeInstead"),
        )
      : null;

    let stuck = null;
    if (round.kind === "try" && round.hint) {
      stuck = h(
        "button",
        {
          class: "linkish",
          type: "button",
          onclick: () => stuck.replaceWith(h("p", { class: "hint", lang: "en" }, round.hint)),
        },
        icon("bulb"),
        t("stuck"),
      );
    }

    show(situation, note, input, h("div", { class: "row row-between" }, stuck || h("span"), toggle));
  }

  async function hear(blob, seconds) {
    const mine = ++token;
    show(situation, working());
    let heard;
    try {
      heard = await api.transcribe(blob, seconds);
    } catch (error) {
      if (mine !== token) return;
      if (error.code === "speech_unavailable") typing = true;
      return ask(NOTICES[error.code] || "speechDown");
    }
    if (mine !== token) return;
    addStats(session, { ms: heard.ms, audioSeconds: heard.seconds, costUsd: heard.costUsd });
    save();
    if (!heard.text) return ask("silence");
    show(
      situation,
      sayBubble(heard.text, "heard"),
      h(
        "div",
        { class: "stack" },
        button(t("confirm"), () => submit(heard.text)),
        // A mishearing is never a mistake: nothing is recorded.
        button(t("retry"), () => ask(), "btn-soft"),
      ),
    );
  }

  const working = () =>
    h("div", { class: "working" }, h("span", { class: "dots" }, h("i"), h("i"), h("i")), t("working"));

  async function submit(sentence) {
    const mine = ++token;
    show(situation, sayBubble(sentence, "youSaid"), working());
    let result;
    try {
      result = await api.judge(topic.id, round.id, sentence);
    } catch (error) {
      if (mine !== token) return;
      return show(
        situation,
        sayBubble(sentence, "youSaid"),
        bi(NOTICES[error.code] || "modelDown", { cls: "notice" }),
        h("div", { class: "stack" }, button(t("tryAgain"), () => submit(sentence)), button(t("retry"), () => ask(), "btn-soft")),
      );
    }
    if (mine !== token) return;
    verdict(sentence, result);
  }

  function verdict(sentence, result) {
    attempts++;
    const row = topic.rows.find((r) => r.id === result.rowId);
    const outcome = result.outcome;
    addStats(session, {
      answers: 1,
      ms: result.ms,
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      costUsd: result.costUsd,
      provider: result.provider,
    });
    const before = applyOutcome(session, topic, round, row, outcome);
    // Kept until the learner moves on, so a reload or a language switch
    // shows this verdict again and can't score the same answer twice.
    session.held = { i: session.i, attempts, sentence, result, before };
    save();
    showVerdict(session.held);
    // Only for a new answer, not when a reload shows the same verdict again.
    sfx(alibi(session) && before.change > 0 ? "suspect" : outcome);
  }

  function showDisputed(sentence) {
    top.replaceChildren(topBar(session, topic, goHome));
    // The joke was on a sentence the learner says was right, so take it down.
    showScene(renderScene(roundScene(session, round)));
    show(sayBubble(sentence, "youSaid"), bi("objectSaved", { cls: "line" }), h("div", { class: "stack" }, button(t("next"), next)));
  }

  function showVerdict({ sentence, result, before }) {
    const row = topic.rows.find((r) => r.id === result.rowId);
    const outcome = result.outcome;
    const record = recordFor(session, topic, round);
    top.replaceChildren(topBar(session, topic, goHome));
    showScene(verdictScene(session, topic, round, row, result.picks) || renderScene(roundScene(session, round)));

    const special = result.rowId.startsWith("@") ? result.rowId.slice(1) : null;
    const lineKey = special === "unclear" && alibi(session) ? "unclearAlibi" : special;
    const line = row?.line || lineKey;
    const headingKey = { right: "headingRight", wrong: "headingWrong", off: "headingOff" }[outcome];
    const gaveUp = outcome === "wrong" && record.wrong >= 2;

    const after = [];
    if (outcome === "right") {
      after.push(button(t("next"), next));
    } else if (gaveUp) {
      after.push(button(t("next"), next));
    } else {
      after.push(button(t("tryAgain"), () => ask()));
      if (outcome === "off" && attempts >= 2) after.push(button(t("skip"), next, "btn-soft"));
    }

    const objection =
      outcome === "wrong"
        ? h(
            "button",
            {
              class: "linkish objection",
              type: "button",
              onclick: () => {
                undoOutcome(session, topic, round, before);
                session.held.disputed = true;
                save();
                api.sendFeedback(topic.id, round.id, sentence, result.rowId).catch(() => {});
                showDisputed(sentence);
              },
            },
            t("object"),
          )
        : null;

    let moveOn = "moveOnLast";
    if (round.kind !== "comeback") moveOn = alibi(session) ? "moveOnAlibi" : "moveOn";

    show(
      h(
        "div",
        { class: `verdict verdict-${outcome}` },
        h("h2", null, t(headingKey)),
        alibi(session) && before.change
          ? h("span", { class: `delta ${before.change > 0 ? "delta-up" : "delta-down"}` }, `${before.change > 0 ? "+" : "−"}${Math.abs(before.change)}`)
          : null,
      ),
      sayBubble(sentence, "youSaid"),
      line ? bi(line, { cls: "line", englishFirst: alibi(session), vars: { verb: topic.verb } }) : null,
      row?.extra ? bi(row.extra, { cls: "extra" }) : null,
      round.kind === "try" && outcome !== "off"
        ? h("aside", { class: "rule" }, h("small", null, t("ruleTitle")), bi(topic.rule))
        : null,
      gaveUp
        ? h(
            "aside",
            { class: "model" },
            h("small", null, t("model")),
            round.say.map((s) => h("p", { lang: "en" }, s)),
            bi(moveOn),
          )
        : outcome === "wrong"
          ? bi("fix", { cls: "notice" })
          : null,
      h("div", { class: "stack" }, after),
      objection,
    );
    card.querySelector(".stack .btn")?.focus({ preventScroll: true });
    if (window.matchMedia("(max-width: 899px)").matches) {
      stage.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (result.provider === "stub" && !card.querySelector(".stub-note")) {
      card.append(h("p", { class: "stub-note" }, t("stubNote")));
    }
  }

  const held = session.held?.i === session.i ? session.held : null;
  if (!held) ask();
  else {
    attempts = held.attempts;
    if (held.disputed) showDisputed(held.sentence);
    else showVerdict(held);
  }

  return h(
    "main",
    { class: `play play-${session.game}` },
    top,
    h("section", { class: `panel board ${alibi(session) ? "panel-night" : ""}` }, stage, card),
  );
}

function statsCard(session) {
  const s = session.stats;
  if (!s.answers) return null;
  const rows = [
    ["statAnswers", String(s.answers)],
    ["statTime", `${(s.ms / s.answers / 1000).toFixed(2)} s`],
    ["statUnits", `${s.inputTokens} / ${s.outputTokens} · ${s.audioSeconds.toFixed(1)} s`],
    ["statCost", `$${s.usd.toFixed(5)}`],
  ];
  return h(
    "aside",
    { class: "stats" },
    h("small", null, t("underHood")),
    h("dl", null, rows.map(([key, value]) => h("div", null, h("dt", null, t(key)), h("dd", null, value)))),
    h("p", null, s.provider === "stub" ? t("stubNote") : s.provider),
  );
}

function renderResults(ctx) {
  const { session, topics, goHome, restart } = ctx;
  const isAlibi = alibi(session);
  const note = h("p", { class: "footer-note", role: "status" });
  const shareText = isAlibi
    ? t("shareAlibi", { n: session.suspicion })
    : t("shareLiterally", { n: session.incidents });

  async function share() {
    const text = `${shareText} ${location.origin}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        note.textContent = t("copied");
      }
    } catch {
      note.textContent = text;
    }
  }

  const table = h(
    "table",
    null,
    h("thead", null, h("tr", null, h("th", null, t("topic")), h("th", null, t("result")))),
    h(
      "tbody",
      null,
      session.order.map((id) => {
        const label = topicLabel(session.records[id]);
        return h("tr", null, h("td", { lang: "en" }, topics[id].title), h("td", null, h("span", { class: `label label-${label}` }, t(label))));
      }),
    ),
  );

  const hero = isAlibi
    ? [
        h("p", { class: "eyebrow" }, t("suspicion")),
        h("p", { class: "big-number" }, `${session.suspicion}%`),
        h(
          "div",
          { class: "intro-stage" },
          renderScene({
            bg: "interrogation-room",
            layers: [{ img: detectiveFor(session.suspicion), x: 50, w: 58, anim: "pop" }],
          }),
        ),
        h("div", { class: "speech" }, h("small", null, t("detective")), bi(endingKey(session.suspicion), { englishFirst: true })),
      ]
    : [
        h("p", { class: "eyebrow" }, t("incidents")),
        h("p", { class: "big-number" }, String(session.incidents)),
        h(
          "div",
          { class: "intro-stage" },
          renderScene({
            bg: "living-room",
            layers: [
              { img: "grandma-happy", x: 20, w: 38, anim: "pop" },
              { img: "friend-happy", x: 80, w: 38, anim: "pop" },
              { img: "you-happy", x: 50, w: 46, anim: "pop" },
              { confetti: true },
            ],
          }),
        ),
      ];

  return h(
    "main",
    { class: `play play-${session.game}` },
    h(
      "section",
      { class: `panel results ${isAlibi ? "panel-night" : ""}` },
      bi("resultsTitle", { tag: "h2" }),
      hero,
      h("div", { class: "row row-center" },
        h("button", { class: "btn btn-white btn-big", type: "button", onclick: share }, t("share")),
        h("button", { class: "btn btn-glass btn-big", type: "button", onclick: restart }, t("again")),
      ),
      note,
    ),
    h("section", { class: "after" }, table, statsCard(session),
      h("button", { class: "btn btn-soft", type: "button", onclick: goHome }, t("home"))),
    getLang() === "en" ? null : h("p", { class: "footer-note", lang: "en" }, t(isAlibi ? "shareAlibi" : "shareLiterally", { n: isAlibi ? session.suspicion : session.incidents }, "en")),
  );
}

export function renderPlay(ctx) {
  const { session, topics } = ctx;
  if (session.done) return renderResults(ctx);
  const step = currentStep(session);
  return step.type === "intro" ? renderIntro(ctx, topics[step.topic]) : renderRound(ctx, step);
}
