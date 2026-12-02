/**
 * Splits a note into its sections by heading, in plain code (no AI, no cost).
 * MEDITECH and athenahealth take the note one section at a time.
 *
 * Headings it understands: "# History of Present Illness", "## HPI",
 * "HPI:" or "ASSESSMENT AND PLAN" on a line of their own, and "HPI: text" at
 * the start of a line.
 */

export type SectionKey = "chiefComplaint" | "hpi" | "history" | "ros" | "allergies" | "medications" | "objective" | "assessmentPlan" | "other";

export type Section = { key: SectionKey; title: string; text: string };

const KEYS: Array<[SectionKey, RegExp]> = [
  ["chiefComplaint", /^(chief complaint|cc|reason for visit)$/i],
  ["hpi", /^(history of present illness|hpi|subjective|interval history)$/i],
  ["history", /^(past medical,? family,? and social history|pmh|pmfsh|past medical history|past history|family history|social history|surgical history|psh|fhx|shx)$/i],
  ["ros", /^(review of systems|ros)$/i],
  ["allergies", /^(allergies|allergy)$/i],
  ["medications", /^(medications|current medications|meds|home medications)$/i],
  ["objective", /^(objective|physical exam(ination)?|exam|pe|vitals( and exam)?|vital signs)$/i],
  ["assessmentPlan", /^(assessment and plan|assessment & plan|a\/p|a&p|assessment|plan|impression and plan)$/i],
];

function keyFor(title: string): SectionKey {
  const t = title.replace(/[:#*_]/g, "").replace(/\s+/g, " ").trim();
  for (const [key, re] of KEYS) if (re.test(t)) return key;
  return "other";
}

const HEADING = /^\s{0,3}(?:#{1,6}\s+(.+?)\s*#*\s*$|\*\*(.+?)\*\*:?\s*$|([A-Z][A-Za-z ,&/]{1,60}):\s*(.*)$|([A-Z][A-Z ,&/]{2,60})\s*$)/;

/** Splits the note into sections. Consecutive sections with the same key are merged. */
export function splitSections(note: string): Section[] {
  const out: Section[] = [];
  let current: Section | null = null;
  for (const line of note.split(/\r?\n/)) {
    const m = line.match(HEADING);
    const title = m ? (m[1] ?? m[2] ?? m[3] ?? m[5] ?? "").trim() : "";
    const key = title ? keyFor(title) : "other";
    // A markdown heading always starts a section. A bold line, an ALL CAPS line or
    // "Label: text" starts one only when it names a known section (bold problem
    // titles inside Assessment and Plan stay in that section).
    const isHeading = m && (m[1] ? true : key !== "other");
    if (isHeading) {
      current = { key, title, text: m[4]?.trim() ? `${m[4].trim()}\n` : "" };
      out.push(current);
      continue;
    }
    if (!current) {
      current = { key: "other", title: "", text: "" };
      out.push(current);
    }
    current.text += `${line}\n`;
  }
  const merged: Section[] = [];
  for (const s of out) {
    const text = s.text.trim();
    if (!text) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.key === s.key && s.key !== "other") prev.text += `\n\n${text}`;
    else merged.push({ ...s, text });
  }
  return merged;
}

/** The text of every section with this key, joined. Null when the note has none. */
export function sectionText(sections: Section[], key: SectionKey): string | null {
  const parts = sections.filter((s) => s.key === key).map((s) => s.text);
  return parts.length ? parts.join("\n\n") : null;
}
