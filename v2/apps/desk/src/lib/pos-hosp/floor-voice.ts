/**
 * Standardized Counter voice for hospitality floor events.
 * Uses browser speechSynthesis — no cloud TTS.
 */

export type FloorVoiceKind =
  | "qr_order"
  | "bill"
  | "waiter"
  | "water"
  | "kot_queued"
  | "kot_failed";

const SPEAKING_KEY = "hos-hosp-voice-on";

export function floorVoiceEnabled(): boolean {
  try {
    const v = localStorage.getItem(SPEAKING_KEY);
    if (v === "0") return false;
  } catch (e) {
    console.warn("[pos-hosp] voice pref storage unavailable", e);
  }
  return true;
}

export function setFloorVoiceEnabled(on: boolean) {
  try {
    localStorage.setItem(SPEAKING_KEY, on ? "1" : "0");
  } catch (e) {
    console.warn("[pos-hosp] voice pref storage unavailable", e);
  }
}

/** Canonical phrases — keep stable for staff training. */
export function floorVoicePhrase(kind: FloorVoiceKind, tableLabel: string): string {
  const table = String(tableLabel || "Counter").trim() || "Counter";
  switch (kind) {
    case "qr_order":
      return `Order received from ${table}`;
    case "bill":
      return `Bill requested from ${table}`;
    case "waiter":
      return `Waiter needed at ${table}`;
    case "water":
      return `Water requested at ${table}`;
    case "kot_queued":
      return `Kitchen ticket queued for ${table}`;
    case "kot_failed":
      return `Kitchen ticket failed for ${table}`;
    default:
      return `Update from ${table}`;
  }
}

let lastSpeakAt = 0;
let lastPhrase = "";

export function speakFloorEvent(kind: FloorVoiceKind, tableLabel: string): void {
  if (typeof window === "undefined") return;
  if (!floorVoiceEnabled()) return;
  const synth = window.speechSynthesis;
  if (!synth) return;
  const phrase = floorVoicePhrase(kind, tableLabel);
  const now = Date.now();
  // Dedupe rapid duplicate events (SSE + poll race).
  if (phrase === lastPhrase && now - lastSpeakAt < 2500) return;
  lastPhrase = phrase;
  lastSpeakAt = now;
  try {
    synth.cancel();
    const u = new SpeechSynthesisUtterance(phrase);
    u.rate = 1.05;
    u.pitch = 1;
    u.volume = 1;
    u.lang = "en-US";
    synth.speak(u);
  } catch (e) {
    console.warn("[pos-hosp] speech synthesis failed", e);
  }
}
