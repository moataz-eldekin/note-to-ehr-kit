import { NextResponse } from "next/server";
import { requireVisitAccess } from "@/lib/auth";
import { buildPayload } from "@/lib/fhir";
import { errorResponse } from "@/lib/http";
import { updateVisit } from "@/lib/store";

/**
 * POST /api/visits/[id]/approve: the clinician signs off on what goes to the EHR.
 * Every item needs a decision (accepted or dropped) and the FHIR check must pass.
 * DELETE takes the approval back.
 */
export async function POST(_request: Request, ctx: RouteContext<"/api/visits/[id]/approve">) {
  const access = await requireVisitAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  const v = access.visit;
  if (v.run.status !== "done") return errorResponse({ title: "Nothing to approve", message: "Read the note first." }, 409);
  const pending = v.items.filter((i) => i.decision === "pending");
  if (pending.length) {
    return errorResponse({ title: "Decide every item", message: `${pending.length} item${pending.length === 1 ? " needs" : "s need"} a decision: accept, edit or drop.` });
  }
  const accepted = v.items.filter((i) => i.decision === "accepted").length;
  const problems = buildPayload({ ...v, approved: { by: "", at: new Date().toISOString(), items: accepted } }).problems;
  if (problems.length) return errorResponse({ title: "The bundle is not complete", message: problems.join(" ") });
  const visit = await updateVisit(v.id, (x) => {
    x.approved = { by: `${access.user.name}${x.provider.credentials ? `, ${x.provider.credentials}` : ""}`, at: new Date().toISOString(), items: accepted };
  });
  return NextResponse.json({ visit, payload: buildPayload(visit) });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/visits/[id]/approve">) {
  const access = await requireVisitAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  const visit = await updateVisit(access.visit.id, (v) => {
    v.approved = undefined;
    v.sent = undefined;
  });
  return NextResponse.json({ visit, payload: buildPayload(visit) });
}
