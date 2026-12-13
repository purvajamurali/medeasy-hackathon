# medeasy
hackathon

## Voice flow and safety guardrails

- **Front desk:** "Register by voice" asks each question aloud in Tamil, Hindi or English, listens, and fills the form (name, age, gender, mobile with read-back, address, preferred language, reason for visit). Answers are read with built-in rules first (every guess the recogniser made, including English words it writes in Tamil/Hindi script); if they fail and AI is on, Claude interprets that one answer and must quote the exact words behind every digit, or the answer is rejected. **Consent is never taken by voice:** staff read it aloud and tick it by hand. Staff check the fields and press Register. Patient search also takes voice.
- **Reason for visit:** recorded by voice (in the patient's language) or typed, at the desk or by the doctor.
- **Doctor:** a patient summary (why they came today, past visits and diagnoses, current medicines, allergies, adherence) that can be read aloud. Prescriptions are checked live by rule-based guardrails:
  - **Overdose:** single and daily dose above the maximum is a hard stop that cannot be confirmed away.
  - **Allergy:** matched by name, brand and drug class, including cross-reactivity (e.g. penicillin → cephalosporins). Needs an explicit "reviewed" tick.
  - **Interactions and duplicate therapy:** checked against the patient's other active medicines too.
  - **Age cautions:** children and adults over 65.
  New allergy or overdose alerts are also spoken aloud.
- **Pharmacist:** read the prescription aloud, and counsel the patient by reading each medicine in their language. (No voice commands: the pharmacist verifies and dispenses by tapping.)
- **AI (on by default once a key is set):** put your Anthropic key in `.env` as `ANTHROPIC_API_KEY=sk-...` and restart the server. Claude then reads the dictation (`EXTRACTION_ENGINE=auto`), gives a safety second opinion automatically on every draft, and writes the doctor's history summary. The model gets de-identified facts only, its output is schema-checked, it can only *add* warnings (never change a dose or clear a rule), and summary points that name medicines not in the record or give treatment advice are dropped. Without a key everything still works on the rules, and the screen says how to turn AI on. `AI_ASSIST=false` turns it off.
- **Strength vs dose:** "50 mg atenolol", "atenolol 50 milli gram" and "Paracetamol 1000 mg" (read as 2 × 500 mg, flagged to confirm) all land in the right fields. Typing "50 mg" or "50" in *Dose per time* for a tablet moves it to *Strength*. A dose that was not said is never guessed; a one-tap "1 tablet" button fills it.
- **Patient history for the doctor:** the patient summary and a "Previous consultations" timeline (date, doctor, reason, diagnosis, medicines) appear on the patient page **and on the prescribing screen**. Demo patients have ~1.5 years of history from three doctors (extra demo logins `dr.kavitha` / `dr.anil`, password `Doctor@123`); existing demo databases get it on the next server start.

Voice needs Chrome or Edge with microphone access.
