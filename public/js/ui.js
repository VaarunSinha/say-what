// Small DOM and language helpers. All text goes in through textContent.

export const LANGS = [
  { id: "en", label: "EN", name: "English" },
  { id: "hi", label: "हिं", name: "हिन्दी" },
  { id: "es", label: "ES", name: "Español" },
];

let lang = "en";
let strings = {};

export const getLang = () => lang;
export function setLang(next) {
  lang = LANGS.some((l) => l.id === next) ? next : "en";
  document.documentElement.lang = lang;
}
export function setStrings(next) {
  strings = next;
}

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "class") el.className = value;
    else if (key === "style") el.style.cssText = value;
    else el.setAttribute(key, value === true ? "" : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? vars[k] : m));

/** A screen-text key, or a { en, hi, es } object, in one language. */
export function t(entry, vars, inLang = lang) {
  const obj = typeof entry === "string" ? strings[entry] : entry;
  if (!obj) return "";
  return fill(obj[inLang] ?? obj.en, vars);
}

/**
 * Text in the learner's language with English alongside. The detective speaks
 * English first, so `englishFirst` flips the order.
 */
export function bi(entry, { tag = "p", cls = "", vars, englishFirst = false } = {}) {
  const local = t(entry, vars);
  const english = t(entry, vars, "en");
  if (lang === "en" || local === english) return h(tag, { class: `bi ${cls}` }, h("span", { class: "bi-main" }, english));
  const main = englishFirst
    ? h("span", { class: "bi-main", lang: "en" }, english)
    : h("span", { class: "bi-main" }, local);
  const sub = englishFirst
    ? h("span", { class: "bi-sub" }, local)
    : h("span", { class: "bi-sub", lang: "en" }, english);
  return h(tag, { class: `bi ${cls}` }, main, sub);
}

const ICONS = {
  soundOn: '<path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4 4 0 0 0-2-3.5v7a4 4 0 0 0 2-3.5zm-2-8.7v2.1a7 7 0 0 1 0 13.2v2.1a9 9 0 0 0 0-17.4z"/>',
  soundOff: '<path d="M4 9v6h4l5 4V5L8 9H4zm12.4 0L15 10.4l1.6 1.6-1.6 1.6 1.4 1.4 1.6-1.6 1.6 1.6 1.4-1.4-1.6-1.6 1.6-1.6L19.6 9 18 10.6 16.4 9z"/>',
  mic: '<path d="M12 15.5a4 4 0 0 0 4-4v-5a4 4 0 0 0-8 0v5a4 4 0 0 0 4 4Z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M5 11.5a7 7 0 0 0 14 0M12 18.5V22"/>',
  back: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M15 5l-7 7 7 7"/>',
  arrow: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M4 12h16m-6-6 6 6-6 6"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M7.5 14h9"/>',
  bulb: '<path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M9 18h6m-5 3h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3Z"/>',
};

export function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icon");
  svg.innerHTML = ICONS[name]; // fixed markup from the table above
  return svg;
}
