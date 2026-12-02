import { after, NextResponse } from "next/server";
import { requireVisitAccess } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { claimRun, runVisit } from "@/lib/pipeline";
import { getVisit } from "@/lib/store";

export const maxDuration = 300;

/**
 * POST /api/visits/[id]/run: write the note from the transcript (Note Generation,
 * transcript visits only), pull out the discrete data (Text to JSON, once per note),
 * add standard codes and run the checks. Returns at once; the page polls
 * GET /api/visits/[id]. Owner only. A second request while one is running gets 409.
 */
export async function POST(_request: Request, ctx: RouteContext<"/api/visits/[id]/run">) {
  const access = await requireVisitAccess((await ctx.params).id, true);
  if (access instanceof NextResponse) return access;
  if (!(await claimRun(access.visit.id))) return errorResponse({ title: "Already running", message: "This note is already being read." }, 409);
  after(() => runVisit(access.visit.id));
  return NextResponse.json({ visit: await getVisit(access.visit.id) });
}
