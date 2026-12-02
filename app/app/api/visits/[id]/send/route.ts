import { NextResponse } from "next/server";
import { requireVisitAccess } from "@/lib/auth";
import { buildPayload } from "@/lib/fhir";
import { errorResponse } from "@/lib/http";
import { sendBundle } from "@/lib/send";
import { updateVisit } from "@/lib/store";

export const maxDuration = 60;

/**
 * POST /api/visits/[id]/send: send the approved bundle to the public FHIR test server.
 * Approved visits only, and only synthetic samples: a pasted note could hold real
 * patient data, and anyone can read a public test server.
 * EHRs that take FHIR get their own bundle; the others send the standard bundle.
 */
export async function POST(_request: Request, ctx: RouteContext<"/api/visits/[id]/send">) {
  const access = await requireVisitAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  const v = access.visit;
  if (!v.approved) return errorResponse({ title: "Approve first", message: "Nothing is sent before the clinician approves." }, 409);
  if (!v.sample) {
    return errorResponse({ title: "Samples only", message: "Only the synthetic sample visits go to the public test server. Download the bundle instead, or point FHIR_TEST_SERVER at your own sandbox." }, 403);
  }
  const payload = buildPayload(v);
  const { result, call } = await sendBundle(payload.bundle ?? payload.standard);
  const visit = await updateVisit(v.id, (x) => {
    x.sent = result;
    x.calls.push(call);
  });
  return NextResponse.json({ visit, payload: buildPayload(visit) });
}
