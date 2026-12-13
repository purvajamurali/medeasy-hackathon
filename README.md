# medeasy
hackathon

## Voice flow and safety guardrails

- **Front desk:** "Register by voice" asks each question aloud in Tamil, Hindi or English, listens, and fills the form (name, age, gender, mobile with read-back, address, reason for visit, consent). Staff check the fields and press Register. Patient search also takes voice.
- **Reason for visit:** recorded by voice (in the patient's language) or typed, at the desk or by the doctor.
- **Doctor:** a patient summary (why they came today, past visits and diagnoses, current medicines, allergies, adherence) that can be read aloud. Prescriptions are checked live by rule-based guardrails:
  - **Overdose:** single and daily dose above the maximum is a hard stop that cannot be confirmed away.
  - **Allergy:** matched by name, brand and drug class, including cross-reactivity (e.g. penicillin → cephalosporins). Needs an explicit "reviewed" tick.
  - **Interactions and duplicate therapy:** checked against the patient's other active medicines too.
  - **Age cautions:** children and adults over 65.
  New allergy or overdose alerts are also spoken aloud.
- **Pharmacist:** read the prescription aloud, counsel the patient in their language, and hands-free voice commands ("item one verified", "item two unavailable out of stock", "verify all", "send to doctor", "dispense").
- **LLM (optional):** set `ANTHROPIC_API_KEY` to add an AI safety second opinion before approval and an AI history summary. The model gets de-identified facts only, its output is schema-checked, it can only *add* warnings (never change a dose or clear a rule), and summary points that name medicines not in the record or give treatment advice are dropped. Without a key everything above still works on the rules.

Voice needs Chrome or Edge with microphone access.
