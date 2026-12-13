# MedEasy design kit

The product's design document. `tokens.css` holds every raw value, `kit.css` builds the primitives from tokens only, and screens compose the kit's classes — a screen never invents a style. `client/test/kit.test.mjs` holds the rules below that a test can hold (`npm --prefix client test`).

## Who it is for, and the direction

MedEasy runs in government primary health centres. Its people: a front-desk clerk registering a queue of patients, a doctor dictating between consultations, a pharmacist checking stock, and patients — often older, often reading Tamil or Hindi before English, sometimes not reading at all, usually on an inexpensive Android phone.

**Direction: calm clinic paper.** Plain, legible and quiet, so the few things that matter — a missing dose field, an allergy, a patient asking for help — are the only loud things on a screen. This follows the reference's recommendation for healthcare and government products ("Accessible & Ethical" + minimalism: high contrast, large text, keyboard navigation, clear focus rings, skip links, 44px targets, no motion-heavy effects, no neon or purple gradients).

**The product's face** is the dose chart: four time-of-day cells (morning, afternoon, evening, night) showing how many to take, with the pharmacy's colour label beside each medicine. It appears on the doctor's review, the pharmacy check, the printed sheet and the patient's phone, so a patient who cannot read still recognises "the blue one, one at night".

## Jobs map

| Person | Job, in their words | Screen | The screen's one question | Primary action |
|---|---|---|---|---|
| Front desk | "Find this patient or register them" | Front desk | Is this person already registered? | New patient |
| Front desk | "Who do I need to call back?" | Follow-up | Who needs a call from us today? | Start follow-up |
| Doctor | "Start a prescription for this patient" | Doctor home | Which patient am I seeing? | Say / type the name |
| Doctor | "Dictate, check, send" | Prescribe | Is every field right and confirmed? | Approve & send to pharmacy |
| Pharmacist | "What's waiting to be dispensed?" | Prescriptions | What do I check next? | Open the oldest |
| Pharmacist | "Check and hand over" | Prescription check | Is every medicine verified and in stock? | Confirm dispensing |
| Patient | "What do I take, and when?" | Home | What is my next dose? | I've taken it |
| Patient | "I need help" | Get help | What's wrong? | Send request |

## Palette (measured with `scripts/color.py` of the ui-design skill; floors pinned in the test)

| Role | Token | Why |
|---|---|---|
| Page / surface / sunken | `--color-page` `--color-surface` `--color-sunken` | A page a step off white so white panels read as solid without heavy borders. |
| Text | `--color-ink` 16.6:1, `--color-ink-2` 8.1:1, `--color-ink-3` ≥ 4.5:1 | Body and secondary text reach WCAG AAA (7:1); the faintest text still passes AA. |
| Accent (press) | `--color-accent` #0B5F86, hue 236° | The one colour that means "press". Picked from a hue no state uses: green means *taken / verified*, so a green button would say "fine" where it means "press". White on it is 7.0:1. |
| Success | `--color-success` | Taken, verified, dispensed. |
| Warning | `--color-warning` | Needs a look: a pharmacy query, a dose not yet recorded, a field to confirm. |
| Danger | `--color-danger` | Allergy, a help request, an error, a destructive action. Medication safety uses red, per the reference's healthcare rule. |
| Information | neutral grey wash | A callout that only informs is never tinted like an action or a state. |
| Time of day | `--color-morning` … `--color-night` | Data colours for the dose chart; white text ≥ 4.7:1 on each. Each cell also carries an icon and a word, so colour is never the only signal. |

Where you are in the navigation is drawn neutral (a grey pill), never in the accent. A count wears a state colour only when it is above zero.

**All four roles share one accent.** Before this kit each role had its own colour (indigo, green, purple, orange). One accent keeps "press" meaning one thing everywhere; the role is named in the header instead.

## Type

- **Lexend** (headings) was designed to improve reading proficiency; **Source Sans 3** (body) is open and legible at small sizes. Both are self-hosted through `@fontsource-variable` — no CDN, so the app works offline in a clinic and stays inside its Content Security Policy.
- **Noto Sans Devanagari** and **Noto Sans Tamil** render Hindi and Tamil (Lexend has no Indic glyphs). They load only when Indic text is on screen (`unicode-range`).
- Fixed rem scale, 13px minimum, 16px body; the patient app uses 18px body and 30px headings.
- Numbers (IDs, mobiles, counts, times) use tabular figures, not monospace — monospace is for code, and MedEasy shows none.

## Layout

- Supported floor **320px** (WCAG 1.4.10 Reflow); checked at 320, 360, 390, 768 and 1440.
- Page width capped at 1180px (760px for forms, 680px for the patient app).
- One strip of counts split by dividers, never a row of tiles.
- The patient app's navigation becomes a bottom bar under 640px, with labels always visible.

## Controls

| Variant | Class | Means |
|---|---|---|
| Primary | `.primary` | The action a group exists for — at most one per group. |
| Secondary | (default) | Any other action. **Cancel is always secondary.** |
| Danger | `.danger` | The secondary's twin in the danger colour. |
| Destructive confirm | `.danger.solid` | Confirming something that can't be undone. Never the primary. |
| Quiet | `.ghost` | **Icon-only controls with an `aria-label` only** (sign out, close, play prompt). |
| Toggle | `.toggle.on` / `aria-pressed` | A pressed option. |

`.success` is kept as an alias of primary for old call sites; don't use it in new code.
A disabled button keeps its variant — only opacity and cursor change (pinned).
Every target is **44px** tall. On a mouse-driven desktop (`pointer: fine`) a `.small` button may be 36px; on touch it stays 44px.
The focus ring is set once (3px, accent, 2px offset) and never removed. Dialogs are native `<dialog>` with a close button in the head.

## Motion

150–240ms colour and opacity transitions; no page-load choreography; the ring-tone wiggle and recording dot are the only loops. Everything honours `prefers-reduced-motion` (pinned).

## Tone of the words

Plain, respectful, and never blaming the patient:

- A slot with no confirmation is **"Not recorded"**, not "Missed" — we only know the call wasn't answered, not that the dose was skipped. Staff screens say **"Not answered"** for calls.
- Confirmations thank people ("Recorded. Thank you.") rather than praise them like children ("Well done!").
- Errors say what happened and what to do next; access refusals explain why ("Pages are role-based to protect patient privacy").
- The patient app is written in the patient's own language (Tamil, Hindi or English) and sets the page `lang`, so screen readers pronounce it correctly.
- Gender is asked as Female / Male / Other.

## What we took from the reference, and what we left out

The attached reference (*GENESIS UI/UX Gold Standard*) was used as its own workflow asks: its design-system generator was run for this product (`"healthcare clinic hospital prescription accessible multilingual government"`), and its UX, accessibility and web-interface rules were applied.

**Taken:** the "Accessible & Ethical" style; Lexend + Source Sans 3; the calm blue + health green direction (with the accent moved off green — see Palette); 4.5:1+ contrast (7:1 for body text); visible 3px focus rings; skip links; 44px targets with 8px gaps; labelled form fields; errors announced with `role="alert"`; toasts that auto-dismiss and are announced politely; loading states; `prefers-reduced-motion`; SVG icons only (no emoji as icons); one z-index scale; no horizontal scroll at 375px.

**Left out on purpose:** the reference's award-site techniques — Spline 3D, GSAP scroll choreography, custom cursors, grain and gradient-mesh backgrounds, page-load staggers, gradient text. Its own healthcare and government rules list "motion-heavy animations" and "ornate design" as anti-patterns, and a clinic tool on a low-cost phone needs speed and calm more than spectacle. Its `--persist` design-system files were not written: this kit is the only design system.

## Exceptions: literal colours outside the kit

- `components/Layout.jsx` — the logo SVG (fixed brand artwork; the logo is never tinted or greyed).
- `colors.jsx` and `server/src/services/colors.js` — the medicine label colours. They are the physical sticker colours, mirrored between pharmacy and patient; passed to the kit as the `--c` data variable.
- `components/DoseClock.jsx` — `medColor()`'s fallback palette and the pill glyph's highlights (illustration).
- The printed QR code (`Printables.jsx`), which a camera must read: black on white in every case.
