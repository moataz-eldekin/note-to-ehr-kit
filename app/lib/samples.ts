/**
 * Sample visits in test-data/visits/<slug>/:
 *   visit.json         patient, visit date, setting, EHR, source (note or transcript)
 *   note.md            the synthetic visit note (or transcript.md for a transcript sample)
 *   expected.json      what the eval checks (items that must be found, traps that must be flagged)
 *   demo-results.json  a recorded live run, replayed in demo mode and when the live cap is used up
 *
 * Every sample is synthetic. No real patient data.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { TEST_DATA_DIR } from "./config";
import type { EhrKey } from "./types";

export type SampleVisit = {
  slug: string;
  title: string;
  blurb: string;
  order: number;
  patient: { name: string; dob?: string; sex?: string };
  visitDate: string;
  setting: string;
  ehr: EhrKey;
  source: "note" | "transcript";
};

export type DemoResults = {
  /** For a transcript sample: the note a live Note Generation run wrote. */
  note?: string;
  /** The raw `data` a live Text to JSON run returned for the note. */
  extraction: unknown;
};

const DIR = path.join(TEST_DATA_DIR, "visits");
const SAFE = /^[a-z0-9-]+$/;

export async function listSamples(): Promise<SampleVisit[]> {
  let slugs: string[] = [];
  try {
    slugs = await fs.readdir(DIR);
  } catch {
    return [];
  }
  const out: SampleVisit[] = [];
  for (const slug of slugs.filter((s) => SAFE.test(s))) {
    try {
      const v = JSON.parse(await fs.readFile(path.join(DIR, slug, "visit.json"), "utf8"));
      out.push({ ...v, slug });
    } catch {
      // not a sample folder
    }
  }
  return out.sort((a, b) => a.order - b.order);
}

/** The sample's settings and its text: the note, or the transcript for a transcript sample. */
export async function loadSample(slug: string): Promise<{ visit: SampleVisit; text: string } | undefined> {
  if (!SAFE.test(slug)) return undefined;
  try {
    const visit = { ...JSON.parse(await fs.readFile(path.join(DIR, slug, "visit.json"), "utf8")), slug } as SampleVisit;
    const file = visit.source === "transcript" ? "transcript.md" : "note.md";
    const text = await fs.readFile(path.join(DIR, slug, file), "utf8");
    return { visit, text: text.trim() };
  } catch {
    return undefined;
  }
}

export async function demoResults(slug: string | undefined): Promise<DemoResults | undefined> {
  if (!slug || !SAFE.test(slug)) return undefined;
  try {
    return JSON.parse(await fs.readFile(path.join(DIR, slug, "demo-results.json"), "utf8")) as DemoResults;
  } catch {
    return undefined;
  }
}
