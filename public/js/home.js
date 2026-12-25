// The front page.
import { h, t, bi, icon, getLang } from "./ui.js";
import { renderScene } from "./scene.js";
import { topicLabel, TOPIC_IDS, GAMES } from "./engine.js";

const badge = (label) => h("span", { class: `label label-${label}` }, t(label));

/** The sentence bubble over the hero, with the little word that changes it all. */
function bubble(fixed) {
  return h(
    "div",
    { class: "say-bubble", lang: "en" },
    "I will cook ",
    fixed ? h("mark", { class: "chip chip-good" }, "for") : h("mark", { class: "chip chip-gap" }, "___"),
    " my family.",
  );
}

/** Loops between the wrong sentence and the right one. Returns a stop function. */
function heroDemo(topics, stage) {
  const rows = topics.cook.rows;
  const frames = [rows.find((r) => r.id === "food-try"), rows.find((r) => r.id === "eats-try")];
  let i = 0;
  const show = () => {
    const row = frames[i % 2];
    stage.replaceChildren(
      renderScene(row.art, { banner: row.banner, tone: row.outcome }),
      bubble(i % 2 === 1),
    );
    i++;
  };
  show();
  const timer = setInterval(show, 4200);
  return () => clearInterval(timer);
}

function gameCard({ name, pitch, art, chips, session, onPlay, tone }) {
  const inProgress = session && !session.done && session.i > 0;
  return h(
    "article",
    { class: `game-card game-card-${tone}` },
    h("div", { class: "game-art" }, renderScene(art)),
    h(
      "div",
      { class: "game-body" },
      h("h3", { lang: "en" }, name),
      bi(pitch, { cls: "pitch" }),
      h("ul", { class: "chips" }, chips),
      h(
        "div",
        { class: "row" },
        h(
          "button",
          { class: "btn btn-violet", type: "button", onclick: () => onPlay({ resume: inProgress }) },
          t(inProgress ? "resume" : "play"),
          icon("arrow"),
        ),
        inProgress
          ? h("button", { class: "btn btn-soft", type: "button", onclick: () => onPlay({ resume: false }) }, t("startOver"))
          : null,
      ),
    ),
  );
}

export function renderHome({ topics, sessions, play, clear }) {
  const stage = h("div", { class: "hero-stage" });
  const stop = heroDemo(topics, stage);
  const rows = (id) => topics[id].rows;

  const topicChips = (game) =>
    GAMES[game].map((id) => {
      const record = sessions[game]?.records?.[id];
      const label = record ? topicLabel(record) : null;
      return h(
        "li",
        null,
        h(
          "button",
          { class: "topic-chip", type: "button", onclick: () => play(game, { topic: id }) },
          h("span", { lang: "en" }, topics[id].title),
          label ? badge(label) : null,
        ),
      );
    });

  const how = ["how1", "how2", "how3"].map((key, i) =>
    h("li", null, h("span", { class: "how-num" }, String(i + 1)), bi(key, { tag: "h3" }), bi(`${key}Body`)),
  );

  const cleared = h("span", { class: "footer-note", role: "status" });
  const english = t("footer", null, "en");

  const el = h(
    "main",
    { class: "home" },
    h(
      "section",
      { class: "hero panel" },
      h("p", { class: "eyebrow" }, t("heroEyebrow")),
      h("h1", { lang: "en" }, "Speak English.", h("br"), "Watch what you really said."),
      getLang() === "en" ? null : h("p", { class: "hero-local" }, t("tagline")),
      h(
        "div",
        { class: "row row-center" },
        h("button", { class: "btn btn-white btn-big", type: "button", onclick: () => play("literally", {}) }, icon("mic"), t("play")),
        h("button", { class: "btn btn-glass btn-big", type: "button", onclick: () => play("alibi", {}) }, t("heroSecond")),
      ),
      stage,
    ),
    h(
      "section",
      { class: "section" },
      h("p", { class: "eyebrow eyebrow-dark" }, t("gamesEyebrow")),
      bi("gamesTitle", { tag: "h2" }),
      h(
        "div",
        { class: "games" },
        gameCard({
          name: "Literally",
          pitch: "literallyPitch",
          art: rows("throw").find((r) => r.id === "at-try").art,
          chips: topicChips("literally"),
          session: sessions.literally,
          onPlay: (opts) => play("literally", opts),
          tone: "light",
        }),
        gameCard({
          name: "Alibi",
          pitch: "alibiPitch",
          art: rows("alibi-past-simple").find((r) => r.id === "future").art,
          chips: topicChips("alibi"),
          session: sessions.alibi,
          onPlay: (opts) => play("alibi", opts),
          tone: "dark",
        }),
      ),
    ),
    h(
      "section",
      { class: "section" },
      h("p", { class: "eyebrow eyebrow-dark" }, t("howEyebrow")),
      bi("howTitle", { tag: "h2" }),
      h("ol", { class: "how" }, how),
    ),
    h(
      "footer",
      { class: "footer" },
      h("p", null, t("footer")),
      getLang() === "en" ? null : h("p", { lang: "en" }, english),
      TOPIC_IDS.some((id) => sessions.literally?.records?.[id] || sessions.alibi?.records?.[id])
        ? h(
            "button",
            {
              class: "linkish",
              type: "button",
              onclick: () => {
                clear();
                cleared.textContent = t("cleared");
              },
            },
            t("clear"),
          )
        : null,
      cleared,
    ),
  );
  return { el, stop };
}
