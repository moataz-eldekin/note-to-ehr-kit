import { NextResponse } from "next/server";
import { requireVisitAccess } from "@/lib/auth";
import { isClean } from "@/lib/checks";
import { ALLERGY_CATEGORIES, labelFor, MED_ACTIONS, ORDER_KINDS, PROBLEM_STATUSES, VITAL_TYPES } from "@/lib/items";
import { buildPayload } from "@/lib/fhir";
import { errorResponse, readJsonBody } from "@/lib/http";
import { addCodes, recheck } from "@/lib/pipeline";
import { updateVisit } from "@/lib/store";
import type { ApiCall, Item, ItemFields } from "@/lib/types";

/**
 * POST /api/visits/[id]/items: the clinician's decisions. Plain code, free.
 *   {id, decision: "accepted" | "dropped" | "pending"}
 *   {id, fields: {...}}          edit an item (it is marked edited and checked again)
 *   {acceptClean: true}          accept every pending item with no issues
 * Any change takes back the approval.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/visits/[id]/items">) {
  const access = await requireVisitAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  if (access.visit.run.status !== "done") return errorResponse({ title: "Not ready", message: "Read the note first." }, 409);
  const body = await readJsonBody(request);
  if (!body) return errorResponse({ title: "Check the request", message: "Send JSON." });

  let items = access.visit.items;
  const calls: ApiCall[] = [];
  if (body.acceptClean === true) {
    items = items.map((i) => (i.decision === "pending" && isClean(i) ? { ...i, decision: "accepted" } : i));
  } else {
    const target = items.find((i) => i.id === body.id);
    if (!target) return errorResponse({ title: "Not found", message: "That item does not exist." }, 404);
    let next: Item = target;
    if (body.decision === "accepted" || body.decision === "dropped" || body.decision === "pending") next = { ...next, decision: body.decision };
    if (body.fields && typeof body.fields === "object") {
      const fields = cleanFields(target, body.fields as Record<string, unknown>);
      if ("error" in fields) return errorResponse({ title: "Check the item", message: fields.error });
      next = { ...next, fields: fields.value, label: labelFor(target.kind, fields.value), edited: true, decision: "accepted" };
      if (target.kind === "medication" && fields.value.name !== target.fields.name) [next] = await addCodes([{ ...next, coding: undefined }], calls);
    }
    items = items.map((i) => (i.id === target.id ? next : i));
  }

  const visit = await updateVisit(access.visit.id, (v) => {
    v.items = items;
    v.approved = undefined;
    v.sent = undefined;
    v.calls.push(...calls);
    Object.assign(v, recheck(v));
  });
  return NextResponse.json({ visit, payload: buildPayload(visit) });
}

const str = (v: unknown, max = 160) => {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
  return s || null;
};
const num = (v: unknown) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};
function oneOf<T extends string>(v: unknown, options: readonly T[], current: T | undefined): T | undefined {
  return options.includes(v as T) ? (v as T) : current;
}

/** Keeps only the fields this kind of item has, with the same limits as extraction. */
function cleanFields(item: Item, input: Record<string, unknown>): { value: ItemFields } | { error: string } {
  const f = item.fields;
  switch (item.kind) {
    case "problem": {
      const name = str(input.name);
      if (!name) return { error: "A problem needs a name." };
      return { value: { name, icd10Code: str(input.icd10Code, 12)?.toUpperCase() ?? null, status: oneOf(input.status, PROBLEM_STATUSES, f.status) } };
    }
    case "medication": {
      const name = str(input.name, 120);
      if (!name) return { error: "A medicine needs a name." };
      return {
        value: {
          name,
          dose: str(input.dose, 60),
          route: str(input.route, 40),
          frequency: str(input.frequency, 80),
          duration: str(input.duration, 60),
          action: oneOf(input.action, MED_ACTIONS, f.action),
        },
      };
    }
    case "allergy": {
      const substance = str(input.substance, 120);
      if (!substance) return { error: "An allergy needs a substance." };
      const category = input.category === null || input.category === "" ? null : (oneOf(input.category, ALLERGY_CATEGORIES, f.category ?? undefined) ?? null);
      return { value: { substance, reaction: str(input.reaction, 120), category } };
    }
    case "vital": {
      const value = num(input.value);
      const value2 = num(input.value2);
      if (value === null || Number.isNaN(value)) return { error: "Enter the value as a number." };
      if (Number.isNaN(value2)) return { error: "Enter the second value as a number." };
      return { value: { type: oneOf(input.type, VITAL_TYPES, f.type), value, value2, unit: str(input.unit, 20) } };
    }
    case "order": {
      const name = str(input.name);
      if (!name) return { error: "An order needs a name." };
      return { value: { kind: oneOf(input.kind, ORDER_KINDS, f.kind), name, reason: str(input.reason) } };
    }
    case "follow_up": {
      const when = str(input.when, 120);
      if (!when) return { error: "Say when." };
      return { value: { when } };
    }
    case "no_allergies":
      return { value: {} };
  }
}
