"use client";

import { FlaskConical, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ErrorNotice } from "@/components/ui/ErrorNotice";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { asAppError, postJson } from "@/lib/client";
import { EHRS, getEhr, WRITE_PATH_LABELS } from "@/lib/ehrs";
import { formatDay } from "@/lib/format";
import type { SampleVisit } from "@/lib/samples";
import type { AppError } from "@/lib/types";

const MAX = { note: 30_000, transcript: 60_000 };

export function NewVisitForm({ samples }: { samples: SampleVisit[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [patientName, setPatientName] = useState("");
  const [dob, setDob] = useState("");
  const [sex, setSex] = useState("");
  const [visitDate, setVisitDate] = useState(new Date().toISOString().slice(0, 10));
  const [setting, setSetting] = useState("Clinic visit");
  const [ehr, setEhr] = useState("epic");
  const [source, setSource] = useState<"note" | "transcript">("note");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  async function create(body: unknown, key: string) {
    setBusy(key);
    setError(null);
    try {
      const { id } = await postJson<{ id: string }>("/api/visits", body);
      router.push(`/visits/${id}`);
    } catch (err) {
      setError(asAppError(err));
      setBusy(null);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void create({ patientName, dob, sex, visitDate, setting, ehr, source, text }, "form");
  }

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!/\.(txt|md)$/i.test(file.name)) return setError({ title: "Text files only", message: "Upload a .txt or .md file, or paste the text." });
    if (file.size > MAX[source] * 2) return setError({ title: "File too large", message: `A ${source} can be up to ${MAX[source].toLocaleString()} characters.` });
    setText((await file.text()).slice(0, MAX[source]));
  }

  const chosen = getEhr(ehr);

  return (
    <div className="flex flex-col gap-10">
      {samples.length ? (
        <section className="flex flex-col gap-4" aria-labelledby="samples-heading">
          <div className="flex items-center gap-2">
            <FlaskConical aria-hidden className="h-5 w-5" strokeWidth={1.5} />
            <h2 id="samples-heading" className="text-[24px] font-medium tracking-[-0.02em]">
              Start with a sample visit
            </h2>
          </div>
          <p className="text-[14px] text-graphite">Synthetic notes written for this kit. Each one hides something that should not be filed as written. You can switch the EHR after loading.</p>
          <ul className="grid gap-3 md:grid-cols-2">
            {samples.map((s) => (
              <li key={s.slug} className="flex flex-col gap-3 rounded-[16px] border border-fog bg-paper p-5">
                <div className="flex flex-col gap-1">
                  <span className="text-[16px] font-medium">{s.title}</span>
                  <span className="text-[14px] text-graphite">
                    {s.patient.name} · {s.setting} · {formatDay(s.visitDate)}
                  </span>
                </div>
                <p className="text-[14px]">{s.blurb}</p>
                <div className="mt-auto flex flex-wrap items-center gap-2">
                  <Badge tone="outline">{getEhr(s.ehr).name.split(" (")[0]}</Badge>
                  {s.source === "transcript" ? <Badge tone="outline">Transcript</Badge> : null}
                  <Button size="sm" className="ml-auto" disabled={busy !== null} onClick={() => create({ sample: s.slug }, s.slug)}>
                    {busy === s.slug ? "Loading..." : "Load visit"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {error ? <ErrorNotice error={error} /> : null}

      <form onSubmit={submit} className="flex flex-col gap-6" aria-labelledby="own-heading">
        <h2 id="own-heading" className="text-[24px] font-medium tracking-[-0.02em]">
          Or add your own
        </h2>
        <div className="flex flex-col gap-5 rounded-[16px] bg-paper p-6 md:p-8">
          <div className="grid gap-5 md:grid-cols-[1.5fr_1fr_1fr]">
            <Field label="Patient name" htmlFor="patient-name">
              <Input id="patient-name" value={patientName} onChange={(e) => setPatientName(e.target.value)} maxLength={120} required />
            </Field>
            <Field label="Date of birth (optional)" htmlFor="dob">
              <Input id="dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
            </Field>
            <Field label="Sex (optional)" htmlFor="sex">
              <Select id="sex" value={sex} onChange={(e) => setSex(e.target.value)}>
                <option value="">Not given</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
              </Select>
            </Field>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            <Field label="Visit date" htmlFor="visit-date">
              <Input id="visit-date" type="date" value={visitDate} onChange={(e) => setVisitDate(e.target.value)} required />
            </Field>
            <Field label="Where" htmlFor="setting">
              <Select id="setting" value={setting} onChange={(e) => setSetting(e.target.value)}>
                <option>Clinic visit</option>
                <option>Telehealth visit</option>
                <option>Urgent care visit</option>
                <option>Emergency department</option>
                <option>Hospital discharge</option>
              </Select>
            </Field>
          </div>
          <Field label="EHR" htmlFor="ehr" hint={`${chosen.headline} You can switch it later for free.`}>
            <Select id="ehr" value={ehr} onChange={(e) => setEhr(e.target.value)}>
              {EHRS.map((e) => (
                <option key={e.key} value={e.key}>
                  {e.name} · {WRITE_PATH_LABELS[e.writePath]}
                </option>
              ))}
            </Select>
          </Field>
          <div role="radiogroup" aria-label="Start from" className="flex w-fit gap-1 rounded-full border border-fog p-1">
            {(["note", "transcript"] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={source === s}
                onClick={() => setSource(s)}
                className={`rounded-full px-4 py-1.5 text-[14px] ${source === s ? "bg-ink font-medium text-paper" : "hover:bg-cream"}`}
              >
                {s === "note" ? "A finished note" : "A visit transcript"}
              </button>
            ))}
          </div>
          <Field
            label={source === "note" ? "Visit note" : "Visit transcript"}
            htmlFor="text"
            hint={`Use de-identified or synthetic text until you have a BAA in place. Up to ${MAX[source].toLocaleString()} characters.${source === "transcript" ? " Sully Notes writes the note first (about $0.17)." : ""}`}
          >
            <Textarea
              id="text"
              rows={14}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX[source]}
              placeholder={source === "note" ? "Paste the whole note: HPI, exam, assessment and plan." : "Paste the conversation, e.g. Clinician: ... Patient: ..."}
              required
            />
          </Field>
          <div>
            <input ref={fileRef} type="file" accept=".txt,.md,text/plain,text/markdown" className="hidden" onChange={onFile} />
            <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()}>
              <Upload aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              Load a .txt or .md file
            </Button>
          </div>
        </div>
        <Button type="submit" disabled={busy !== null}>
          {busy === "form" ? "Saving..." : "Save"}
        </Button>
      </form>
    </div>
  );
}
