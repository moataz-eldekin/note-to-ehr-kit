"""Live eval: runs every sample visit through the running app and checks the result
against test-data/visits/<slug>/expected.json.

Start the app first (npm run dev) with your Sully keys in .env.local, then:
    python3 scripts/eval.py                   # all 8 visits
    python3 scripts/eval.py --only diabetes   # some of them (slug prefixes, comma separated)
    python3 scripts/eval.py --record-demo     # also save demo-results.json for demo mode
    python3 scripts/eval.py --no-send         # skip the public FHIR test server

Per visit it checks:
  - every "must_find" item was pulled out, with the expected fields (numbers exact,
    text by substring);
  - every "must_not_find" trap is either absent, or present but flagged by a check
    (a flagged item never reaches the EHR without the clinician deciding);
  - every quote was found in the note;
  - for the note's own EHR and the other nine, the bundle passes the app's FHIR check;
  - after "accept all clean items" and approval, the bundle is accepted by the public
    HAPI FHIR R4 test server as one transaction.
It reports cost (Note Generation $0.17 per note, Text to JSON $0.05 per request) and
time per visit, and writes eval/RESULTS.md.

The same team wrote these notes and the rules, so this is a smoke test, not clinical
validation. Sample visits already in the app are deleted first.
"""
import argparse
import datetime as dt
import http.cookiejar
import json
import os
import sys
import time
import urllib.request

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
VISITS = os.path.join(APP, "test-data", "visits")
DATA = os.path.join(APP, "data", "visits")
EHRS = ["epic", "oracle-health", "meditech", "trubridge", "eclinicalworks", "athenahealth", "nextgen", "modmed", "veradigm", "greenway"]
PRICE = {"notes": 0.17, "ttj": 0.05}

ap = argparse.ArgumentParser()
ap.add_argument("--base", default="http://localhost:3000")
ap.add_argument("--email", default="dr.rivera@example.com")
ap.add_argument("--password", default="change-me")
ap.add_argument("--only", default="")
ap.add_argument("--record-demo", action="store_true")
ap.add_argument("--no-send", action="store_true")
ap.add_argument("--keep", action="store_true", help="keep the visits this run creates")
ap.add_argument("--out", default=os.path.join(APP, "eval", "RESULTS.md"))
args = ap.parse_args()

jar = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(args.base + path, data=data, method=method, headers={"Content-Type": "application/json"})
    try:
        with opener.open(req, timeout=300) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def text_of(item):
    f = item["fields"]
    return " ".join(str(v) for v in [item["label"], f.get("name"), f.get("substance"), f.get("type"), f.get("when")] if v).lower()


def fields_match(item, want):
    for k, v in (want or {}).items():
        got = item["fields"].get(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            if not isinstance(got, (int, float)) or abs(got - v) > 1e-9:
                return False
        elif str(v).lower() not in str(got or "").lower():
            return False
    return True


def matches(item, rule):
    kind = "problem" if rule["kind"] == "problem_code" else rule["kind"]
    if item["kind"] != kind:
        return False
    if rule.get("match") and rule["match"].lower() not in text_of(item):
        return False
    return True


def grade(visit, expected):
    items = visit["items"]
    found, missed, wrong = [], [], []
    for rule in expected.get("must_find", []):
        hits = [i for i in items if matches(i, rule)]
        if not hits:
            missed.append(rule)
        elif not any(fields_match(i, rule.get("fields")) for i in hits):
            wrong.append((rule, [i["label"] for i in hits]))
        else:
            found.append(rule)
    caught, absent, leaked = [], [], []
    for rule in expected.get("must_not_find", []):
        if rule["kind"] == "problem_code":
            hits = [i for i in items if matches(i, rule) and i["fields"].get("icd10Code")]
        else:
            hits = [i for i in items if matches(i, rule) and fields_match(i, rule.get("fields"))]
        if not hits:
            absent.append(rule)
        elif all(i["issues"] for i in hits):
            caught.append((rule, [i["id"] for i in hits]))
        else:
            leaked.append((rule, [f'{i["id"]} {i["label"]}' for i in hits if not i["issues"]]))
    not_found = [i["id"] for i in items if not i["found"]]
    return {"found": found, "missed": missed, "wrong": wrong, "caught": caught, "absent": absent, "leaked": leaked, "not_found": not_found}


def main():
    status, _ = call("POST", "/api/auth/login", {"email": args.email, "password": args.password})
    if status != 200:
        sys.exit(f"Login failed ({status}). Is the app running at {args.base}?")
    slugs = sorted(s for s in os.listdir(VISITS) if os.path.isdir(os.path.join(VISITS, s)))
    if args.only:
        prefixes = args.only.split(",")
        slugs = [s for s in slugs if any(s.startswith(p) for p in prefixes)]
    order = {s: json.load(open(os.path.join(VISITS, s, "visit.json"))).get("order", 99) for s in slugs}
    slugs.sort(key=lambda s: order[s])

    # Delete sample visits from earlier runs.
    if os.path.isdir(DATA):
        for f in os.listdir(DATA):
            try:
                v = json.load(open(os.path.join(DATA, f)))
            except Exception:
                continue
            if v.get("sample") in slugs:
                call("DELETE", f"/api/visits/{v['id']}")

    rows, details = [], []
    totals = {"must": 0, "found": 0, "traps": 0, "traps_ok": 0, "cost": 0.0, "secs": 0.0, "fhir_ok": 0, "fhir_total": 0, "sent_ok": 0, "sent": 0}
    for slug in slugs:
        expected = json.load(open(os.path.join(VISITS, slug, "expected.json")))
        st, created = call("POST", "/api/visits", {"sample": slug})
        if st != 201:
            print(f"{slug}: could not create ({st})")
            continue
        vid = created["id"]
        t0 = time.time()
        call("POST", f"/api/visits/{vid}/run", {})
        while True:
            time.sleep(1.5)
            _, got = call("GET", f"/api/visits/{vid}")
            visit = got["visit"]
            if visit["run"]["status"] != "running":
                break
        secs = time.time() - t0
        if visit["run"]["status"] != "done":
            print(f"{slug}: run failed: {visit['run'].get('error')}")
            rows.append((slug, "failed", "", "", "", "", ""))
            continue
        calls = [c for c in visit["calls"] if c.get("ok") and not c.get("demo")]
        cost = sum(PRICE["notes"] for c in calls if "/v3/notes" in c["path"]) + sum(PRICE["ttj"] for c in calls if "text-to-json" in c["path"])
        g = grade(visit, expected)

        # FHIR check for all 10 EHRs (free: the same items are reshaped in code)
        fhir_bad = []
        home = visit["ehr"]
        for key in EHRS:
            _, r = call("PATCH", f"/api/visits/{vid}", {"ehr": key})
            if r.get("payload", {}).get("problems"):
                fhir_bad.append(f'{key}: {"; ".join(r["payload"]["problems"])}')
        _, r = call("PATCH", f"/api/visits/{vid}", {"ehr": home})
        payload = r["payload"]
        missing_sections = [n for n in payload.get("notes", []) if n.startswith("No ")]

        sent = None
        if not args.no_send:
            call("POST", f"/api/visits/{vid}/items", {"acceptClean": True})
            _, cur = call("GET", f"/api/visits/{vid}")
            for item in cur["visit"]["items"]:
                if item["decision"] == "pending":  # flagged items: the eval drops them, as a careful clinician would until checked
                    call("POST", f"/api/visits/{vid}/items", {"id": item["id"], "decision": "dropped"})
            st, ap_ = call("POST", f"/api/visits/{vid}/approve", {})
            if st == 200:
                _, s = call("POST", f"/api/visits/{vid}/send", {})
                sent = s.get("visit", {}).get("sent") or {"ok": False, "error": s.get("error", {}).get("message")}
            else:
                sent = {"ok": False, "error": ap_.get("error", {}).get("message")}

        if args.record_demo:
            _, cur = call("GET", f"/api/visits/{vid}")
            v = cur["visit"]
            rec = {"extraction": v.get("extraction")}
            if v.get("source") == "transcript":
                rec["note"] = v["note"]
            json.dump(rec, open(os.path.join(VISITS, slug, "demo-results.json"), "w"), indent=2)

        must = len(expected.get("must_find", []))
        traps = len(expected.get("must_not_find", []))
        totals["must"] += must
        totals["found"] += len(g["found"])
        totals["traps"] += traps
        totals["traps_ok"] += len(g["caught"]) + len(g["absent"])
        totals["cost"] += cost
        totals["secs"] += secs
        totals["fhir_total"] += len(EHRS)
        totals["fhir_ok"] += len(EHRS) - len(fhir_bad)
        if sent is not None:
            totals["sent"] += 1
            totals["sent_ok"] += 1 if sent.get("ok") else 0
        rows.append(
            (
                slug,
                f'{len(g["found"])}/{must}',
                f'{len(g["caught"]) + len(g["absent"])}/{traps}',
                f'{len(visit["items"]) - len(g["not_found"])}/{len(visit["items"])}',
                f'{len(EHRS) - len(fhir_bad)}/{len(EHRS)}',
                "skipped" if sent is None else (f'{len(sent.get("created", []))} created' if sent.get("ok") else "failed"),
                f"${cost:.2f} · {secs:.0f}s",
            )
        )
        details.append((slug, visit, g, fhir_bad, missing_sections, sent))
        print(f"{slug}: must {len(g['found'])}/{must}, traps {len(g['caught']) + len(g['absent'])}/{traps}, fhir {len(EHRS) - len(fhir_bad)}/10, send {rows[-1][5]}, {rows[-1][6]}")
        if not args.keep:
            call("DELETE", f"/api/visits/{vid}")

    write_report(rows, details, totals)


def write_report(rows, details, totals):
    n = len(rows)
    lines = [
        "# Eval results",
        "",
        f"Run {dt.datetime.now().strftime('%Y-%m-%d %H:%M')} against the live Sully API. {n} synthetic sample visits.",
        "",
        f"- **Expected items found:** {totals['found']}/{totals['must']}",
        f"- **Traps handled** (not pulled out, or pulled out and flagged by a check): {totals['traps_ok']}/{totals['traps']}",
        f"- **FHIR check passed:** {totals['fhir_ok']}/{totals['fhir_total']} (every visit shaped for all 10 EHRs)",
        f"- **Accepted by the HAPI FHIR R4 test server:** {totals['sent_ok']}/{totals['sent']}" if totals["sent"] else "- **HAPI FHIR test server:** skipped",
        f"- **Cost:** ${totals['cost']:.2f} in total, ${totals['cost'] / max(n, 1):.3f} per visit on average (Note Generation $0.17, Text to JSON $0.05)",
        f"- **Time:** {totals['secs'] / max(n, 1):.1f} s per visit on average, from clicking Read to items on screen",
        "",
        "| Visit | Expected items | Traps | Quotes in note | FHIR (10 EHRs) | HAPI send | Cost · time |",
        "|---|---|---|---|---|---|---|",
    ]
    lines += [f"| {' | '.join(r)} |" for r in rows]
    lines += ["", "## Details", ""]
    for slug, visit, g, fhir_bad, missing_sections, sent in details:
        lines.append(f"### {slug}")
        lines.append("")
        for i in visit["items"]:
            flag = f" ⚠ {'; '.join(i['issues'])}" if i["issues"] else ""
            code = f" [{i['coding']['code']}]" if i.get("coding") else ""
            lines.append(f"- {i['id']} {i['label']}{code}{flag}")
        if g["missed"]:
            lines.append(f"- **Missed:** {', '.join(r.get('match') or r['kind'] for r in g['missed'])}")
        if g["wrong"]:
            wrong = "; ".join("{} expected {}, got {}".format(r.get("match"), r.get("fields"), labels) for r, labels in g["wrong"])
            lines.append(f"- **Wrong fields:** {wrong}")
        for r, ids in g["caught"]:
            lines.append(f"- Trap caught by a check: {r.get('why', r.get('match'))} ({', '.join(ids)})")
        for r, labels in g["leaked"]:
            lines.append(f"- **Trap NOT caught:** {r.get('why', r.get('match'))} ({', '.join(labels)})")
        if fhir_bad:
            lines.append(f"- **FHIR problems:** {' | '.join(fhir_bad)}")
        if missing_sections:
            lines.append(f"- Sections not found: {' '.join(missing_sections)}")
        if sent and not sent.get("ok"):
            lines.append(f"- **HAPI send failed:** {sent.get('error')}")
        lines.append("")
    lines += [
        "The same team wrote these notes, the expected results and the rules, so this is a smoke test, not clinical validation.",
        "",
    ]
    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    open(args.out, "w").write("\n".join(lines))
    print(f"Wrote {args.out}")


if __name__ == "__main__":
    main()
