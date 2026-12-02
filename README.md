# Note to EHR Kit

An open-source app that turns a finished visit note into structured data for the EHR, built on the [Sully API](https://sully.ai/api). [Sully Text to JSON](https://docs.sully.ai/text-to-json.md) pulls out the problems, medicines, allergies, vitals, orders and follow-up, each with the exact words it came from. Free public code lists add RxNorm and LOINC codes. Plain code checks every item against the note, the clinician accepts, edits or drops each one, and the app builds what the chosen EHR accepts: a FHIR R4 bundle, MEDITECH note sections or athenahealth chart requests. You can start from a visit transcript too: [Sully Note Generation](https://docs.sully.ai/note-generation-v3.md) writes the note first.

<p>
  <img src="docs/screenshots/review.png" alt="The review screen: checks passed, each item with its quote and where it goes in Epic, and the visit note with the quote highlighted" width="820">
</p>

## What it does

1. **Load the note.** Paste a finished note, upload a .txt or .md file, paste a visit transcript, or pick one of 8 sample visits. Pick the EHR: Epic, Oracle Health, MEDITECH, TruBridge, eClinicalWorks, athenahealth, NextGen, ModMed, Veradigm or Greenway.
2. **Write the note, if you started from a transcript.** Sully Note Generation writes a SOAP note from the conversation. A finished note skips this step.
3. **Pull out the data.** One Text to JSON request returns problems (with the ICD-10 code only when the note writes it), medicines (with what happened today: started, changed, stopped, continued, declined), allergies or "no known allergies", vitals, orders and follow-up. Each item carries a quote copied from the note.
4. **Code and check it.** RxNorm codes come from the NLM's free RxNav API and vitals get LOINC codes and UCUM units from a fixed table. The model never writes a code. Plain code then checks each item: is the quote really in the note, is every number in the quote, is the vital plausible and from this visit, is the allergy negated, does a new medicine have a dose and frequency, is an "order" really a result, is a "problem" a family member's.
5. **Review and approve.** Each item sits next to the note. Click it to see its quote highlighted. Accept, edit or drop it. Items with no issues can be accepted in one click. Nothing is filed until every item has a decision and the clinician approves.
6. **Build what the EHR takes.** The app shows exactly what goes to the chosen EHR, which items go in as discrete data and which stay in the note text, and how to connect the real EHR. Download the bundle, or send it to the public HAPI FHIR test server to see real resource IDs come back (synthetic samples only).

**Switching the EHR is free.** The data is pulled out once per note and reshaped in code, so you can compare all 10 EHRs on the same visit without another API call.

**Built to be trusted.** Every item must quote the note, and every number must be in its quote. Codes come from the note or from free standard lists, never from the model. Instructions written inside a note are ignored as data. The FHIR bundle is checked for required fields and references before anything goes out, and filing the same approved data twice reuses the first copy instead of making a duplicate.

**Built for developers.** Every request (Sully, RxNav, the FHIR test server) is logged with latency, status, request ID and a copyable curl. Demo mode runs without keys.

<p>
  <img src="docs/screenshots/output.png" alt="What goes to Epic: standard FHIR with the note included, the steps to connect the real Epic, and the bundle" width="820">
</p>

## Two ways to use it

**1. Run this app**

```bash
git clone https://github.com/moataz-eldekin/note-to-ehr-kit
cd note-to-ehr-kit/app
cp .env.example .env.local   # add your Sully keys, or leave empty for demo mode
npm install
npm run dev
```

Open http://localhost:3000, log in as `dr.rivera@example.com` / `change-me`, click **New note** and load a sample. Change the default passwords first.

**2. Build it yourself with one prompt**

[`BUILD_PROMPT.md`](BUILD_PROMPT.md) is a single prompt for an AI coding agent (Claude Code, Cursor, Codex) that rebuilds this app from an empty folder, including the sample visits and the eval it must pass.

## How one visit is filed

| Step | What runs | Where |
|---|---|---|
| Note | **Sully Note Generation** (`POST /v3/notes`), only when you start from a transcript | [`app/lib/sully.ts`](app/lib/sully.ts) |
| Data | **Sully Text to JSON** (`POST /v1/utils/text-to-json`): problems, medicines, allergies, vitals, orders, follow-up, each with a quote. Cached by the note, so a new EHR costs nothing. | [`app/lib/extract.ts`](app/lib/extract.ts) |
| Codes | RxNorm from the free NLM RxNav API; LOINC and UCUM for vitals from a fixed table; ICD-10 only when written in the note | [`app/lib/codes.ts`](app/lib/codes.ts) |
| Check | Plain code: quotes, numbers, vitals, allergies, medicines, orders, family history, the FHIR bundle | [`app/lib/checks.ts`](app/lib/checks.ts) |
| Build | FHIR R4 transaction bundle, MEDITECH section Observations or athenahealth PUT requests, from the items the clinician kept | [`app/lib/fhir.ts`](app/lib/fhir.ts) |
| Send | The approved bundle to the public HAPI FHIR R4 test server, synthetic samples only | [`app/lib/send.ts`](app/lib/send.ts) |

## What each EHR accepts

The EHR rules come from the `ehr-schemas/` folder of Anique Thaplawala's [Clinical Scribe Kit](https://github.com/aniquethaplawala/clinical-scribe-kit), checked against each vendor's public docs on 10 Nov 2026. The FHIR builder is a TypeScript port of that kit's `to_fhir.py`.

| EHR | Can an app write a note? | What this app builds |
|---|---|---|
| Epic, Oracle Health | Yes, with standard FHIR | DocumentReference for the note, plus Condition, AllergyIntolerance and Observation |
| eClinicalWorks | Discrete data yes, a note is not documented | Condition, AllergyIntolerance, Observation, MedicationStatement and ServiceRequest; the note is attached as a PDF |
| ModMed | Yes, with its FHIR-style EMA API | A Composition for the note, plus Condition, AllergyIntolerance and MedicationStatement |
| MEDITECH | Yes, one section at a time | One Observation per note section (HPI, ROS, exam, assessment and plan) |
| athenahealth | Yes, with athena's own chart API | One PUT per encounter section |
| NextGen, Veradigm, Greenway | Vendor APIs that are not public | The standard FHIR bundle to download |
| TruBridge | No public write API | The standard FHIR bundle to download |

An item the EHR does not take from apps stays in the note text, and the app says so next to the item. EHR APIs change often: confirm with the vendor before you build against one.

## Tested on eight synthetic visits

[`app/test-data/visits/`](app/test-data/visits/) has eight visit notes written for this kit, each with what must and must not be pulled out:

| Visit | EHR | The trap |
|---|---|---|
| Diabetes, metformin increased | Epic | The A1c of 8.9 reviewed today is a result: not an order and not a vital |
| UTI with a sulfa allergy | Oracle Health | A denied latex allergy, and a sulfa antibiotic to avoid, not to start |
| Hypertension, HCTZ stopped | MEDITECH | Last week's sodium is a result; home blood pressure readings are not vitals |
| Child with an ear infection | athenahealth | A 39.4 C fever measured at home is not a vital; weight in kg, a liquid antibiotic in mg/mL |
| Chest pain with a family history | eClinicalWorks | The father's heart attack is not the patient's problem; today's EKG is a result |
| COPD flare, shorthand vitals | NextGen | Vitals on one line with pipes; last visit's 162/98 and the "under 88%" warning are not vitals |
| Psoriasis, some codes written | ModMed | ICD-10 codes written for two problems only; hydrocortisone was tried before, not started |
| Start from a transcript | Epic | Note Generation writes the note first; the home temperature and the penicillin allergy must not be filed as a vital or a medicine |

[`app/scripts/eval.py`](app/scripts/eval.py) runs all eight against the live API, shapes each one for all 10 EHRs, approves it and sends it to the HAPI FHIR test server. Latest results (2 Dec 2026, two full runs in a row, both passed):

| | Result |
|---|---|
| Expected items found | 65 / 65 |
| Traps handled (not pulled out, or pulled out and flagged by a check) | 16 / 16 |
| FHIR bundles complete, all 10 EHRs per visit | 80 / 80 |
| Bundles accepted by the HAPI FHIR R4 test server | 8 / 8 |
| Average time per visit, from Read to items on screen | 5.0 s |

Full output: [`app/eval/RESULTS.md`](app/eval/RESULTS.md). The same team wrote the notes and the rules, so this is a smoke test, not clinical validation.

What testing fixed along the way: quotes copied from `**bold**` text did not match the note until the match ignored the bold marks; "COPD" and "COPD with acute exacerbation" came back as two problems (now merged by name); bold labels inside the plan split the note into false sections; resending the same approved visit made duplicate resources on the test server (now each resource carries an identifier made from its content, and the send uses conditional create); a code the note did not write was silently removed instead of shown to the clinician (now it is flagged and never sent). The checks also caught real gaps the model left: two as-needed medicines with no dose, and a "1 day" duration missing from its quote.

## Cost

At list prices ($0.05 per Text to JSON request, $0.17 per Note Generation request) a visit from a finished note costs **$0.05**: one Text to JSON request. A visit from a transcript costs **$0.22**. RxNav and the HAPI test server are free. Switching the EHR, editing items and approving cost nothing. That is about **$50 per 1,000 notes**. See [Sully pricing](https://docs.sully.ai/pricing).

## Repo layout

| Path | What it is |
|---|---|
| [`app/`](app/) | The Next.js app (visit list, review screen, output, API routes) |
| [`app/config/ehrs/`](app/config/ehrs/) | One settings file per EHR: write path, accepted resources, note type, sources |
| [`app/config/outpatient-soap.json`](app/config/outpatient-soap.json) | The Note Generation template for transcript starts |
| [`app/lib/`](app/lib/) | The Sully client, the extraction schema, codes, checks, the FHIR builder and the store |
| [`app/test-data/visits/`](app/test-data/visits/) | Eight synthetic visits with expected results and recorded demo runs |
| [`app/scripts/eval.py`](app/scripts/eval.py) | The live eval |
| [`BUILD_PROMPT.md`](BUILD_PROMPT.md) | One prompt to rebuild it, plus the checklist before real patient data |

## Before real patient data

This is a working starting point, not a finished medical product. Sign a BAA with Sully (self-serve in the [dashboard](https://dashboard.api.sully.ai)) and with every other vendor that touches patient data, register your app with each EHR vendor and launch it from the chart with SMART on FHIR, replace the test Patient, Encounter and Practitioner with the IDs from the launch, have your clinicians review the extraction rules and the checks, and use a real database. Never send real patient data to the public test server. The full checklist is in [Part 2 of BUILD_PROMPT.md](BUILD_PROMPT.md#before-real-patients-use-it).

Every item is a draft pulled from the note. A clinician reviews and approves it before anything is filed.

## Related

- [Clinical Scribe Kit](https://github.com/aniquethaplawala/clinical-scribe-kit): the ambient scribe whose EHR schemas this kit builds on
- [Clinical Summary Kit](https://github.com/moataz-eldekin/clinical-summary-kit): after-visit summaries the patient can read, on Sully Text to JSON and M1
- [Referral and Fax Intake Kit](https://github.com/moataz-eldekin/referral-fax-intake-kit): faxed referrals read, checked and booked
- More kits: [sully.ai/build](https://www.sully.ai/build)

## License

MIT. See [LICENSE](LICENSE). The sample visits are synthetic and written for this kit.
