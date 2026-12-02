import { NextResponse } from "next/server";
import { requireVisitAccess } from "@/lib/auth";
import { isEhrKey } from "@/lib/ehrs";
import { buildPayload } from "@/lib/fhir";
import { errorResponse, readJsonBody } from "@/lib/http";
import { recheck } from "@/lib/pipeline";
import { deleteVisit, updateVisit } from "@/lib/store";

/** GET /api/visits/[id]: the visit, plus what would go to its EHR (built in plain code on every read, free). */
export async function GET(_request: Request, ctx: RouteContext<"/api/visits/[id]">) {
  const access = await requireVisitAccess((await ctx.params).id);
  if (access instanceof NextResponse) return access;
  return NextResponse.json({ visit: access.visit, payload: buildPayload(access.visit) });
}

/**
 * PATCH /api/visits/[id] {ehr}: shape the data for another EHR. Free: the items
 * Text to JSON already pulled out are reused. Takes back any approval.
 */
export async function PATCH(request: Request, ctx: RouteContext<"/api/visits/[id]">) {
  const access = await requireVisitAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  const body = await readJsonBody(request);
  if (!isEhrKey(body?.ehr)) return errorResponse({ title: "Check the EHR", message: "Choose one of the 10 EHRs." });
  if (access.visit.run.status === "running") return errorResponse({ title: "Still running", message: "Wait for the note to finish." }, 409);
  const visit = await updateVisit(access.visit.id, (v) => {
    v.ehr = body.ehr as typeof v.ehr;
    v.approved = undefined;
    v.sent = undefined;
    if (v.run.result) Object.assign(v, recheck(v));
  });
  return NextResponse.json({ visit, payload: buildPayload(visit) });
}

export async function DELETE(_request: Request, ctx: RouteContext<"/api/visits/[id]">) {
  const access = await requireVisitAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  await deleteVisit(access.visit.id);
  return new NextResponse(null, { status: 204 });
}
