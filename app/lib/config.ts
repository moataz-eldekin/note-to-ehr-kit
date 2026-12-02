import path from "node:path";

/** Local JSON store for accounts, visits and API call logs (gitignored). */
export const DATA_DIR = path.join(process.cwd(), "data");

/** Sample visit notes shipped with the kit. */
export const TEST_DATA_DIR = path.join(process.cwd(), "test-data");

/** Text to JSON accepts up to 50,000 characters per request. Notes stay well under that. */
export const MAX_NOTE_CHARS = 30_000;

/** Note Generation accepts transcripts up to 100,000 characters. */
export const MAX_TRANSCRIPT_CHARS = 60_000;

/**
 * The public FHIR test server the approved bundle can be sent to. Only synthetic
 * sample visits are sent: never send real patient data to a public server.
 */
export function getFhirTestServer(): string {
  return ((process.env.FHIR_TEST_SERVER ?? "").trim() || "https://hapi.fhir.org/baseR4").replace(/\/+$/, "");
}

export type SullyConfig = {
  accountId: string;
  apiKey: string;
  baseUrl: string;
  demo: boolean;
};

/** Reads Sully settings from .env.local. Without an API key the app runs in demo mode. */
export function getSullyConfig(): SullyConfig {
  const apiKey = (process.env.SULLY_API_KEY ?? "").trim();
  const accountId = (process.env.SULLY_ACCOUNT_ID ?? "").trim();
  const baseUrl = ((process.env.SULLY_API_BASE_URL ?? "").trim() || "https://api.sully.ai").replace(/\/+$/, "");
  return { accountId, apiKey, baseUrl, demo: apiKey === "" };
}

export function isDemoMode(): boolean {
  return getSullyConfig().demo;
}
