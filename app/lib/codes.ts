/**
 * Standard codes, from free public lists. Never from the model.
 *
 * - Vitals: LOINC codes and UCUM units, a fixed table (from the Ambient AI scribe kit's to_fhir.py).
 * - Medicines: RxNorm, looked up by name at the NLM's free RxNav API (no key).
 *   A lookup that fails or finds nothing leaves the medicine as text. It never blocks the visit.
 * - Problems: the ICD-10-CM code only when the note itself writes it. This app does not code diagnoses.
 */
import { randomUUID } from "node:crypto";
import type { ApiCall, Coding, VitalType } from "./types";

export const LOINC = "http://loinc.org";
export const UCUM = "http://unitsofmeasure.org";
export const RXNORM = "http://www.nlm.nih.gov/research/umls/rxnorm";
export const ICD10 = "http://hl7.org/fhir/sid/icd-10-cm";

/** LOINC code, display and plausible range for each vital. */
export const VITAL_CODES: Record<VitalType, { code: string; display: string; min: number; max: number }> = {
  blood_pressure: { code: "85354-9", display: "Blood pressure panel with all children optional", min: 50, max: 260 },
  heart_rate: { code: "8867-4", display: "Heart rate", min: 20, max: 250 },
  respiratory_rate: { code: "9279-1", display: "Respiratory rate", min: 4, max: 80 },
  oxygen_saturation: { code: "59408-5", display: "Oxygen saturation in Arterial blood by Pulse oximetry", min: 50, max: 100 },
  pain_score: { code: "72514-3", display: "Pain severity - 0-10 verbal numeric rating [Score] - Reported", min: 0, max: 10 },
  temperature: { code: "8310-5", display: "Body temperature", min: 30, max: 110 },
  weight: { code: "29463-7", display: "Body weight", min: 0.3, max: 700 },
  height: { code: "8302-2", display: "Body height", min: 10, max: 250 },
};

export const BP_PARTS = {
  systolic: { code: "8480-6", display: "Systolic blood pressure" },
  diastolic: { code: "8462-4", display: "Diastolic blood pressure" },
};

/** The UCUM unit for a vital, from the unit as written. Null when the unit is unknown. */
export function ucumUnit(type: VitalType, unit: string | null | undefined, value?: number | null): { unit: string; code: string } | null {
  const u = (unit ?? "").toLowerCase().replace(/[°.\s]/g, "").replace(/^degrees?/, "");
  switch (type) {
    case "blood_pressure":
      return !u || u === "mmhg" ? { unit: "mmHg", code: "mm[Hg]" } : null;
    case "heart_rate":
    case "respiratory_rate":
      return !u || ["bpm", "/min", "perminute", "beatsperminute", "breathsperminute", "min", "breaths/min", "beats/min"].includes(u) ? { unit: "/min", code: "/min" } : null;
    case "oxygen_saturation":
      return !u || u === "%" ? { unit: "%", code: "%" } : null;
    case "pain_score":
      return !u || u === "/10" || u === "outof10" ? { unit: "{score}", code: "{score}" } : null;
    case "temperature":
      if (["f", "fahrenheit", "degf"].includes(u)) return { unit: "degF", code: "[degF]" };
      if (["c", "celsius", "degc", "cel"].includes(u)) return { unit: "Cel", code: "Cel" };
      // No unit written: the value tells us.
      if (!u && value != null) return value >= 90 ? { unit: "degF", code: "[degF]" } : value <= 45 ? { unit: "Cel", code: "Cel" } : null;
      return null;
    case "weight":
      if (["kg", "kgs", "kilograms"].includes(u)) return { unit: "kg", code: "kg" };
      if (["lb", "lbs", "pounds", "pound"].includes(u)) return { unit: "lb", code: "[lb_av]" };
      return null;
    case "height":
      if (["in", "inches", "inch", '"'].includes(u)) return { unit: "in", code: "[in_i]" };
      if (["cm", "centimeters"].includes(u)) return { unit: "cm", code: "cm" };
      return null;
  }
}

export function vitalCoding(type: VitalType): Coding {
  const c = VITAL_CODES[type];
  return { system: LOINC, code: c.code, display: c.display, source: "loinc" };
}

// ---------- RxNorm ----------

const RXNAV = "https://rxnav.nlm.nih.gov/REST";
const cache = new Map<string, Coding | null>();

/**
 * Looks up a medicine's RxNorm code by name (exact or normalized match only, never a guess).
 * Returns the coding (or null) and the recorded call for the developer panel.
 */
export async function rxnormLookup(name: string): Promise<{ coding: Coding | null; call?: ApiCall }> {
  const first = await lookupOnce(name);
  const word = name.toLowerCase().trim().split(/[\s/(-]+/)[0];
  if (first.coding || first.call?.error || !word || word === name.toLowerCase().trim() || word.length < 4) return first;
  // "albuterol HFA" has no exact match; the ingredient alone does.
  const second = await lookupOnce(word);
  return { coding: second.coding, call: second.call ?? first.call };
}

async function lookupOnce(name: string): Promise<{ coding: Coding | null; call?: ApiCall }> {
  const key = name.toLowerCase().trim();
  if (cache.has(key)) return { coding: cache.get(key) ?? null };
  const path = `/rxcui.json?name=${encodeURIComponent(key)}&search=2`;
  const started = Date.now();
  const call: ApiCall = {
    id: randomUUID(),
    label: `RxNorm code for ${name}`,
    method: "GET",
    path: `rxnav.nlm.nih.gov/REST${path}`,
    service: "rxnorm",
    requestHeaders: {},
    status: null,
    ok: false,
    latencyMs: 0,
    curl: `curl "${RXNAV}${path}"`,
    demo: false,
    note: "Free NLM RxNav API. No key, no cost.",
    at: new Date().toISOString(),
  };
  try {
    const res = await fetch(`${RXNAV}${path}`, { signal: AbortSignal.timeout(10_000), cache: "no-store" });
    const text = await res.text();
    call.status = res.status;
    call.ok = res.ok;
    call.latencyMs = Date.now() - started;
    call.responsePreview = text.slice(0, 500);
    const id = res.ok ? (JSON.parse(text) as { idGroup?: { rxnormId?: string[] } }).idGroup?.rxnormId?.[0] : undefined;
    const coding: Coding | null = id ? { system: RXNORM, code: id, display: key, source: "rxnorm" } : null;
    cache.set(key, coding);
    return { coding, call };
  } catch (err) {
    call.latencyMs = Date.now() - started;
    call.error = err instanceof Error ? err.message : String(err);
    return { coding: null, call };
  }
}

/** Is this ICD-10-CM code written in the note? (Codes are never inferred.) */
export function codeInNote(note: string, code: string | null | undefined): boolean {
  if (!code) return false;
  const c = code.toUpperCase().replace(/[^A-Z0-9.]/g, "");
  if (!/^[A-Z]\d{2}(\.[A-Z0-9]{1,4})?$/.test(c)) return false;
  return new RegExp(`(^|[^A-Z0-9.])${c.replace(".", "\\.")}($|[^A-Z0-9.]|\\.(?![A-Z0-9]))`, "i").test(note);
}
