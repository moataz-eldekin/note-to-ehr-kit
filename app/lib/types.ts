// Shared types used by the server and the browser.

export type Credential = "MD" | "DO" | "NP" | "PA";

export type Role = "admin" | "provider";

export type ProviderProfile = {
  credentials: Credential;
  specialty: string;
  npi?: string;
};

/** A logged-in account as the app sees it (never includes the password hash). */
export type User = {
  id: string;
  role: Role;
  email: string;
  name: string;
  createdAt: string;
} & Partial<ProviderProfile>;

/** A provider account: a user with a clinical profile. */
export type Provider = User & ProviderProfile & { role: "provider" };

/** What is saved in data/accounts.json. */
export type StoredAccount = User & { passwordHash: string };

/** A friendly error that is safe to show in the UI. */
export type AppError = {
  title: string;
  message: string;
  status?: number | null;
  code?: string;
  requestId?: string;
};

/** One outside request (Sully, RxNorm, the FHIR test server), recorded for the developer panel. */
export type ApiCall = {
  id: string;
  label: string;
  method: string;
  path: string;
  /** "sully" calls are billable. "rxnorm" and "fhir" are free public services. */
  service?: "sully" | "rxnorm" | "fhir";
  requestHeaders: Record<string, string>;
  requestBody?: string; // truncated for display
  status: number | null;
  ok: boolean;
  latencyMs: number;
  requestId?: string;
  responsePreview?: string;
  error?: string;
  curl: string;
  demo: boolean;
  note?: string;
  usage?: { promptTokens: number; completionTokens: number };
  at: string;
};

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

// ---------- The EHRs ----------

/** The 10 EHRs, from the Ambient AI scribe kit's ehr-schemas/ folder. */
export type EhrKey =
  | "epic"
  | "oracle-health"
  | "meditech"
  | "trubridge"
  | "eclinicalworks"
  | "athenahealth"
  | "nextgen"
  | "modmed"
  | "veradigm"
  | "greenway";

// ---------- What Text to JSON pulls out of the note ----------

export type ItemKind = "problem" | "medication" | "allergy" | "no_allergies" | "vital" | "order" | "follow_up";

export type ProblemStatus = "new" | "assessed-today" | "chronic-stable" | "resolved" | "history-only";
export type MedAction = "started" | "continued" | "dose-increased" | "dose-decreased" | "stopped" | "discussed-not-started" | "history-only";
export type AllergyCategory = "medication" | "food" | "environment" | "biologic";
export type VitalType = "blood_pressure" | "heart_rate" | "respiratory_rate" | "temperature" | "oxygen_saturation" | "weight" | "height" | "pain_score";
export type OrderKind = "lab" | "imaging" | "referral" | "procedure";

/** The fields of one item. Which ones are set depends on the kind. */
export type ItemFields = {
  // problem
  name?: string;
  icd10Code?: string | null;
  status?: ProblemStatus;
  // medication
  dose?: string | null;
  route?: string | null;
  frequency?: string | null;
  duration?: string | null;
  action?: MedAction;
  // allergy
  substance?: string;
  reaction?: string | null;
  category?: AllergyCategory | null;
  // vital
  type?: VitalType;
  value?: number | null;
  value2?: number | null; // diastolic, for blood pressure
  unit?: string | null;
  // order
  kind?: OrderKind;
  reason?: string | null;
  // follow-up
  when?: string | null;
};

/** A standard code the app added (never invented by the model). */
export type Coding = { system: string; code: string; display: string; source: "rxnorm" | "loinc" | "note" };

/** One discrete item from the note, ready for the clinician to accept, edit or drop. */
export type Item = {
  id: string; // P1, M2, A1, V3, O1, F1, N1
  kind: ItemKind;
  /** Short label for lists, e.g. "metformin 1000 mg twice daily". */
  label: string;
  fields: ItemFields;
  /** Copied from the note by Text to JSON. Checked by the server. */
  quote: string | null;
  /** True when the quote was found word for word in the note. */
  found: boolean;
  coding?: Coding;
  /** Problems the plain-code checks found, in plain words. */
  issues: string[];
  decision: "pending" | "accepted" | "dropped";
  edited?: boolean;
};

export type CheckId = "quotes" | "numbers" | "vitals" | "codes" | "allergies" | "medications" | "orders" | "fhir";
export type CheckResult = { id: CheckId; label: string; pass: boolean; detail: string };

export type Step<T> = {
  status: "idle" | "running" | "done" | "error";
  startedAt?: string;
  finishedAt?: string;
  progress?: string;
  result?: T;
  error?: AppError;
};

export type RunResult = { checks: CheckResult[] };

/** What happened when the approved bundle went to the FHIR test server. */
export type SendResult = {
  server: string;
  at: string;
  ok: boolean;
  created: Array<{ resourceType: string; id: string; url: string; status: string }>;
  error?: string;
};

// ---------- Visits ----------

export type Visit = {
  id: string;
  createdAt: string;
  updatedAt: string;
  demo: boolean;
  provider: Pick<Provider, "id" | "name" | "credentials" | "specialty">;
  patient: { name: string; dob?: string; sex?: string };
  visitDate: string; // YYYY-MM-DD
  setting: string;
  /** The EHR the data is shaped for. Changing it costs nothing: the extraction is reused. */
  ehr: EhrKey;
  /** "transcript": Sully Notes writes the note first. */
  source: "note" | "transcript";
  transcript?: string;
  /** The finished note. Empty until Notes writes it when the source is a transcript. */
  note: string;
  sample?: string;
  /** Hash of the note the items were pulled from (the extraction is cached by it). */
  textHash?: string;
  items: Item[];
  /** The raw `data` Text to JSON returned (kept so a run can be recorded for demo mode). */
  extraction?: unknown;
  run: Step<RunResult>;
  approved?: { by: string; at: string; items: number };
  sent?: SendResult;
  calls: ApiCall[];
};
