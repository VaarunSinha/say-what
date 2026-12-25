// Progress lives only in this browser.
const KEY = "saywhat.v1";

let memory = null;

export function load() {
  if (memory) return memory;
  try {
    memory = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch {
    memory = {};
  }
  memory.sessions ||= {};
  return memory;
}

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // Private mode: progress lasts for this visit only.
  }
}

export function clearResults() {
  load().sessions = {};
  save();
}
