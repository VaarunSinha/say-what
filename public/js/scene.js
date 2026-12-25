// Draws a scene: background, then character and prop layers, then a banner.
// x = centre (% of width), w = width (% of width), y = lift from the bottom (%).
import { h, t, getLang } from "./ui.js";

const src = (name) => `/art/${name}.webp`;

function placed(layer, cls) {
  return h("div", {
    class: `layer ${cls}`,
    style: `left:${layer.x}%;width:${layer.w}%;bottom:${layer.y ?? 0}%`,
  });
}

function renderLayer(layer, index) {
  if (layer.zzz) {
    return h(
      "div",
      { class: "zzz", style: `left:${layer.x}%;bottom:${layer.y}%`, "aria-hidden": "true" },
      h("span", null, "z"), h("span", null, "z"), h("span", null, "Z"),
    );
  }
  if (layer.confetti) {
    const colors = ["#ff2d55", "#ffd23f", "#00c2a8", "#7429ff", "#ffffff"];
    return h(
      "div",
      { class: "confetti", "aria-hidden": "true" },
      Array.from({ length: 28 }, (_, i) =>
        h("i", { style: `left:${(i * 37) % 100}%;background:${colors[i % colors.length]};animation-delay:${(i % 9) * 0.09}s` }),
      ),
    );
  }
  if (layer.group) {
    const el = placed(layer, "group");
    el.append(h("div", { class: `anim anim-${layer.anim || "none"}` }, layer.group.map(renderLayer)));
    return el;
  }
  const el = placed(layer, `art-${layer.img}`);
  el.append(
    h("img", {
      class: `anim anim-${layer.anim || "none"}`,
      style: `animation-delay:${index * 60}ms`,
      src: src(layer.img),
      alt: "",
      draggable: "false",
    }),
  );
  return el;
}

/** `banner` is { en, hi, es }; `tone` is right | wrong | off. */
export function renderScene(scene, { banner, tone, dim, flashback } = {}) {
  const el = h("div", { class: `scene${dim || scene.dim ? " scene-dim" : ""}${flashback ? " scene-flashback" : ""}` });
  el.append(h("img", { class: "scene-bg", src: src(scene.bg), alt: "", draggable: "false" }));
  el.append(...scene.layers.map(renderLayer));
  if (banner) {
    const local = t(banner);
    const english = t(banner, null, "en");
    el.append(
      h(
        "div",
        { class: `banner banner-${tone || "off"}` },
        h("strong", null, local),
        getLang() !== "en" && local !== english ? h("small", { lang: "en" }, english) : null,
      ),
    );
  }
  return el;
}

export function preload(layers) {
  for (const layer of layers || []) {
    if (layer.group) preload(layer.group);
    else if (layer.img) new Image().src = src(layer.img);
  }
}

export function preloadTopic(topic) {
  for (const item of [...topic.rounds.map((r) => r.scene), ...topic.rows.map((r) => r.art)]) {
    if (!item || typeof item !== "object") continue;
    if (item.bg !== "$round") new Image().src = src(item.bg);
    preload(item.layers);
  }
}
