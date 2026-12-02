"use client";

import { Check, Download, ExternalLink, LoaderCircle, PenLine, Play, RotateCcw, Send, Trash2, TriangleAlert, Undo2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, DemoBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorNotice } from "@/components/ui/ErrorNotice";
import { Input, Select } from "@/components/ui/Field";
import { JsonTree } from "@/components/ui/JsonTree";
import { api, asAppError, postJson } from "@/lib/client";
import { EHRS, getEhr, WRITE_PATH_LABELS } from "@/lib/ehrs";
import type { EhrPayload } from "@/lib/fhir";
import { formatDate, formatDay, STATUS_LABELS, visitStatus } from "@/lib/format";
import { ACTION_WORDS, ALLERGY_CATEGORIES, KIND_LABELS, MED_ACTIONS, ORDER_KINDS, PROBLEM_STATUSES, STATUS_WORDS, VITAL_NAMES, VITAL_TYPES } from "@/lib/items";
import { findQuote } from "@/lib/quote";
import type { AppError, Item, ItemFields, ItemKind, Visit } from "@/lib/types";
import { ApiCallsPanel } from "./ApiCallsPanel";

type VisitResponse = { visit: Visit; payload: EhrPayload };
const PRICE = { notes: 0.17, textToJson: 0.05 };
const KIND_ORDER: ItemKind[] = ["problem", "medication", "allergy", "no_allergies", "vital", "order", "follow_up"];
const clean = (i: Item) => i.found && i.issues.length === 0;

/** One visit for staff. `readOnly` (the admin, or a former provider's visit) shows results without changing anything. */
export function VisitView({
  initialVisit,
  initialPayload,
  readOnly,
  formerProvider,
}: {
  initialVisit: Visit;
  initialPayload: EhrPayload;
  readOnly: boolean;
  formerProvider: boolean;
}) {
  const router = useRouter();
  const [visit, setVisit] = useState(initialVisit);
  const [payload, setPayload] = useState(initialPayload);
  const [error, setError] = useState<AppError | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<"note" | "transcript">("note");

  const running = visit.run.status === "running";
  const done = visit.run.status === "done";
  const status = visitStatus(visit);
  const ehr = getEhr(visit.ehr);
  const items = visit.items;
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const pending = items.filter((i) => i.decision === "pending");
  const cleanPending = pending.filter(clean);
  const locked = readOnly || running || busy;

  const take = (r: VisitResponse) => {
    setVisit(r.visit);
    setPayload(r.payload);
  };

  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      try {
        take(await api<VisitResponse>(`/api/visits/${visit.id}`));
      } catch {
        // keep the last known state
      }
    }, 2000);
    return () => clearInterval(t);
  }, [running, visit.id]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(asAppError(err));
    } finally {
      setBusy(false);
    }
  }

  const run = () => act(async () => setVisit((await postJson<{ visit: Visit }>(`/api/visits/${visit.id}/run`, {})).visit));
  const changeEhr = (key: string) =>
    act(async () => take(await api<VisitResponse>(`/api/visits/${visit.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ehr: key }) })));
  const decide = (id: string, decision: Item["decision"]) => act(async () => take(await postJson<VisitResponse>(`/api/visits/${visit.id}/items`, { id, decision })));
  const saveFields = (id: string, fields: ItemFields) => act(async () => take(await postJson<VisitResponse>(`/api/visits/${visit.id}/items`, { id, fields })));
  const acceptClean = () => act(async () => take(await postJson<VisitResponse>(`/api/visits/${visit.id}/items`, { acceptClean: true })));
  const approve = () => act(async () => take(await postJson<VisitResponse>(`/api/visits/${visit.id}/approve`, {})));
  const unapprove = () => act(async () => take(await api<VisitResponse>(`/api/visits/${visit.id}/approve`, { method: "DELETE" })));
  const send = () => act(async () => take(await postJson<VisitResponse>(`/api/visits/${visit.id}/send`, {})));
  const remove = () =>
    act(async () => {
      if (!window.confirm("Delete this visit? This cannot be undone.")) return;
      await api(`/api/visits/${visit.id}`, { method: "DELETE" });
      router.push("/");
      router.refresh();
    });

  const firstName = visit.patient.name.split(" ")[0];
  const calls = visit.calls.filter((c) => !c.demo && c.ok);
  const notesCalls = calls.filter((c) => c.path.includes("/v3/notes")).length;
  const ttjCalls = calls.filter((c) => c.path.includes("text-to-json")).length;
  const spent = notesCalls * PRICE.notes + ttjCalls * PRICE.textToJson;
  const needsNote = visit.source === "transcript" && !visit.note;

  return (
    <div className="flex flex-col">
      <section className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-6 pt-10 pb-10">
        <p className="text-[14px] text-graphite">
          {visit.setting} · {formatDay(visit.visitDate)}
        </p>
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <h1 className="font-serif text-[40px] leading-[1.1] tracking-[-0.03em] md:text-[48px]">
            {firstName}&apos;s note <span className="text-sky">to {ehr.name.split(" (")[0]}</span>
          </h1>
          {readOnly ? null : (
            <Button variant="secondary" size="sm" onClick={remove} disabled={busy || running}>
              <Trash2 aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              Delete
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="outline">{STATUS_LABELS[status]}</Badge>
          <Badge tone="outline">{visit.source === "transcript" ? "Started from a transcript" : "Started from a note"}</Badge>
          {visit.patient.dob ? <Badge tone="outline">DOB {formatDay(visit.patient.dob)}</Badge> : null}
          <Badge tone="outline">
            {visit.provider.name}, {visit.provider.credentials}
          </Badge>
          {visit.sample ? <Badge tone="outline">Synthetic sample</Badge> : null}
          {formerProvider ? <Badge>Former provider</Badge> : null}
          {readOnly ? <Badge tone="outline">Read only</Badge> : null}
          {visit.demo ? <DemoBadge /> : null}
        </div>
      </section>

      <section className="bg-cream">
        <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-6 py-10">
          {!readOnly ? (
            <div className="flex flex-col gap-4 rounded-[16px] border border-fog bg-paper p-6 lg:flex-row lg:items-end">
              <label className="flex flex-1 flex-col gap-1.5 text-[14px] font-medium">
                EHR
                <Select value={visit.ehr} onChange={(e) => changeEhr(e.target.value)} disabled={locked}>
                  {EHRS.map((e) => (
                    <option key={e.key} value={e.key}>
                      {e.name} · {WRITE_PATH_LABELS[e.writePath]}
                    </option>
                  ))}
                </Select>
                <span className="text-[12px] font-normal text-graphite">Changing the EHR is free: the same data is reshaped in code.</span>
              </label>
              <div className="flex flex-col gap-1 lg:items-end">
                <Button onClick={run} disabled={locked}>
                  {done ? <RotateCcw aria-hidden className="h-4 w-4" strokeWidth={1.5} /> : <Play aria-hidden className="h-4 w-4" strokeWidth={1.5} />}
                  {done ? "Read again" : needsNote ? "Write the note and read it" : "Read the note"}
                </Button>
                <span className="text-[12px] text-graphite">
                  {visit.demo
                    ? "Demo mode: nothing is sent."
                    : done
                      ? "Already read: free (the result is cached by the note)."
                      : needsNote
                        ? "About $0.22: one Note Generation request and one Text to JSON request."
                        : "About $0.05: one Text to JSON request."}
                </span>
              </div>
            </div>
          ) : null}

          {running ? (
            <div role="status" className="flex items-center gap-3 rounded-[16px] border border-fog bg-paper p-6">
              <LoaderCircle aria-hidden className="h-5 w-5 animate-spin" strokeWidth={1.5} />
              <div className="flex flex-col">
                <span className="font-medium">{visit.run.progress ?? "Working"}...</span>
                <span className="text-[14px] text-graphite">
                  {needsNote ? "Sully Notes writes the note, then " : ""}Text to JSON pulls out the data, then the app adds standard codes and checks every item. Usually 10 to 40 seconds.
                </span>
              </div>
            </div>
          ) : null}
          {visit.run.status === "error" && visit.run.error ? <ErrorNotice error={visit.run.error} /> : null}
          {error ? <ErrorNotice error={error} /> : null}

          {visit.run.result ? <ChecksCard visit={visit} /> : null}

          <div className="grid items-start gap-6 lg:grid-cols-[1.15fr_1fr]">
            <div className="flex flex-col gap-6">
              <div className="flex flex-col gap-5 rounded-[16px] border border-fog bg-paper p-6 md:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <h2 className="text-[24px] font-medium tracking-[-0.02em]">Data for the EHR</h2>
                    {done ? (
                      <span className="text-[14px] text-graphite">
                        {items.length} items · {items.filter((i) => i.decision === "accepted").length} accepted · {items.filter((i) => i.decision === "dropped").length} dropped · {pending.length} to decide
                      </span>
                    ) : null}
                  </div>
                  {done && !readOnly && cleanPending.length ? (
                    <Button size="sm" variant="secondary" onClick={acceptClean} disabled={locked}>
                      <Check aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                      Accept {cleanPending.length} with no issues
                    </Button>
                  ) : null}
                </div>
                {!done ? (
                  <p className="text-graphite">{running ? "The note is being read." : "Read the note to pull out problems, medicines, allergies, vitals and orders."}</p>
                ) : !items.length ? (
                  <p className="rounded-[16px] border border-ink p-4 text-[15px]">
                    {visit.demo ? "Demo mode only replays the sample visits. Add your Sully keys to .env.local to read your own notes." : "Nothing was found in this note. Check that it has a plan, vitals or a medication list."}
                  </p>
                ) : (
                  KIND_ORDER.filter((k) => items.some((i) => i.kind === k)).map((kind) => (
                    <section key={kind} className="flex flex-col gap-2 border-t border-fog pt-4 first:border-t-0 first:pt-0">
                      <h3 className="text-[14px] font-semibold tracking-[0.02em] uppercase">{KIND_LABELS[kind]}</h3>
                      <ul className="flex flex-col gap-2">
                        {items
                          .filter((i) => i.kind === kind)
                          .map((item) => (
                            <ItemCard
                              key={item.id}
                              item={item}
                              placement={payload.placements.find((p) => p.itemId === item.id)}
                              active={selected === item.id}
                              readOnly={readOnly}
                              disabled={locked}
                              onShow={() => (setSelected(item.id), setRightTab("note"))}
                              onDecide={(d) => decide(item.id, d)}
                              onSave={(f) => saveFields(item.id, f)}
                            />
                          ))}
                      </ul>
                    </section>
                  ))
                )}
              </div>

              {done && items.length && !readOnly ? <ApproveCard visit={visit} pending={pending.length} problems={payload.problems} busy={locked} onApprove={approve} onUnapprove={unapprove} /> : null}
              {readOnly && visit.approved ? (
                <p className="text-[14px] text-graphite">
                  Approved by {visit.approved.by} on {formatDate(visit.approved.at)}.
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-4 rounded-[16px] border border-fog bg-paper p-6 lg:sticky lg:top-6 lg:max-h-[calc(100vh-48px)] lg:overflow-hidden md:p-8">
              {visit.source === "transcript" ? (
                <div role="tablist" aria-label="Source" className="flex w-fit gap-1 rounded-full border border-fog p-1">
                  {(["note", "transcript"] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="tab"
                      aria-selected={rightTab === t}
                      onClick={() => setRightTab(t)}
                      className={`rounded-full px-4 py-1.5 text-[14px] ${rightTab === t ? "bg-ink font-medium text-paper" : "hover:bg-cream"}`}
                    >
                      {t === "note" ? "Note (Sully Notes)" : "Transcript"}
                    </button>
                  ))}
                </div>
              ) : (
                <h2 className="text-[18px] font-medium">Visit note</h2>
              )}
              {rightTab === "transcript" ? (
                <pre className="min-h-0 overflow-y-auto font-sans text-[15px] leading-relaxed whitespace-pre-wrap">{visit.transcript}</pre>
              ) : visit.note ? (
                <NotePane note={visit.note} item={selected ? itemById.get(selected) : undefined} onClear={() => setSelected(null)} />
              ) : (
                <p className="text-[14px] text-graphite">Sully Notes writes the note from the transcript when you read it.</p>
              )}
            </div>
          </div>

          {done && items.length ? <OutputCard visit={visit} payload={payload} readOnly={readOnly} busy={locked} onSend={send} /> : null}

          <ApiCallsPanel calls={visit.calls} />
          {calls.length ? (
            <p className="text-[14px] text-graphite">
              {notesCalls ? `${notesCalls} Note Generation request${notesCalls === 1 ? "" : "s"} · ` : ""}
              {ttjCalls} Text to JSON request{ttjCalls === 1 ? "" : "s"} · RxNorm and the FHIR test server are free · about ${spent.toFixed(2)} at list prices
            </p>
          ) : null}
        </div>
      </section>
    </div>
  );
}

// ---------- Item card ----------

function detailLine(item: Item): string | null {
  const f = item.fields;
  switch (item.kind) {
    case "problem":
      return f.status ? STATUS_WORDS[f.status] : null;
    case "medication":
      return f.action ? ACTION_WORDS[f.action] : null;
    case "allergy":
      return f.category ? `Category: ${f.category}` : null;
    case "order":
      return f.reason ? `Reason: ${f.reason}` : null;
    default:
      return null;
  }
}

function ItemCard({
  item,
  placement,
  active,
  readOnly,
  disabled,
  onShow,
  onDecide,
  onSave,
}: {
  item: Item;
  placement?: EhrPayload["placements"][number];
  active: boolean;
  readOnly: boolean;
  disabled: boolean;
  onShow: () => void;
  onDecide: (d: Item["decision"]) => void;
  onSave: (f: ItemFields) => void;
}) {
  const [editing, setEditing] = useState(false);
  const dropped = item.decision === "dropped";
  const label = item.kind === "medication" ? item.label.split(" · ")[0] : item.label;
  const detail = detailLine(item);
  return (
    <li className={`flex flex-col gap-2 rounded-[16px] border p-4 ${active ? "border-ink" : "border-fog"} ${dropped ? "opacity-50" : ""}`}>
      <div className="flex flex-wrap items-start gap-2">
        <button type="button" onClick={onShow} aria-label={`Show ${item.id} in the note`} className="rounded-[30px] border border-fog bg-cream px-2 py-0.5 font-mono text-[11px] font-semibold hover:border-ink">
          {item.id}
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={`text-[16px] ${dropped ? "line-through" : ""}`}>{label}</span>
          <span className="flex flex-wrap gap-1">
            {detail ? <Badge tone="outline">{detail}</Badge> : null}
            {item.coding ? (
              <Badge tone="outline">
                {item.coding.source === "rxnorm" ? "RxNorm" : item.coding.source === "loinc" ? "LOINC" : "ICD-10"} {item.coding.code}
              </Badge>
            ) : null}
            {item.fields.icd10Code ? <Badge tone="outline">ICD-10 {item.fields.icd10Code}</Badge> : null}
            {placement ? <Badge tone={placement.where === "discrete" ? "sky" : "fog"}>{placement.where === "discrete" ? `Discrete · ${placement.resource}` : "Note text only"}</Badge> : null}
            {item.edited ? <Badge tone="fog">Edited</Badge> : null}
            {item.decision === "accepted" ? (
              <Badge tone="fog">
                <Check aria-hidden className="h-3 w-3" strokeWidth={2} />
                Accepted
              </Badge>
            ) : null}
          </span>
        </div>
        {!readOnly ? (
          <div className="flex gap-1">
            {item.decision !== "accepted" ? (
              <IconButton label="Accept" onClick={() => onDecide("accepted")} disabled={disabled}>
                <Check aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              </IconButton>
            ) : null}
            {item.kind !== "no_allergies" ? (
              <IconButton label="Edit" onClick={() => setEditing(!editing)} disabled={disabled}>
                <PenLine aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              </IconButton>
            ) : null}
            {item.decision !== "pending" ? (
              <IconButton label="Undo decision" onClick={() => onDecide("pending")} disabled={disabled}>
                <Undo2 aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              </IconButton>
            ) : null}
            {item.decision !== "dropped" ? (
              <IconButton label="Drop" onClick={() => onDecide("dropped")} disabled={disabled}>
                <X aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              </IconButton>
            ) : null}
          </div>
        ) : null}
      </div>
      {item.quote ? (
        <button type="button" onClick={onShow} className="text-left text-[14px] text-graphite italic hover:text-ink">
          &ldquo;{item.quote}&rdquo;{item.found ? "" : " (not found word for word)"}
        </button>
      ) : (
        <span className="text-[14px] text-graphite">No quote.</span>
      )}
      {item.issues.length ? (
        <ul className="flex flex-col gap-1 rounded-[4px] bg-cream p-2 text-[14px]">
          {item.issues.map((x) => (
            <li key={x} className="flex gap-2">
              <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
              {x}
            </li>
          ))}
        </ul>
      ) : null}
      {placement?.where === "note" && placement.why && !dropped ? <span className="text-[12px] text-graphite">{placement.why}</span> : null}
      {editing ? (
        <EditForm
          item={item}
          disabled={disabled}
          onCancel={() => setEditing(false)}
          onSave={(f) => {
            onSave(f);
            setEditing(false);
          }}
        />
      ) : null}
    </li>
  );
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={label} aria-label={label} onClick={onClick} disabled={disabled} className="rounded-full border border-fog p-2 hover:border-ink disabled:opacity-40">
      {children}
    </button>
  );
}

const FIELDS: Record<ItemKind, Array<{ key: keyof ItemFields; label: string; options?: readonly string[]; number?: boolean }>> = {
  problem: [
    { key: "name", label: "Problem" },
    { key: "icd10Code", label: "ICD-10 (only if written in the note)" },
    { key: "status", label: "Status", options: PROBLEM_STATUSES },
  ],
  medication: [
    { key: "name", label: "Medication" },
    { key: "dose", label: "Dose" },
    { key: "route", label: "Route" },
    { key: "frequency", label: "Frequency" },
    { key: "duration", label: "Duration" },
    { key: "action", label: "At this visit", options: MED_ACTIONS },
  ],
  allergy: [
    { key: "substance", label: "Substance" },
    { key: "reaction", label: "Reaction" },
    { key: "category", label: "Category", options: ["", ...ALLERGY_CATEGORIES] },
  ],
  vital: [
    { key: "type", label: "Vital", options: VITAL_TYPES },
    { key: "value", label: "Value (systolic for BP)", number: true },
    { key: "value2", label: "Diastolic (BP only)", number: true },
    { key: "unit", label: "Unit" },
  ],
  order: [
    { key: "kind", label: "Kind", options: ORDER_KINDS },
    { key: "name", label: "Order" },
    { key: "reason", label: "Reason" },
  ],
  follow_up: [{ key: "when", label: "When" }],
  no_allergies: [],
};

function optionLabel(key: keyof ItemFields, v: string): string {
  if (!v) return "Not set";
  if (key === "status") return STATUS_WORDS[v as keyof typeof STATUS_WORDS];
  if (key === "action") return ACTION_WORDS[v as keyof typeof ACTION_WORDS];
  if (key === "type") return VITAL_NAMES[v as keyof typeof VITAL_NAMES];
  return v[0].toUpperCase() + v.slice(1);
}

function EditForm({ item, disabled, onCancel, onSave }: { item: Item; disabled: boolean; onCancel: () => void; onSave: (f: ItemFields) => void }) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(FIELDS[item.kind].map((f) => [f.key, item.fields[f.key] == null ? "" : String(item.fields[f.key])])),
  );
  return (
    <form
      className="grid gap-3 rounded-[16px] bg-cream p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        const out: Record<string, unknown> = {};
        for (const f of FIELDS[item.kind]) out[f.key] = values[f.key] === "" ? null : f.number ? Number(values[f.key]) : values[f.key];
        onSave(out as ItemFields);
      }}
    >
      {FIELDS[item.kind].map((f) => (
        <label key={f.key} className="flex flex-col gap-1 text-[13px] font-medium">
          {f.label}
          {f.options ? (
            <Select value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
              {f.options.map((o) => (
                <option key={o} value={o}>
                  {optionLabel(f.key, o)}
                </option>
              ))}
            </Select>
          ) : (
            <Input value={values[f.key]} inputMode={f.number ? "decimal" : undefined} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
          )}
        </label>
      ))}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={disabled}>
          <Check aria-hidden className="h-4 w-4" strokeWidth={1.5} />
          Save, accept and re-check
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// ---------- Note pane ----------

function NotePane({ note, item, onClear }: { note: string; item?: Item; onClear: () => void }) {
  const markRef = useRef<HTMLElement>(null);
  const at = item ? findQuote(note, item.quote) : null;
  useEffect(() => {
    markRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [item?.id]);
  return (
    <div className="flex min-h-0 flex-col gap-3">
      {item ? (
        <div className="flex items-start gap-2 rounded-[16px] bg-cream p-3 text-[14px]">
          <span className="flex-1">
            <span className="font-mono font-semibold">{item.id}</span> {item.label}. {at ? "Highlighted below." : item.quote ? `Not found word for word: "${item.quote}"` : "No quote."}
          </span>
          <button type="button" onClick={onClear} aria-label="Clear highlight" className="rounded-full p-1 hover:bg-paper">
            <X aria-hidden className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      ) : (
        <p className="text-[14px] text-graphite">Click an item&apos;s ID or quote to see where it comes from.</p>
      )}
      <pre className="min-h-0 overflow-y-auto font-sans text-[15px] leading-relaxed whitespace-pre-wrap">
        <NoteText note={note} mark={at} markRef={markRef} />
      </pre>
    </div>
  );
}

/**
 * The note as the clinician reads it: markdown heading marks (###) and bold marks (**)
 * are hidden and headings are bold. Offsets map back to the raw note, so the highlight
 * still covers the exact quote.
 */
function displayNote(note: string) {
  const at: number[] = new Array(note.length + 1);
  const headings: Array<[number, number]> = [];
  let out = "";
  let headingFrom = -1;
  let i = 0;
  while (i < note.length) {
    if (i === 0 || note[i - 1] === "\n") {
      const m = /^#{1,6}[ \t]+/.exec(note.slice(i, i + 12));
      if (m) {
        for (let k = 0; k < m[0].length; k++) at[i + k] = out.length;
        i += m[0].length;
        headingFrom = out.length;
        continue;
      }
    }
    if (note[i] === "*" && note[i + 1] === "*") {
      at[i] = at[i + 1] = out.length;
      i += 2;
      continue;
    }
    if (note[i] === "\n" && headingFrom >= 0) {
      headings.push([headingFrom, out.length]);
      headingFrom = -1;
    }
    at[i] = out.length;
    out += note[i];
    i++;
  }
  if (headingFrom >= 0) headings.push([headingFrom, out.length]);
  at[note.length] = out.length;
  return { text: out, at, headings };
}

function NoteText({ note, mark, markRef }: { note: string; mark: { start: number; end: number } | null; markRef: React.RefObject<HTMLElement | null> }) {
  const { text, at, headings } = useMemo(() => displayNote(note), [note]);
  const m = mark ? [at[mark.start], at[mark.end]] : null;
  const cuts = new Set<number>([0, text.length]);
  for (const [a, b] of headings) cuts.add(a).add(b);
  if (m) cuts.add(m[0]).add(m[1]);
  const points = [...cuts].sort((a, b) => a - b);
  const pieces = points.slice(0, -1).map((a, k) => ({ a, b: points[k + 1] })).filter((p) => p.a < p.b);
  const firstMark = m ? pieces.findIndex((p) => p.a >= m[0] && p.b <= m[1]) : -1;
  return (
    <>
      {pieces.map(({ a, b }, k) => {
        const piece = text.slice(a, b);
        const bold = headings.some(([h0, h1]) => a >= h0 && b <= h1);
        if (m && a >= m[0] && b <= m[1]) {
          return (
            <mark key={a} ref={k === firstMark ? markRef : undefined} className={`rounded-[4px] bg-sky/60 px-0.5 text-ink ${bold ? "font-semibold" : ""}`}>
              {piece}
            </mark>
          );
        }
        return (
          <span key={a} className={bold ? "font-semibold" : undefined}>
            {piece}
          </span>
        );
      })}
    </>
  );
}

// ---------- Checks, approval, output ----------

function ChecksCard({ visit }: { visit: Visit }) {
  const checks = visit.run.result!.checks;
  const failing = checks.filter((c) => !c.pass);
  return (
    <div className={`flex flex-col gap-4 rounded-[16px] border bg-paper p-6 md:p-8 ${failing.length ? "border-ink" : "border-fog"}`}>
      <h2 className="text-[24px] font-medium tracking-[-0.02em]">{failing.length ? `${failing.length} check${failing.length === 1 ? "" : "s"} found something to look at` : "All checks passed"}</h2>
      <ul className="grid gap-2 md:grid-cols-2">
        {checks.map((c) => (
          <li key={c.id} className="flex items-start gap-2 text-[15px]">
            {c.pass ? <Check aria-label="Passed" className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} /> : <TriangleAlert aria-label="Needs a look" className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />}
            <span>
              <span className="font-medium">{c.label}</span> <span className="text-graphite">· {c.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-graphite">Checks are plain code: they compare each item with its quote and the note, check units and ranges, and validate the FHIR bundle. They do not replace your review.</p>
    </div>
  );
}

function ApproveCard({
  visit,
  pending,
  problems,
  busy,
  onApprove,
  onUnapprove,
}: {
  visit: Visit;
  pending: number;
  problems: string[];
  busy: boolean;
  onApprove: () => void;
  onUnapprove: () => void;
}) {
  if (visit.approved) {
    return (
      <div className="flex flex-col gap-3 rounded-[16px] border border-fog bg-paper p-6 md:flex-row md:items-center">
        <Check aria-hidden className="h-5 w-5" strokeWidth={1.5} />
        <p className="flex-1 text-[15px]">
          Approved by {visit.approved.by} on {formatDate(visit.approved.at)}: {visit.approved.items} item{visit.approved.items === 1 ? "" : "s"} go to the EHR.
        </p>
        <Button size="sm" variant="secondary" onClick={onUnapprove} disabled={busy}>
          Take back approval
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 rounded-[16px] border border-fog bg-paper p-6">
      <h2 className="text-[18px] font-medium">Approve for the EHR</h2>
      <p className="text-[14px] text-graphite">Accept, edit or drop every item. Only accepted items are filed, and nothing is sent before you approve.</p>
      {pending ? <p className="text-[14px]">{pending} item{pending === 1 ? " still needs" : "s still need"} a decision.</p> : null}
      {problems.length ? <p className="text-[14px]">The FHIR bundle is not complete: {problems.join(" ")}</p> : null}
      <div>
        <Button onClick={onApprove} disabled={busy || pending > 0 || problems.length > 0}>
          <Check aria-hidden className="h-4 w-4" strokeWidth={1.5} />
          Approve
        </Button>
      </div>
    </div>
  );
}

function download(name: string, text: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function OutputCard({ visit, payload, readOnly, busy, onSend }: { visit: Visit; payload: EhrPayload; readOnly: boolean; busy: boolean; onSend: () => void }) {
  const ehr = getEhr(visit.ehr);
  const discrete = payload.placements.filter((p) => p.where === "discrete");
  const slug = `${visit.patient.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${visit.visitDate}`;
  const ehrPayload = payload.bundle ?? payload.athena;
  return (
    <div className="flex flex-col gap-6 rounded-[16px] border border-fog bg-paper p-6 md:p-8">
      <div className="flex flex-col gap-2">
        <p className="text-[14px] text-graphite">{visit.approved ? "Approved. This is what goes in." : "Preview. Approve to file it."}</p>
        <h2 className="text-[24px] font-medium tracking-[-0.02em]">What goes to {ehr.name}</h2>
        <div className="flex flex-wrap gap-2">
          <Badge tone="outline">{WRITE_PATH_LABELS[ehr.writePath]}</Badge>
          <Badge tone="outline">{payload.noteIncluded ? "Note included" : "Note not included"}</Badge>
          <Badge tone="outline">
            {discrete.length} discrete item{discrete.length === 1 ? "" : "s"}
          </Badge>
        </div>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-3 text-[15px]">
          <p>
            <span className="font-medium">Can an app write a note? </span>
            {ehr.headline}
          </p>
          <p>
            <span className="font-medium">The note: </span>
            {ehr.note}
          </p>
          {payload.notes.length ? (
            <ul className="flex flex-col gap-1 text-[14px] text-graphite">
              {payload.notes.map((n) => (
                <li key={n}>• {n}</li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-col gap-1">
            <span className="font-medium">To connect the real {ehr.name.split(" (")[0]}</span>
            <ol className="flex list-decimal flex-col gap-1 pl-5 text-[14px]">
              {ehr.connect.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ol>
            <span className="text-[13px] text-graphite">Sandbox: {ehr.sandbox}</span>
            <span className="text-[13px] text-graphite">
              Checked against {ehr.name}&apos;s public docs on {formatDay(ehr.verifiedOn)}.{" "}
              {ehr.sources[0] ? (
                <a href={ehr.sources[0]} target="_blank" rel="noreferrer" className="underline">
                  Source
                </a>
              ) : null}
            </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            {ehrPayload ? (
              <Button size="sm" variant="secondary" onClick={() => download(`${slug}-${ehr.key}.json`, JSON.stringify(ehrPayload, null, 2))}>
                <Download aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                {payload.format === "athena-sections" ? "athena requests" : `${ehr.name.split(" (")[0]} bundle`}
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" onClick={() => download(`${slug}-fhir-r4.json`, JSON.stringify(payload.standard, null, 2))}>
              <Download aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              Standard FHIR bundle
            </Button>
            <Button size="sm" variant="secondary" onClick={() => download(`${slug}-note.txt`, visit.note, "text/plain")}>
              <Download aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              Note text
            </Button>
          </div>
          <div className="max-h-[420px] overflow-auto rounded-[16px] border border-fog p-3 text-[13px]">
            <JsonTree value={ehrPayload ?? payload.standard} />
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 border-t border-fog pt-5">
        <h3 className="text-[18px] font-medium">Send it to a FHIR test server</h3>
        <p className="text-[14px] text-graphite">
          Posts the {payload.bundle ? "bundle above" : "standard FHIR bundle"} as one transaction to the public HAPI FHIR R4 server and shows the IDs it creates. Only synthetic sample visits are sent: anyone can read a public test server.
        </p>
        {!readOnly ? (
          <div>
            <Button onClick={onSend} disabled={busy || !visit.approved || !visit.sample}>
              <Send aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              {visit.sent?.ok ? "Send again" : "Send to the test server"}
            </Button>
            {!visit.approved ? <span className="ml-3 text-[13px] text-graphite">Approve first.</span> : !visit.sample ? <span className="ml-3 text-[13px] text-graphite">Samples only. Download the bundle instead.</span> : null}
          </div>
        ) : null}
        {visit.sent ? (
          visit.sent.ok ? (
            <div className="flex flex-col gap-2 rounded-[16px] bg-cream p-4 text-[14px]">
              <span className="font-medium">
                {visit.sent.created.length} resources created on {visit.sent.server.replace(/^https?:\/\//, "")} · {formatDate(visit.sent.at)}
              </span>
              <ul className="grid gap-1 sm:grid-cols-2">
                {visit.sent.created.map((c) => (
                  <li key={c.url || c.id}>
                    {c.url ? (
                      <a href={c.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
                        {c.resourceType}/{c.id}
                        <ExternalLink aria-hidden className="h-3 w-3" strokeWidth={1.5} />
                      </a>
                    ) : (
                      `${c.resourceType} ${c.status}`
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ErrorNotice error={{ title: "The test server said no", message: visit.sent.error ?? "Unknown error." }} />
          )
        ) : null}
      </div>
    </div>
  );
}
