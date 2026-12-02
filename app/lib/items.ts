/** Item enums, names and labels. Safe to import in the browser. */
import type { AllergyCategory, ItemFields, ItemKind, MedAction, OrderKind, ProblemStatus, VitalType } from "./types";

export const PROBLEM_STATUSES: ProblemStatus[] = ["new", "assessed-today", "chronic-stable", "resolved", "history-only"];
export const MED_ACTIONS: MedAction[] = ["started", "continued", "dose-increased", "dose-decreased", "stopped", "discussed-not-started", "history-only"];
export const ALLERGY_CATEGORIES: AllergyCategory[] = ["medication", "food", "environment", "biologic"];
export const VITAL_TYPES: VitalType[] = ["blood_pressure", "heart_rate", "respiratory_rate", "temperature", "oxygen_saturation", "weight", "height", "pain_score"];
export const ORDER_KINDS: OrderKind[] = ["lab", "imaging", "referral", "procedure"];

export const ITEM_PREFIX: Record<ItemKind, string> = {
  problem: "P",
  medication: "M",
  allergy: "A",
  no_allergies: "N",
  vital: "V",
  order: "O",
  follow_up: "F",
};

export const VITAL_NAMES: Record<VitalType, string> = {
  blood_pressure: "Blood pressure",
  heart_rate: "Heart rate",
  respiratory_rate: "Respiratory rate",
  temperature: "Temperature",
  oxygen_saturation: "Oxygen saturation",
  weight: "Weight",
  height: "Height",
  pain_score: "Pain score",
};

export const ACTION_WORDS: Record<MedAction, string> = {
  started: "Started",
  continued: "Continued",
  "dose-increased": "Dose increased",
  "dose-decreased": "Dose decreased",
  stopped: "Stopped",
  "discussed-not-started": "Discussed, not started",
  "history-only": "Home medication",
};

/** A short label for lists. Recomputed after the clinician edits an item. */
export function labelFor(kind: ItemKind, f: ItemFields): string {
  switch (kind) {
    case "problem":
      return f.name ?? "Problem";
    case "medication":
      return [f.name, f.dose, f.route, f.frequency, f.duration ? `for ${f.duration.replace(/^for /i, "")}` : null].filter(Boolean).join(" ") + (f.action ? ` · ${ACTION_WORDS[f.action]}` : "");
    case "allergy":
      return [f.substance, f.reaction ? `(${f.reaction})` : null].filter(Boolean).join(" ");
    case "no_allergies":
      return "No known allergies";
    case "vital": {
      const name = f.type ? VITAL_NAMES[f.type] : "Vital";
      const value = f.type === "blood_pressure" ? `${f.value ?? "?"}/${f.value2 ?? "?"}` : `${f.value ?? "?"}`;
      return `${name} ${value}${f.unit ? ` ${f.unit}` : ""}`;
    }
    case "order":
      return `${f.kind ? f.kind[0].toUpperCase() + f.kind.slice(1) : "Order"}: ${f.name ?? ""}`;
    case "follow_up":
      return `Follow-up ${f.when ?? ""}`.trim();
  }
}



export const KIND_LABELS: Record<ItemKind, string> = {
  problem: "Problem",
  medication: "Medication",
  allergy: "Allergy",
  no_allergies: "No known allergies",
  vital: "Vital sign",
  order: "Order",
  follow_up: "Follow-up",
};

export const STATUS_WORDS: Record<ProblemStatus, string> = {
  new: "New today",
  "assessed-today": "Assessed today",
  "chronic-stable": "Chronic, stable",
  resolved: "Resolved",
  "history-only": "Past history",
};
