# Note to EHR app

The Next.js app for the [Note to EHR Kit](../README.md).

## Setup

```bash
cp .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000. Without a Sully key the app runs in **demo mode**: the 8 sample visits replay a recorded live run, and no Sully request is sent.

| Variable | What it does |
|---|---|
| `SULLY_ACCOUNT_ID`, `SULLY_API_KEY` | Your Sully API credentials from [dashboard.api.sully.ai](https://dashboard.api.sully.ai). Leave the key empty for demo mode. |
| `SULLY_API_BASE_URL` | `https://api.sully.ai` |
| `SESSION_SECRET` | Signs the staff session cookie. Use `openssl rand -hex 32`. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | The admin account created on first run. |
| `FHIR_TEST_SERVER` | Optional. The public FHIR R4 server the approved sample bundles are sent to. Default `https://hapi.fhir.org/baseR4`. |

## Logins

| Role | Default login | Can do |
|---|---|---|
| Admin | `admin@example.com` / `change-me` | Manage provider accounts, view every visit (read only) |
| Provider | `dr.rivera@example.com` / `change-me` | Add notes, review and approve items, download bundles, send samples to the test server |

Change both passwords before anyone else can reach the app.

## Where things are

| Path | What it is |
|---|---|
| `lib/sully.ts` | The Sully client: Note Generation and Text to JSON, with the request log |
| `lib/extract.ts` | Step 3: the Text to JSON schema, numbering and de-duplicating the items |
| `lib/codes.ts` | RxNorm lookups (free NLM RxNav), the LOINC vitals table and UCUM units |
| `lib/checks.ts` | Step 4: the plain-code checks and the summary shown in the Checks card |
| `lib/ehrs.ts`, `config/ehrs/` | The 10 EHRs: what each accepts and how to connect it |
| `lib/fhir.ts` | Step 6: the FHIR bundle, MEDITECH sections and athena requests, plus bundle validation |
| `lib/sections.ts` | Splits a note into HPI, ROS, exam and assessment and plan |
| `lib/send.ts` | Sends an approved sample bundle to the FHIR test server |
| `lib/pipeline.ts` | The run: note (transcripts only), data, codes, checks, save |
| `lib/samples.ts` | The sample visits and demo mode |
| `app/(staff)/visits/[id]` | The review screen |
| `test-data/visits/` | 8 synthetic visits with what must and must not be pulled out |
| `scripts/eval.py` | The live eval (needs keys and a running app) |
| `docs-sully/` | The Sully docs pages this app was built from |

## Eval

```bash
npm run dev                      # in one terminal, with your keys in .env.local
python3 scripts/eval.py          # all 8 visits; --only <slug> for one; --no-send to skip the test server; --record-demo to save demo runs
```

It needs Python 3 with `certifi` (`pip install certifi`). Results go to `eval/RESULTS.md`.
