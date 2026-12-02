import type { Visit } from "./types";

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

/** "2026-08-14" -> "Aug 14, 2026" (no time zone shift). */
export function formatDay(day: string): string {
  const m = day.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return day;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export type VisitStatus = "new" | "reading" | "review" | "approved" | "sent" | "error";

export function visitStatus(v: Pick<Visit, "run" | "approved" | "sent">): VisitStatus {
  if (v.run.status === "running") return "reading";
  if (v.run.status === "error") return "error";
  if (!v.run.result) return "new";
  if (v.sent?.ok) return "sent";
  if (v.approved) return "approved";
  return "review";
}

export const STATUS_LABELS: Record<VisitStatus, string> = {
  new: "Not read",
  reading: "Reading",
  review: "Needs review",
  approved: "Approved",
  sent: "Sent to test server",
  error: "Needs attention",
};
