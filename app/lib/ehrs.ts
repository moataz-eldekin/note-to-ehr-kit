/**
 * The 10 EHRs and what each one accepts from a third-party app.
 *
 * config/ehrs/<key>.json comes from the Ambient AI scribe kit's ehr-schemas/
 * folder (research by Anique, checked against public vendor docs on 10 Nov 2026).
 * The plain-words summaries below come from the same research. EHR APIs change
 * often: confirm with the vendor before you build against one.
 *
 * Safe to import in the browser (no Node APIs).
 */
import athenahealth from "@/config/ehrs/athenahealth.json";
import eclinicalworks from "@/config/ehrs/eclinicalworks.json";
import epic from "@/config/ehrs/epic.json";
import greenway from "@/config/ehrs/greenway.json";
import meditech from "@/config/ehrs/meditech.json";
import modmed from "@/config/ehrs/modmed.json";
import nextgen from "@/config/ehrs/nextgen.json";
import oracleHealth from "@/config/ehrs/oracle-health.json";
import trubridge from "@/config/ehrs/trubridge.json";
import veradigm from "@/config/ehrs/veradigm.json";
import type { EhrKey, ItemKind } from "./types";

export type WritePath = "fhir" | "fhir-partial" | "proprietary-fhir" | "fhir-sections" | "proprietary" | "proprietary-unverified" | "none";

/** The settings file for one EHR (config/ehrs/<key>.json). */
export type EhrConfig = {
  key: EhrKey;
  name: string;
  writePath: WritePath;
  /** FHIR resource types this EHR accepts from third-party apps. */
  writableResources: string[];
  noteType: "progress-note" | "history-and-physical" | "consult-note" | "discharge-summary" | "procedure-note";
  noteContentType?: string;
  noteDocStatus?: string;
  noteResource?: "DocumentReference" | "Composition";
  compositionSections?: { code: string; display: string; title?: string }[];
  compositionCategory?: { code: string; display: string };
  contextPeriodEnd?: boolean;
  author?: string;
  verifiedOn: string;
  sources: string[];
};

/** What the app tells the clinician and the developer about each EHR. */
export type EhrInfo = EhrConfig & {
  /** One line: can a third-party app write a note? */
  headline: string;
  /** How the note itself goes in. */
  note: string;
  sandbox: string;
  /** What happens when the visit is filed in this EHR, in plain words. */
  connect: string[];
};

const CONFIGS = [epic, oracleHealth, meditech, trubridge, eclinicalworks, athenahealth, nextgen, modmed, veradigm, greenway] as EhrConfig[];

const TEXT: Record<EhrKey, Omit<EhrInfo, keyof EhrConfig>> = {
  epic: {
    headline: "Yes, with standard FHIR.",
    note: "DocumentReference with the note as base64 text/plain, docStatus preliminary, so it files unsigned for the clinician to sign.",
    sandbox: "https://fhir.epic.com (free self-service signup)",
    connect: [
      "Register a SMART on FHIR app on fhir.epic.com and ask each health system to turn it on.",
      "Launch from the chart (EHR launch) to get the patient, the encounter and a token.",
      "Swap the Patient and Encounter in this bundle for the IDs from the launch, then POST each entry.",
      "Problems and allergies land in a holding area until a clinician reconciles them. Vitals need an open encounter.",
    ],
  },
  "oracle-health": {
    headline: "Yes, with standard FHIR.",
    note: "DocumentReference with base64 text/plain;charset=utf-8. There is no draft status, so the review step in this app matters.",
    sandbox: "https://fhir-ehr-code.cerner.com (register in the code Console)",
    connect: [
      "Register the app in Oracle Health's code Console and get access per health system.",
      "Document type codes differ per health system: keep a mapping table per customer.",
      "Swap the Patient and Encounter for the IDs from the launch, then POST each entry.",
      "Provider-launched apps must file the note as final, so file only after the clinician approves.",
    ],
  },
  meditech: {
    headline: "Yes, section by section. MEDITECH holds each section until the clinician approves it.",
    note: "One Observation per note section, coded with LOINC (10164-2 HPI, 10187-3 ROS, 29545-1 Physical findings, 51847-2 Assessment and plan).",
    sandbox: "https://greenfield.meditech.com (registration form; production access is per hospital)",
    connect: [
      "Register in MEDITECH Greenfield and get access from each hospital.",
      "Each section needs subject, encounter, the EHR's document category and a focus that points at the clinician's in-progress document.",
      "Problems, allergies, medicines and orders are read only, so they stay in the note text.",
    ],
  },
  trubridge: {
    headline: "No public write API.",
    note: "There is no documented way for a third-party app to file a note. Give the clinician the note text to paste in.",
    sandbox: "Not publicly documented",
    connect: [
      "TruBridge's FHIR API is read only.",
      "Download the note text for the clinician to paste, or talk to TruBridge about partner interfaces.",
      "The standard FHIR bundle below is for your own records or another system.",
    ],
  },
  eclinicalworks: {
    headline: "Discrete data yes. Creating a clinical note is not documented.",
    note: "eCW accepts documents as a PDF DocumentReference attached to the patient. This app sends the discrete data and gives you the note text to attach.",
    sandbox: "Sandbox credentials from eCW FHIR Support; each practice activates your app",
    connect: [
      "Get sandbox credentials from eCW FHIR Support. Each practice turns your app on.",
      "Problems, allergies, vitals, medicines and orders can be written as FHIR resources.",
      "Field-level specs are PDFs behind the developer portal: check them before you go live.",
    ],
  },
  athenahealth: {
    headline: "Yes, with athena's own chart APIs (not FHIR).",
    note: "PUT each section into the open encounter: hpi, reviewofsystems and physicalexam take sectionnote; assessment takes assessmenttext.",
    sandbox: "https://api.preview.platform.athenahealth.com (free, self-service)",
    connect: [
      "These are non-certified APIs: production needs an athenahealth Platform Services contract, and each practice must enable your app.",
      "GET each section with showstructured=true first and send the whole structure back: athena removes anything you leave out.",
      "Problems need a SNOMED code. Allergies and vitals have their own athena endpoints. All FHIR resources are read only.",
    ],
  },
  nextgen: {
    headline: "Possibly, through the NextGen Enterprise API. Details are behind onboarding.",
    note: "The public FHIR API is read only. The note endpoint is documented only for members of the API Distributor Program.",
    sandbox: "After joining the API Distributor Program",
    connect: [
      "Join NextGen's API Distributor Program to see the Enterprise API routes.",
      "Until then, give the clinician the note text, and keep the standard FHIR bundle for when the routes are known.",
    ],
  },
  modmed: {
    headline: "Yes, with the EMA Proprietary API (FHIR-style).",
    note: "Composition with the note in a section coded LOINC 18776-5 (Plan of treatment). It goes into the visit's Additional Visit Note.",
    sandbox: "https://stage.ema-api.com (shared sandbox key on the portal)",
    connect: [
      "Every call needs a bearer token and an x-api-key header.",
      "Problems, allergies and medicines can be created. Vitals and orders are read only, so they stay in the note text.",
      "Swap the Patient, Encounter and author in this bundle for real EMA IDs.",
    ],
  },
  veradigm: {
    headline: "Not through FHIR. Veradigm points writes to its Unity API.",
    note: "Unity's note actions are not in Veradigm's public docs. Ask Veradigm for Unity access.",
    sandbox: "Free signup; sandbox credentials emailed after account validation",
    connect: [
      "Veradigm's FHIR API is read only.",
      "Ask Veradigm for Unity API access. Until then, give the clinician the note text.",
    ],
  },
  greenway: {
    headline: "Not through FHIR. The proprietary GAPI can write, but its endpoints are not public.",
    note: "Greenway's FHIR ecosystem does not support write-back yet.",
    sandbox: "No public sandbox yet",
    connect: [
      "Ask Greenway for GAPI access (different calls for Intergy and Prime Suite).",
      "Until then, give the clinician the note text, and keep the standard FHIR bundle.",
    ],
  },
};

export const EHRS: EhrInfo[] = CONFIGS.map((c) => ({ ...c, ...TEXT[c.key] }));

export const EHR_KEYS = EHRS.map((e) => e.key);

export function getEhr(key: EhrKey | string | undefined): EhrInfo {
  return EHRS.find((e) => e.key === key) ?? EHRS[0];
}

export function isEhrKey(v: unknown): v is EhrKey {
  return typeof v === "string" && (EHR_KEYS as string[]).includes(v);
}

/** The FHIR resource each item kind becomes. Follow-ups stay in the note text everywhere. */
export const RESOURCE_FOR: Record<ItemKind, string | null> = {
  problem: "Condition",
  medication: "MedicationStatement",
  allergy: "AllergyIntolerance",
  no_allergies: "AllergyIntolerance",
  vital: "Observation",
  order: "ServiceRequest",
  follow_up: null,
};

/** Does this EHR take this kind of item as discrete data? */
export function accepts(ehr: EhrConfig, kind: ItemKind): boolean {
  const resource = RESOURCE_FOR[kind];
  return Boolean(resource && ehr.writableResources.includes(resource));
}

/** True when the EHR takes a FHIR bundle (whole, partial or FHIR-style). */
export function takesFhir(ehr: EhrConfig): boolean {
  return ehr.writePath === "fhir" || ehr.writePath === "fhir-partial" || ehr.writePath === "proprietary-fhir" || ehr.writePath === "fhir-sections";
}

export const WRITE_PATH_LABELS: Record<WritePath, string> = {
  fhir: "Standard FHIR",
  "fhir-partial": "FHIR, discrete data only",
  "proprietary-fhir": "FHIR-style vendor API",
  "fhir-sections": "FHIR, one section at a time",
  proprietary: "Vendor API (not FHIR)",
  "proprietary-unverified": "Vendor API, not public",
  none: "No write API",
};
