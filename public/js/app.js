// Loads the topic files, then switches between the front page and a game.
import { h, t, icon, setLang, setStrings, getLang, LANGS } from "./ui.js";
import { TOPIC_IDS, GAMES } from "./engine.js";
import { load, save, clearResults } from "./store.js";
import { newSession } from "./session.js";
import { renderHome } from "./home.js";
import { renderPlay } from "./play.js";
import { releaseMic } from "./mic.js";
import { sfx, soundOn, setSound } from "./sound.js";

const root = document.getElementById("app");
const data = load();
const topics = {};
let cleanup = null;

const gameFromHash = () => {
  const game = location.hash.replace("#/", "");
  return Object.hasOwn(GAMES, game) ? game : null;
};

function goHome() {
  if (location.hash) location.hash = "";
  else render();
}

function play(game, { topic, resume } = {}) {
  const session = data.sessions[game];
  const keep = session && !session.done && (topic ? session.steps[session.i]?.topic === topic : resume !== false);
  if (!keep) data.sessions[game] = newSession(game, topics, topic);
  save();
  if (gameFromHash() === game) render();
  else location.hash = `#/${game}`;
}

function header() {
  return h(
    "header",
    { class: "top" },
    h(
      "button",
      { class: "brand", type: "button", onclick: goHome, "aria-label": "Say What? home" },
      h("span", { lang: "en" }, "say what"),
      h("i", { "aria-hidden": "true" }, "?!"),
    ),
    h(
      "div",
      { class: "top-right" },
      soundButton(),
      langSwitch(),
    ),
  );
}

function soundButton() {
  const button = h("button", { class: "sound", type: "button", "aria-label": t("sound"), title: t("sound") });
  const paint = () => {
    button.setAttribute("aria-pressed", String(soundOn()));
    button.replaceChildren(icon(soundOn() ? "soundOn" : "soundOff"));
  };
  button.onclick = () => {
    setSound(!soundOn());
    paint();
    sfx("tap");
  };
  paint();
  return button;
}

function langSwitch() {
  return h(
    "div",
      { class: "langs", role: "group", "aria-label": t("language") },
      LANGS.map((l) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": String(l.id === getLang()),
            title: l.name,
            lang: l.id,
            onclick: () => {
              setLang(l.id);
              data.lang = l.id;
              save();
              render();
            },
          },
          l.label,
        ),
      ),
  );
}

// A soft click for every button. The mic button is left out so it stays off the recording.
document.addEventListener("click", (e) => {
  if (e.target.closest?.(".btn, .linkish, .langs button")) sfx("tap");
});

function render() {
  cleanup?.();
  cleanup = null;
  const game = gameFromHash();
  let view;

  if (game) {
    // A link straight to a game starts one.
    if (!data.sessions[game]) data.sessions[game] = newSession(game, topics);
    view = renderPlay({
      session: data.sessions[game],
      topics,
      goHome,
      redraw: () => {
        render();
        window.scrollTo({ top: 0 });
      },
      restart: () => {
        data.sessions[game] = newSession(game, topics);
        save();
        render();
        window.scrollTo({ top: 0 });
      },
    });
  } else {
    releaseMic();
    const home = renderHome({
      topics,
      sessions: data.sessions,
      play,
      clear: () => {
        clearResults();
      },
    });
    view = home.el;
    cleanup = home.stop;
  }
  root.replaceChildren(header(), view);
  document.body.classList.toggle("is-playing", !!game);
}

async function getJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function start() {
  const preferred = data.lang || (navigator.language || "en").slice(0, 2);
  setLang(preferred);
  const [strings, ...files] = await Promise.all([
    getJson("/i18n.json"),
    ...TOPIC_IDS.map((id) => getJson(`/topics/${id}.json`)),
  ]);
  setStrings(strings);
  for (const topic of files) topics[topic.id] = topic;

  // Saved games from an older set of topic files are dropped, not patched.
  for (const [game, session] of Object.entries(data.sessions)) {
    const fits = session.steps?.every((s) => topics[s.topic]?.rounds.some((r) => s.type === "intro" || r.id === s.round));
    if (!fits) delete data.sessions[game];
  }

  window.addEventListener("hashchange", () => {
    render();
    window.scrollTo({ top: 0 });
  });
  document.addEventListener("visibilitychange", () => document.hidden && releaseMic());
  render();
}

start().catch((error) => {
  console.error(error);
  root.replaceChildren(h("p", { class: "boot" }, "Something didn't load. Refresh the page to try again."));
});
