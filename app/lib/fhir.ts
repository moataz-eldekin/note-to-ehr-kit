/**
 * Step 6: build what goes to the EHR, in plain code.
 *
 * A TypeScript port of scripts/to_fhir.py from the Ambient AI scribe kit (by Anique),
 * built from the items the clinician kept. Three shapes:
 *
 *   - FHIR R4 transaction Bundle (US Core style), filtered to the resources the
 *     chosen EHR accepts (Epic, Oracle Health, eClinicalWorks, ModMed).
 *   - MEDITECH: one Observation per note section, coded with LOINC.
 *   - athenahealth: one PUT per encounter section (athena's own chart API).
 *
 * The standard bundle (every kept item, every resource type) is always built too,
 * for download and for the public FHIR test server.
 *
 * Patient, Encounter and Practitioner are test stand-ins so the bundle can be sent
 * to a test server. On a real EHR, use the IDs from your SMART on FHIR launch.
 */
import { createHash } from "node:crypto";
import { accepts, getEhr, RESOURCE_FOR, type EhrInfo } from "./ehrs";
import { BP_PARTS, codeInNote, ICD10, LOINC, ucumUnit, UCUM, VITAL_CODES } from "./codes";
import { sectionText, splitSections, type SectionKey } from "./sections";
import type { EhrKey, Item, MedAction, ProblemStatus, Visit } from "./types";

export type FhirResource = { resourceType: string; [key: string]: unknown };
export type BundleEntry = { fullUrl: string; resource: FhirResource; request: { method: "POST"; url: string; ifNoneExist?: string } };
export type FhirBundle = { resourceType: "Bundle"; type: "transaction"; meta?: unknown; entry: BundleEntry[] };

export type Placement = {
  itemId: string;
  label: string;
  where: "discrete" | "note";
  resource?: string;
  why?: string;
};

export type AthenaRequest = { method: "PUT"; path: string; body: Record<string, string> };

export type EhrPayload = {
  ehr: EhrKey;
  format: "fhir-bundle" | "fhir-sections" | "athena-sections" | "none";
  /** What goes to this EHR: a bundle (FHIR EHRs and MEDITECH) or athena requests. */
  bundle?: FhirBundle;
  athena?: AthenaRequest[];
  /** Every kept item as standard FHIR R4, whatever the EHR. */
  standard: FhirBundle;
  placements: Placement[];
  /** True when the note itself (or its sections) is in the payload. */
  noteIncluded: boolean;
  /** Plain-words notes about this payload (missing sections, placeholders). */
  notes: string[];
  /** FHIR validation problems in the bundle that would be sent. Empty means complete. */
  problems: string[];
};

const NOTE_TYPES = {
  "progress-note": ["11506-3", "Progress note"],
  "history-and-physical": ["34117-2", "History and physical note"],
  "consult-note": ["11488-4", "Consult note"],
  "discharge-summary": ["18842-5", "Discharge summary"],
  "procedure-note": ["28570-0", "Procedure note"],
} as const;

const CONDITION_STATUS: Record<ProblemStatus, string> = {
  new: "active",
  "assessed-today": "active",
  "chronic-stable": "active",
  resolved: "resolved",
  "history-only": "active",
};

const MED_STATUS: Record<MedAction, string> = {
  started: "active",
  continued: "active",
  "dose-increased": "active",
  "dose-decreased": "active",
  stopped: "stopped",
  "discussed-not-started": "not-taken",
  "history-only": "unknown",
};

const ORDER_CATEGORY = {
  lab: ["108252007", "Laboratory procedure"],
  imaging: ["363679005", "Imaging"],
  referral: ["3457005", "Patient referral"],
  procedure: ["387713003", "Surgical procedure"],
} as const;

/** MEDITECH's four note sections (LOINC), and athena's matching PUT endpoints. */
const SECTIONS: Array<{ key: SectionKey; loinc: string; display: string; athena: string; athenaField: string }> = [
  { key: "hpi", loinc: "10164-2", display: "History of Present illness Narrative", athena: "hpi", athenaField: "sectionnote" },
  { key: "ros", loinc: "10187-3", display: "Review of systems Narrative", athena: "reviewofsystems", athenaField: "sectionnote" },
  { key: "objective", loinc: "29545-1", display: "Physical findings Narrative", athena: "physicalexam", athenaField: "sectionnote" },
  { key: "assessmentPlan", loinc: "51847-2", display: "Evaluation + Plan note", athena: "assessment", athenaField: "assessmenttext" },
];

const TAG_SYSTEM = "urn:sully:note-to-ehr-kit";

/** A stable urn:uuid from a seed, so the same visit builds the same bundle. */
function urn(seed: string): string {
  const h = createHash("sha256").update(seed).digest("hex");
  return `urn:uuid:${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const ref = (reference: string) => ({ reference });
const loinc = (code: string, display: string) => ({ coding: [{ system: LOINC, code, display }] });

/** The items that go out: accepted ones after approval, every item not dropped before it (for the preview). */
export function itemsToFile(visit: Visit): Item[] {
  return visit.items.filter((i) => (visit.approved ? i.decision === "accepted" : i.decision !== "dropped"));
}

/** Builds every resource for the kept items, with no EHR filter. */
function buildResources(visit: Visit, items: Item[], ehr: EhrInfo | null) {
  const seed = visit.id;
  const patient = urn(`${seed}:patient`);
  const encounter = urn(`${seed}:encounter`);
  const practitioner = urn(`${seed}:practitioner`);
  const subj = ref(patient);
  const enc = ref(encounter);
  const when = visit.approved?.at ?? new Date().toISOString();
  const day = visit.visitDate;
  const testTag = { tag: [{ system: TAG_SYSTEM, code: "test-stand-in", display: "Replace with the ID from your SMART on FHIR launch" }] };

  const base: Array<{ fullUrl: string; resource: FhirResource; itemId?: string }> = [];
  const [first, ...rest] = visit.patient.name.trim().split(/\s+/);
  base.push({
    fullUrl: patient,
    resource: {
      resourceType: "Patient",
      meta: testTag,
      name: [{ text: visit.patient.name, given: first ? [first] : undefined, family: rest.join(" ") || undefined }],
      ...(visit.patient.dob ? { birthDate: visit.patient.dob } : {}),
      ...(visit.patient.sex ? { gender: visit.patient.sex.toLowerCase().startsWith("f") ? "female" : visit.patient.sex.toLowerCase().startsWith("m") ? "male" : "unknown" } : {}),
    },
  });
  base.push({
    fullUrl: practitioner,
    resource: { resourceType: "Practitioner", meta: testTag, name: [{ text: `${visit.provider.name}, ${visit.provider.credentials}` }] },
  });
  base.push({
    fullUrl: encounter,
    resource: {
      resourceType: "Encounter",
      meta: testTag,
      status: "finished",
      class: { system: "http://terminology.hl7.org/CodeSystem/v3-ActCode", code: "AMB", display: "ambulatory" },
      subject: subj,
      participant: [{ individual: ref(practitioner) }],
      period: { start: day, end: day },
    },
  });

  // The note itself
  const noteType = NOTE_TYPES[ehr?.noteType ?? "progress-note"];
  let noteResource: FhirResource;
  if (ehr?.noteResource === "Composition") {
    const div = `<div xmlns="http://www.w3.org/1999/xhtml"><pre>${escapeHtml(visit.note)}</pre></div>`;
    noteResource = {
      resourceType: "Composition",
      status: ehr.noteDocStatus ?? "preliminary",
      type: loinc(noteType[0], noteType[1]),
      ...(ehr.compositionCategory ? { category: [{ coding: [{ system: LOINC, ...ehr.compositionCategory }] }] } : {}),
      subject: subj,
      encounter: enc,
      date: when,
      author: [ref(practitioner)],
      title: noteType[1],
      section: (ehr.compositionSections ?? [{ code: "18776-5", display: "Plan of treatment" }]).map((s) => ({
        title: s.title ?? s.display,
        code: loinc(s.code, s.display),
        text: { status: "generated", div },
      })),
    };
  } else {
    const contentType = ehr?.noteContentType && ehr.noteContentType !== "application/pdf" ? ehr.noteContentType : "text/plain";
    noteResource = {
      resourceType: "DocumentReference",
      status: "current",
      docStatus: ehr?.noteDocStatus ?? "preliminary",
      type: loinc(noteType[0], noteType[1]),
      category: [{ coding: [{ system: "http://hl7.org/fhir/us/core/CodeSystem/us-core-documentreference-category", code: "clinical-note", display: "Clinical Note" }] }],
      subject: subj,
      date: when,
      author: [ref(practitioner)],
      content: [{ attachment: { contentType, data: Buffer.from(visit.note, "utf8").toString("base64") } }],
      context: { encounter: [enc], ...(ehr?.contextPeriodEnd ? { period: { end: when } } : {}) },
    };
  }

  const out: Array<{ fullUrl: string; resource: FhirResource; itemId?: string }> = [];
  out.push({ fullUrl: urn(`${seed}:note`), resource: noteResource });

  for (const item of items) {
    const f = item.fields;
    const fullUrl = urn(`${seed}:${item.id}`);
    let r: FhirResource | null = null;
    switch (item.kind) {
      case "problem": {
        const status = f.status ?? "assessed-today";
        r = {
          resourceType: "Condition",
          clinicalStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-clinical", code: CONDITION_STATUS[status] }] },
          verificationStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-ver-status", code: "confirmed" }] },
          category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/condition-category", code: status === "history-only" ? "problem-list-item" : "encounter-diagnosis" }] }],
          code: { text: f.name, ...(f.icd10Code && codeInNote(visit.note, f.icd10Code) ? { coding: [{ system: ICD10, code: f.icd10Code }] } : {}) },
          subject: subj,
          ...(status !== "history-only" ? { encounter: enc } : {}),
        };
        break;
      }
      case "medication": {
        const action = f.action ?? "continued";
        const dosage = [f.dose, f.route, f.frequency, f.duration ? `for ${f.duration.replace(/^for /i, "")}` : null].filter(Boolean).join(" ");
        r = {
          resourceType: "MedicationStatement",
          status: MED_STATUS[action],
          medicationCodeableConcept: { text: f.name, ...(item.coding ? { coding: [{ system: item.coding.system, code: item.coding.code, display: item.coding.display }] } : {}) },
          subject: subj,
          context: enc,
          effectiveDateTime: day,
          ...(dosage ? { dosage: [{ text: dosage }] } : {}),
          note: [{ text: `Action at this visit: ${action}` }],
        };
        break;
      }
      case "allergy":
        r = {
          resourceType: "AllergyIntolerance",
          clinicalStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical", code: "active" }] },
          verificationStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification", code: "unconfirmed" }] },
          ...(f.category ? { category: [f.category] } : {}),
          code: { text: f.substance },
          patient: subj,
          ...(f.reaction ? { reaction: [{ manifestation: [{ text: f.reaction }] }] } : {}),
        };
        break;
      case "no_allergies":
        r = {
          resourceType: "AllergyIntolerance",
          clinicalStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical", code: "active" }] },
          verificationStatus: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/allergyintolerance-verification", code: "confirmed" }] },
          code: { coding: [{ system: "http://snomed.info/sct", code: "716186003", display: "No known allergy" }], text: "No known allergies" },
          patient: subj,
        };
        break;
      case "vital": {
        if (!f.type || f.value == null) break;
        const v = VITAL_CODES[f.type];
        const obs: FhirResource = {
          resourceType: "Observation",
          status: "final",
          category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "vital-signs", display: "Vital Signs" }] }],
          code: loinc(v.code, v.display),
          subject: subj,
          encounter: enc,
          effectiveDateTime: day,
        };
        const unit = ucumUnit(f.type, f.unit, f.value);
        if (f.type === "blood_pressure") {
          obs.component = [
            { code: loinc(BP_PARTS.systolic.code, BP_PARTS.systolic.display), valueQuantity: { value: f.value, unit: "mmHg", system: UCUM, code: "mm[Hg]" } },
            { code: loinc(BP_PARTS.diastolic.code, BP_PARTS.diastolic.display), valueQuantity: { value: f.value2, unit: "mmHg", system: UCUM, code: "mm[Hg]" } },
          ];
        } else if (unit) {
          obs.valueQuantity = { value: f.value, unit: unit.unit, system: UCUM, code: unit.code };
        }
        r = obs;
        break;
      }
      case "order": {
        const [code, display] = ORDER_CATEGORY[f.kind ?? "lab"];
        r = {
          resourceType: "ServiceRequest",
          status: "draft",
          intent: "proposal",
          category: [{ coding: [{ system: "http://snomed.info/sct", code, display }] }],
          code: { text: f.kind === "referral" ? `Referral to ${f.name}` : f.name },
          subject: subj,
          encounter: enc,
          authoredOn: day,
          requester: ref(practitioner),
          ...(f.reason ? { reasonCode: [{ text: f.reason }] } : {}),
        };
        break;
      }
      case "follow_up":
        break;
    }
    if (r) out.push({ fullUrl, resource: r, itemId: item.id });
  }
  return { base, out, refs: { patient, encounter, practitioner } };
}

/**
 * Every resource gets an identifier made from its entry and its content. Filing the
 * same approved data twice then matches the first copy (an idempotency key), and a
 * changed item gets a new one.
 */
function withIdentifier(fullUrl: string, resource: FhirResource): FhirResource {
  const value = `${fullUrl.slice("urn:uuid:".length)}-${createHash("sha256").update(JSON.stringify(resource)).digest("hex").slice(0, 8)}`;
  const identifier = { system: TAG_SYSTEM, value };
  return { ...resource, identifier: resource.resourceType === "Composition" ? identifier : [identifier] };
}

function toBundle(entries: Array<{ fullUrl: string; resource: FhirResource }>, skipped: string[] = []): FhirBundle {
  return {
    resourceType: "Bundle",
    type: "transaction",
    ...(skipped.length ? { meta: { tag: [{ system: TAG_SYSTEM, code: "kept-in-note-only", display: skipped.join(", ") }] } } : {}),
    entry: entries.map((e) => ({ fullUrl: e.fullUrl, resource: withIdentifier(e.fullUrl, e.resource), request: { method: "POST", url: e.resource.resourceType } })),
  };
}

/** Builds the payload for the visit's EHR, the standard bundle, and where each item goes. */
export function buildPayload(visit: Visit): EhrPayload {
  const ehr = getEhr(visit.ehr);
  const items = itemsToFile(visit);
  const { base, out } = buildResources(visit, items, ehr);
  const standardBuilt = buildResources(visit, items, null);
  const standard = toBundle([...standardBuilt.base, ...standardBuilt.out]);
  const notes: string[] = [];
  const placements: Placement[] = [];

  const noteOnly = (item: Item, why: string): Placement => ({ itemId: item.id, label: item.label, where: "note", why });

  let format: EhrPayload["format"] = "none";
  let bundle: FhirBundle | undefined;
  let athena: AthenaRequest[] | undefined;
  let noteIncluded = false;

  if (ehr.writePath === "fhir" || ehr.writePath === "fhir-partial" || ehr.writePath === "proprietary-fhir") {
    format = "fhir-bundle";
    const allow = new Set(ehr.writableResources);
    const kept = out.filter((e) => allow.has(e.resource.resourceType));
    const skipped = [...new Set(out.map((e) => e.resource.resourceType).filter((t) => !allow.has(t)))].sort();
    noteIncluded = kept.some((e) => !e.itemId);
    bundle = toBundle([...base, ...kept], skipped);
    for (const item of items) {
      const resource = RESOURCE_FOR[item.kind];
      if (!resource) placements.push(noteOnly(item, "Follow-up has no discrete field. It stays in the note text."));
      else if (accepts(ehr, item.kind)) placements.push({ itemId: item.id, label: item.label, where: "discrete", resource });
      else placements.push(noteOnly(item, `${ehr.name} does not accept ${resource} from apps. It stays in the note text.`));
    }
    if (!noteIncluded) notes.push(`${ehr.name} does not take the note as FHIR from apps. Download the note and attach it (eClinicalWorks takes it as a PDF document).`);
  } else if (ehr.writePath === "fhir-sections") {
    format = "fhir-sections";
    noteIncluded = true;
    const sections = splitSections(visit.note);
    const { refs } = buildResources(visit, [], ehr);
    const sectionObs: Array<{ fullUrl: string; resource: FhirResource }> = [];
    for (const s of SECTIONS) {
      const text = sectionText(sections, s.key);
      if (!text) {
        notes.push(`No ${s.display.replace(/ Narrative| note/, "")} section found in the note, so that section is not sent.`);
        continue;
      }
      sectionObs.push({
        fullUrl: urn(`${visit.id}:section:${s.loinc}`),
        resource: {
          resourceType: "Observation",
          status: "preliminary",
          category: [{ text: "document" }],
          code: loinc(s.loinc, s.display),
          subject: ref(refs.patient),
          encounter: ref(refs.encounter),
          focus: [{ identifier: { value: "REPLACE_WITH_IN_PROGRESS_DOCUMENT_ID" } }],
          valueString: text,
        },
      });
    }
    notes.push("The document category and the focus identifier are placeholders: MEDITECH gives you both for the clinician's in-progress document.");
    bundle = toBundle([...base, ...sectionObs]);
    for (const item of items) placements.push(noteOnly(item, `${ehr.name} keeps ${RESOURCE_FOR[item.kind] ?? "this"} read only for apps. It stays in the note sections.`));
  } else if (ehr.writePath === "proprietary") {
    format = "athena-sections";
    noteIncluded = true;
    const sections = splitSections(visit.note);
    athena = [];
    for (const s of SECTIONS) {
      const text = sectionText(sections, s.key);
      if (!text) {
        notes.push(`No ${s.athena} section found in the note, so that PUT is not sent.`);
        continue;
      }
      const body: Record<string, string> = { [s.athenaField]: text };
      if (s.athena === "assessment") body.replacetext = "true";
      athena.push({ method: "PUT", path: `/v1/{practiceid}/chart/encounter/{encounterid}/${s.athena}`, body });
    }
    notes.push("GET each section with showstructured=true first and send the whole structure back, or athena removes what you leave out.");
    for (const item of items) {
      placements.push(
        item.kind === "follow_up"
          ? noteOnly(item, "Follow-up has no discrete field. It stays in the note text.")
          : noteOnly(item, "athena takes this through its own chart API (problems need a SNOMED code). It is in the standard FHIR bundle for reference."),
      );
    }
  } else {
    for (const item of items) placements.push(noteOnly(item, `${ehr.name} has no public write API. It stays in the note text.`));
    notes.push(`${ehr.name} has no documented way for apps to write. Download the note for the clinician to paste in. The standard FHIR bundle is for your records or another system.`);
  }

  const problems = validateBundle(bundle ?? standard);
  return { ehr: ehr.key, format, bundle, athena, standard, placements, noteIncluded, notes, problems };
}

// ---------- Validation (plain code) ----------

const REQUIRED: Record<string, string[]> = {
  Patient: ["name"],
  Practitioner: ["name"],
  Encounter: ["status", "class", "subject"],
  DocumentReference: ["status", "type", "subject", "content"],
  Composition: ["status", "type", "subject", "date", "author", "title"],
  Condition: ["code", "subject"],
  AllergyIntolerance: ["code", "patient"],
  MedicationStatement: ["status", "medicationCodeableConcept", "subject"],
  Observation: ["status", "code", "subject"],
  ServiceRequest: ["status", "intent", "code", "subject"],
};

/** Checks every entry has its required fields and every reference resolves. Returns problems in plain words. */
export function validateBundle(bundle: FhirBundle): string[] {
  const problems: string[] = [];
  const urls = new Set(bundle.entry.map((e) => e.fullUrl));
  bundle.entry.forEach((e, i) => {
    const r = e.resource;
    const where = `Entry ${i + 1} (${r.resourceType})`;
    if (e.request.url !== r.resourceType) problems.push(`${where}: the request URL does not match the resource type.`);
    for (const field of REQUIRED[r.resourceType] ?? []) {
      const v = r[field];
      if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) problems.push(`${where}: ${field} is missing.`);
    }
    if (r.resourceType === "Observation" && r.valueQuantity === undefined && r.component === undefined && r.valueString === undefined) {
      problems.push(`${where}: no value (check the unit).`);
    }
    for (const q of findAll(r, "valueQuantity") as Array<{ value?: unknown; code?: unknown }>) {
      if (typeof q.value !== "number" || !Number.isFinite(q.value)) problems.push(`${where}: a value is not a number.`);
      if (typeof q.code !== "string" || !q.code) problems.push(`${where}: a value has no UCUM unit.`);
    }
    for (const reference of findAll(r, "reference") as unknown[]) {
      if (typeof reference === "string" && reference.startsWith("urn:uuid:") && !urls.has(reference)) problems.push(`${where}: a reference points outside the bundle.`);
    }
  });
  return problems;
}

/** Every value stored under this key anywhere in the object. */
function findAll(obj: unknown, key: string, out: unknown[] = []): unknown[] {
  if (Array.isArray(obj)) obj.forEach((x) => findAll(x, key, out));
  else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (k === key) out.push(v);
      findAll(v, key, out);
    }
  }
  return out;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
