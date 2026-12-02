# Eval results

Run 2026-12-02 15:19 against the live Sully API. 8 synthetic sample visits.

- **Expected items found:** 65/65
- **Traps handled** (not pulled out, or pulled out and flagged by a check): 16/16
- **FHIR check passed:** 80/80 (every visit shaped for all 10 EHRs)
- **Accepted by the HAPI FHIR R4 test server:** 8/8
- **Cost:** $0.57 in total, $0.071 per visit on average (Note Generation $0.17, Text to JSON $0.05)
- **Time:** 5.7 s per visit on average, from clicking Read to items on screen

| Visit | Expected items | Traps | Quotes in note | FHIR (10 EHRs) | HAPI send | Cost · time |
|---|---|---|---|---|---|---|
| diabetes-dose-increase | 10/10 | 2/2 | 14/14 | 10/10 | 13 created | $0.05 · 6s |
| sulfa-allergy-uti | 6/6 | 3/3 | 9/9 | 10/10 | 10 created | $0.05 · 5s |
| htn-med-switch | 10/10 | 2/2 | 12/12 | 10/10 | 7 created | $0.05 · 5s |
| pediatric-otitis | 7/7 | 1/1 | 13/13 | 10/10 | 14 created | $0.05 · 5s |
| chest-pain-family-history | 9/9 | 2/2 | 16/16 | 10/10 | 18 created | $0.05 · 5s |
| copd-shorthand-vitals | 10/10 | 2/2 | 13/13 | 10/10 | 16 created | $0.05 · 6s |
| psoriasis-partial-codes | 7/7 | 2/2 | 9/9 | 10/10 | 11 created | $0.05 · 6s |
| transcript-sore-throat | 6/6 | 2/2 | 8/8 | 10/10 | 9 created | $0.22 · 9s |

## Details

### diabetes-dose-increase

- P1 Type 2 diabetes mellitus, not at goal
- P2 Essential hypertension
- P3 Hyperlipidemia risk
- M1 metformin 1000 mg by mouth twice daily with meals · Dose increased [6809]
- M2 lisinopril 10 mg by mouth daily · Continued [29046]
- M3 atorvastatin 20 mg daily · Discussed, not started [83367]
- N1 No known allergies
- V1 Blood pressure 138/86 mmHg [85354-9]
- V2 Heart rate 78 [8867-4]
- V3 Temperature 98.2 F [8310-5]
- V4 Weight 212 lb [29463-7]
- V5 Oxygen saturation 98 % [59408-5]
- O1 Lab: fasting lipid panel
- F1 Follow-up in 3 months

### sulfa-allergy-uti

- P1 Acute cystitis without hematuria
- M1 nitrofurantoin 100 mg by mouth twice daily for 5 days · Started [7454]
- A1 Sulfa drugs (hives)
- V1 Temperature 99.1 F [8310-5]
- V2 Blood pressure 118/72 mmHg [85354-9]
- V3 Heart rate 84 bpm [8867-4]
- V4 Respiratory rate 16 [9279-1]
- O1 Lab: urine culture
- F1 Follow-up if symptoms are not better in 3 days

### htn-med-switch

- P1 Essential hypertension
- P2 Hyponatremia
- M1 hydrochlorothiazide daily · Stopped [5487]
- M2 lisinopril 20 mg daily · Continued [29046]
- M3 amlodipine 5 mg by mouth once daily · Started [17767]
- N1 No known allergies
- V1 Blood pressure 152/94 mmHg [85354-9]
- V2 Heart rate 72 [8867-4]
- V3 Temperature 98.4 F [8310-5]
- V4 Weight 88 kg [29463-7]
- O1 Lab: basic metabolic panel
- F1 Follow-up in 4 weeks

### pediatric-otitis

- P1 Acute otitis media, right ear
- P2 fever
- P3 runny nose
- M1 acetaminophen as needed · Started [161] ⚠ A new medicine needs a dose and a frequency. The dose is missing.
- M2 amoxicillin 400 mg/5 mL by mouth twice daily for 10 days · Started [723]
- M3 ibuprofen as needed · Started [5640] ⚠ A new medicine needs a dose and a frequency. The dose is missing.
- N1 No known allergies
- V1 Weight 18.2 kg [29463-7]
- V2 Temperature 38.9 C [8310-5]
- V3 Heart rate 128 [8867-4]
- V4 Respiratory rate 24 [9279-1]
- V5 Oxygen saturation 98 % [59408-5]
- F1 Follow-up if not better in 48 to 72 hours

### chest-pain-family-history

- P1 Exertional chest pain, possible stable angina
- P2 Hyperlipidemia
- P3 Appendectomy
- M1 aspirin 81 mg by mouth daily · Started [1191]
- M2 atorvastatin 40 mg by mouth nightly · Started [83367]
- N1 No known allergies
- V1 Blood pressure 134/84 mmHg [85354-9]
- V2 Heart rate 76 bpm [8867-4]
- V3 Respiratory rate 14 [9279-1]
- V4 Oxygen saturation 99 % [59408-5]
- V5 Weight 196 lb [29463-7]
- V6 Height 70 in [8302-2]
- O1 Procedure: exercise stress test
- O2 Referral: cardiology
- O3 Lab: fasting lipid panel
- F1 Follow-up in 2 weeks after the stress test

### copd-shorthand-vitals

- P1 COPD with acute exacerbation
- M1 prednisone 40 mg PO daily for 5 days · Started [8640]
- M2 doxycycline 100 mg PO BID for 5 days · Started [3640]
- M3 albuterol HFA 2 puffs inhaled q4h PRN · Continued [435]
- M4 tiotropium 18 mcg inhaled daily · Continued [69120]
- V1 Blood pressure 128/76 mmHg [85354-9]
- V2 Heart rate 92 bpm [8867-4]
- V3 Respiratory rate 20 breaths/min [9279-1]
- V4 Oxygen saturation 91 % [59408-5]
- V5 Temperature 98.9 F [8310-5]
- O1 Imaging: CXR
- O2 Referral: pulmonology
- F1 Follow-up 1 week

### psoriasis-partial-codes

- P1 Plaque psoriasis
- P2 Actinic keratosis, left temple
- P3 Seborrheic keratoses
- M1 clobetasol 0.05% ointment 0.05% topical twice daily for 2 weeks, then weekends only · Started [861448]
- M2 methotrexate · Discussed, not started [6851]
- M3 hydrocortisone · Home medication [5492]
- A1 Penicillin (rash)
- O1 Procedure: liquid nitrogen cryotherapy
- F1 Follow-up in 8 weeks

### transcript-sore-throat

- P1 Strep Throat
- M1 azithromycin 500 milligrams on day one for 1 day · Started [18631] ⚠ 1 is not in the quote. Check the number.
- M2 ibuprofen 400 milligrams as needed · Continued [5640]
- A1 Penicillin (Hives)
- V1 Temperature 100.9 [8310-5]
- V2 Heart rate 96 [8867-4]
- V3 Blood pressure 122/78 [85354-9]
- F1 Follow-up in three days

The same team wrote these notes, the expected results and the rules, so this is a smoke test, not clinical validation.
