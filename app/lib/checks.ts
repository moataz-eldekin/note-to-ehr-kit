/**
 * Step 4: plain-code checks. No AI, no cost, run again after every edit.
 *
 * Each item gets a list of issues in plain words. The clinician sees them next
 * to the quote and decides: accept, edit or drop. Nothing is filed until every
 * item has a decision and the clinician approves.
 */
import { BP_PARTS, codeInNote, ucumUnit, VITAL_CODES } from "./codes";
import { VITAL_NAMES } from "./items";
import type { CheckId, CheckResult, Item, ItemFields } from "./types";

// ---------- Numbers ----------

/** Every number in a string, with thousands commas removed: "1,000 mg BID x 10 days" -> [1000, 10]. */
export function numbersIn(text: string | null | undefined): number[] {
  if (!text) return [];
  const out: number[] = [];
  for (const m of text.replace(/(\d),(\d{3})\b/g, "$1$2").matchAll(/\d+(?:\.\d+)?/g)) out.push(Number(m[0]));
  return out;
}

/** The numbers the item claims, from its fields. */
function claimedNumbers(item: Item): number[] {
  const f = item.fields;
  switch (item.kind) {
    case "medication":
      return [...numbersIn(f.dose), ...numbersIn(f.frequency), ...numbersIn(f.duration)];
    case "vital":
      return [f.value, f.value2].filter((v): v is number => typeof v === "number");
    case "follow_up":
      return numbersIn(f.when);
    default:
      return [];
  }
}

// ---------- Words that change the meaning of a quote ----------

const OTHER_TIME = /\b(last|previous|prior|earlier) (visit|appointment|time|week|month)\b|\b\d+\s*(days?|weeks?|months?|years?) ago\b|\bat home\b|\bhome (reading|readings|bp|log|monitor)\b|\b(goal|target)\b/i;
const FAMILY = /\b(mother|father|mom|dad|parent|parents|sister|brother|sibling|grandmother|grandfather|grandparent|aunt|uncle|cousin|family history|FHx|FH)\b/i;
const NEGATED_ALLERGY = /\b(denies|denied|no known|not allergic|no allerg\w*|negative for|NKDA|NKA|tolerat\w+)\b/i;
const RESULT_WORDS = /\b(reviewed|came back|results?|resulted|showed|shows|was|were|is)\b|=\s*\d|\d(\.\d+)?\s?%/i;
const ORDER_WORDS = /\b(order\w*|obtain|check|draw|schedul\w*|refer\w*|placed|send|sent|repeat|get)\b/i;
const CHANGED = new Set(["started", "dose-increased", "dose-decreased"]);

/** Runs every per-item check. Returns the items with their issues filled in (a new array). */
export function checkItems(items: Item[], note: string): Item[] {
  const hasNka = items.some((i) => i.kind === "no_allergies" && i.decision !== "dropped");
  const allergyNames = items.filter((i) => i.kind === "allergy" && i.decision !== "dropped").map((i) => i.fields.substance);

  return items.map((item) => {
    const issues: string[] = [];
    const f: ItemFields = item.fields;
    const q = item.quote ?? "";

    if (!item.quote) issues.push("No quote from the note. Check this against the note before you accept it.");
    else if (!item.found) issues.push("The quote is not in the note word for word. Check this against the note.");

    // Every number must appear in the quote (skipped once the clinician edits the item).
    if (item.found && !item.edited) {
      const inQuote = numbersIn(q);
      const missing = claimedNumbers(item).filter((n) => !inQuote.includes(n));
      if (missing.length) issues.push(`${missing.join(", ")} is not in the quote. Check the number.`);
    }

    switch (item.kind) {
      case "problem":
        if (f.icd10Code && !codeInNote(note, f.icd10Code)) {
          issues.push(`The code ${f.icd10Code} is not written in the note, so it will not be sent. This app never adds codes.`);
        }
        if (FAMILY.test(q)) issues.push("The quote mentions a family member. Is this the patient's own problem?");
        break;

      case "medication":
        if (f.action && CHANGED.has(f.action) && (!f.dose || !f.frequency)) {
          issues.push(`A ${f.action === "started" ? "new" : "changed"} medicine needs a dose and a frequency. ${!f.dose ? "The dose" : "The frequency"} is missing.`);
        }
        break;

      case "allergy":
        if (NEGATED_ALLERGY.test(q)) issues.push("The quote reads like the patient is not allergic to this.");
        if (hasNka) issues.push("The note also says no known allergies.");
        break;

      case "no_allergies":
        if (allergyNames.length) issues.push(`The note also lists ${allergyNames.join(", ")}.`);
        break;

      case "vital": {
        if (!f.type || f.value == null) break;
        const name = VITAL_NAMES[f.type];
        const unit = ucumUnit(f.type, f.unit, f.value);
        if (!unit) issues.push(`"${f.unit ?? "no unit"}" is not a unit this app can code for ${name.toLowerCase()}. Edit the unit.`);
        const r = VITAL_CODES[f.type];
        let { min, max } = r;
        if (f.type === "temperature" && unit) [min, max] = unit.code === "Cel" ? [30, 45] : [86, 113];
        if (f.type === "weight" && unit?.code === "[lb_av]") [min, max] = [0.5, 1500];
        if (f.type === "height" && unit?.code === "[in_i]") [min, max] = [4, 100];
        if (f.value < min || f.value > max) issues.push(`${name} ${f.value} is outside the usual range (${min} to ${max}).`);
        if (f.type === "blood_pressure") {
          if (f.value2 == null) issues.push(`The ${BP_PARTS.diastolic.display.toLowerCase()} is missing.`);
          else if (f.value2 >= f.value || f.value2 < 20 || f.value2 > 160) issues.push(`${f.value}/${f.value2} does not look like a blood pressure.`);
        }
        if (OTHER_TIME.test(q)) issues.push("The quote reads like a value from another time, a home reading or a goal, not one measured at this visit.");
        break;
      }

      case "order":
        if (RESULT_WORDS.test(q) && !ORDER_WORDS.test(q)) issues.push("The quote reads like a result that is already back, not a new order.");
        break;
    }

    return { ...item, issues };
  });
}

/** An item the clinician can accept in one click: the quote is in the note and no check found a problem. */
export function isClean(item: Item): boolean {
  return item.found && item.issues.length === 0;
}

const LABELS: Record<CheckId, string> = {
  quotes: "Every item is quoted from the note",
  numbers: "Every number matches the note",
  vitals: "Vitals are plausible and from this visit",
  codes: "Codes come from the note or free standard lists",
  allergies: "Allergies are not negated or contradicted",
  medications: "New and changed medicines have a dose and frequency",
  orders: "Orders are new orders, not results",
  fhir: "The FHIR bundle is complete",
};

/** The summary checks shown in the Checks card. Dropped items do not count. */
export function summarize(items: Item[], fhirProblems: string[]): CheckResult[] {
  const live = items.filter((i) => i.decision !== "dropped");
  const count = (test: (i: Item) => boolean) => live.filter(test);
  const has = (i: Item, re: RegExp) => i.issues.some((x) => re.test(x));
  const result = (id: CheckId, bad: Item[] | string[], ok: string) => ({
    id,
    label: LABELS[id],
    pass: bad.length === 0,
    detail: bad.length === 0 ? ok : bad.map((b) => (typeof b === "string" ? b : `${b.id} ${b.label}`)).join("; "),
  });
  const coded = live.filter((i) => i.coding).length;
  return [
    result("quotes", count((i) => !i.found), `${live.length} items, all found in the note.`),
    result("numbers", count((i) => has(i, /is not in the quote/)), "Every dose, value and duration is in its quote."),
    result("vitals", count((i) => i.kind === "vital" && i.issues.length > 0), "Units known, values in range, measured at this visit."),
    result("codes", count((i) => has(i, /^The code /)), `${coded} item${coded === 1 ? "" : "s"} coded (LOINC, RxNorm, or ICD-10 written in the note).`),
    result("allergies", count((i) => (i.kind === "allergy" || i.kind === "no_allergies") && i.issues.length > 0), "No negated or contradicting allergies."),
    result("medications", count((i) => has(i, /needs a dose and a frequency/)), "Every new or changed medicine has a dose and frequency."),
    result("orders", count((i) => has(i, /not a new order/)), "No results filed as orders."),
    result("fhir", fhirProblems, "Every resource has its required fields and every reference resolves."),
  ];
}
