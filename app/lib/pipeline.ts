/**
 * The whole pipeline for one visit:
 *   1. (transcript only) Sully Note Generation writes the note: POST /v3/notes
 *   2. Sully Text to JSON pulls out the discrete data, each item with a quote (cached by the note's hash)
 *   3. free standard codes: LOINC for vitals, RxNorm for medicines (NLM RxNav)
 *   4. plain-code checks on every item, and a FHIR check on the bundle
 *   5. the result waits for the clinician: accept, edit or drop each item, then approve.
 *      Nothing is filed automatically.
 *
 * Never runs twice at once for the same visit, and never retries a billable request.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { checkItems, summarize } from "./checks";
import { rxnormLookup, vitalCoding } from "./codes";
import { isDemoMode } from "./config";
import { toAppError } from "./errors";
import { buildItems, extractItems, itemsInput, itemsKey, ITEMS_SCHEMA } from "./extract";
import { buildPayload } from "./fhir";
import { demoResults } from "./samples";
import { demoCall, generateNote, NOTES_PATH, SullyError, TEXT_TO_JSON_PATH, type NoteTemplate } from "./sully";
import { getVisit, updateVisit } from "./store";
import type { ApiCall, Item, Visit } from "./types";

const STALE_MS = 5 * 60_000;

/** Anique's outpatient SOAP template from the Ambient AI scribe kit (config/outpatient-soap.json). */
async function soapTemplate(): Promise<NoteTemplate> {
  return JSON.parse(await fs.readFile(path.join(process.cwd(), "config", "outpatient-soap.json"), "utf8")) as NoteTemplate;
}

/** Marks the run as started. Returns false if a run is already in progress. */
export async function claimRun(id: string): Promise<boolean> {
  let claimed = false;
  await updateVisit(id, (v) => {
    const running = v.run.status === "running" && v.run.startedAt && Date.now() - new Date(v.run.startedAt).getTime() < STALE_MS;
    if (running) return;
    const needsNote = v.source === "transcript" && !v.note;
    v.run = { status: "running", startedAt: new Date().toISOString(), progress: needsNote ? "Writing the note" : "Reading the note" };
    claimed = true;
  });
  return claimed;
}

export type RunHooks = {
  /** Called before each billable call. Return false to stop (for example a daily cap). */
  allowCall?: () => Promise<boolean>;
};

export async function runVisit(id: string, hooks: RunHooks = {}): Promise<Visit | undefined> {
  const start = await getVisit(id);
  if (!start) return undefined;
  const demo = isDemoMode();
  const recorded = await demoResults(start.sample);
  const calls: ApiCall[] = [];
  let limited = false;
  const allow = async () => {
    if (demo) return false;
    if (!hooks.allowCall) return true;
    const ok = await hooks.allowCall();
    if (!ok) limited = true;
    return ok;
  };
  const record = async <T extends { call: ApiCall }>(fn: () => Promise<T>): Promise<T> => {
    try {
      const r = await fn();
      calls.push(r.call);
      return r;
    } catch (err) {
      if (err instanceof SullyError) calls.push(err.call);
      throw err;
    }
  };

  try {
    // 1. Transcript -> note (Sully Note Generation)
    let note = start.note;
    if (start.source === "transcript" && !note) {
      const template = await soapTemplate();
      const context = { patient: { name: start.patient.name, ...(start.patient.sex ? { gender: start.patient.sex.toLowerCase() } : {}) } };
      const body = { transcript: start.transcript ?? "", template, clinicalContext: context };
      if (await allow()) {
        note = (await record(() => generateNote(start.transcript ?? "", template, context, "Write the note from the transcript"))).note;
      } else if (recorded?.note) {
        note = recorded.note;
        calls.push(recordedCall("Write the note from the transcript", body, { requestId: "recorded", note: recorded.note }, NOTES_PATH, demo));
      } else if (limited) {
        throw limitError();
      } else {
        throw new Error("Demo mode can only replay the sample transcripts. Add your Sully keys to write a note from your own transcript.");
      }
      await updateVisit(id, (v) => {
        v.note = note;
        v.calls.push(...calls.splice(0));
        v.run.progress = "Reading the note";
      });
    }

    // 2. Note -> discrete items (Sully Text to JSON), cached by the note's hash
    const visit = (await getVisit(id))!;
    const textHash = itemsKey(note);
    let items: Item[] = visit.items;
    let extraction: unknown = visit.extraction;
    if (visit.textHash !== textHash || !items.length) {
      const body = { text: itemsInput(note, visit.visitDate, visit.setting), schema: ITEMS_SCHEMA };
      if (await allow()) {
        const r = await record(() => extractItems(note, visit.visitDate, visit.setting));
        items = r.items;
        extraction = r.raw;
      } else if (recorded?.extraction && (!recorded.note || recorded.note === note || visit.sample)) {
        items = buildItems(recorded.extraction, note);
        extraction = recorded.extraction;
        calls.push(recordedCall("Pull out the discrete data", body, { data: recorded.extraction }, TEXT_TO_JSON_PATH, demo));
      } else if (limited) {
        throw limitError();
      } else {
        items = [];
        const call = demoCall("Pull out the discrete data", body, { data: {} }, TEXT_TO_JSON_PATH);
        call.note = "Demo mode: no recorded run for this note, so nothing was pulled out. Add your Sully keys to read it.";
        calls.push(call);
      }
      await updateVisit(id, (v) => {
        v.items = items;
        v.extraction = extraction;
        v.textHash = textHash;
        v.approved = undefined;
        v.sent = undefined;
        v.calls.push(...calls.splice(0));
        v.run.progress = "Adding standard codes";
      });
    }

    // 3. Standard codes (free)
    items = await addCodes(items, calls);

    // 4. Checks
    return await updateVisit(id, (v) => {
      v.items = checkItems(items, v.note);
      v.run = { status: "done", startedAt: v.run.startedAt, finishedAt: new Date().toISOString(), result: { checks: summarize(v.items, buildPayload(v).problems) } };
      v.calls.push(...calls.splice(0));
    });
  } catch (err) {
    return await updateVisit(id, (v) => {
      v.run = { ...v.run, status: "error", finishedAt: new Date().toISOString(), progress: undefined, error: toAppError(err) };
      v.calls.push(...calls.splice(0));
      if (err instanceof SullyError && !v.calls.some((c) => c.id === err.call.id)) v.calls.push(err.call);
    });
  }
}

/** LOINC for vitals (fixed table) and RxNorm for medicines (RxNav lookup, cached, never blocking). */
export async function addCodes(items: Item[], calls: ApiCall[]): Promise<Item[]> {
  return Promise.all(
    items.map(async (item) => {
      if (item.kind === "vital" && item.fields.type) return { ...item, coding: vitalCoding(item.fields.type) };
      if (item.kind === "medication" && item.fields.name) {
        if (item.coding?.source === "rxnorm" && item.coding.display === item.fields.name.toLowerCase().trim()) return item;
        const { coding, call } = await rxnormLookup(item.fields.name);
        if (call) calls.push(call);
        return { ...item, coding: coding ?? undefined };
      }
      return item;
    }),
  );
}

/** Re-runs the checks after the clinician edits or decides (plain code, free). */
export function recheck(visit: Visit): Visit {
  const items = checkItems(visit.items, visit.note);
  const next = { ...visit, items };
  return { ...next, run: { ...visit.run, result: { checks: summarize(items, buildPayload(next).problems) } } };
}

function recordedCall(label: string, body: unknown, response: unknown, path: string, demo: boolean): ApiCall {
  const call = demoCall(`${label}${demo ? "" : " (recorded)"}`, body, response, path);
  call.note = demo ? "Demo mode: this request was not sent. The response is a recorded live run." : "Today's live limit is used up, so this is a recorded live run. The request was not sent.";
  return call;
}

function limitError() {
  return new Error("Today's live limit for this demo is used up. Try a sample visit, which replays a recorded run, or come back tomorrow.");
}
