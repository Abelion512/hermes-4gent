# Testing: Intelligent UI

Status: incomplete (the prompt corpus is partial, see §3). Written 2026-12-28.

## 1. What this file is for

A fixed way to prove a change to the transcript surface, and a fixed set of prompts to run it against. The point is comparison: same prompts, same model, two lanes, so a regression shows up as a difference in the answer rather than an opinion about it.

## 2. How to prove a change

- **A real build.** Not a component page, not a storybook. "bukan hermes", "butuh e2e ke hermes" (2026-11-18 09:08). Use the 9160 machine (`docs/runbook/9160.md`) or the desktop app itself.
- **A plain prompt.** A prompt that names the card, the directive or the format proves nothing: a model echoing a supplied format is not a test ("prompt biasalah", 2026-11-19 20:54).
- **Both lanes.** Every case runs in `default` and in `visual`. The most common defect is one lane losing the answer.
- **A screenshot of the answer area**, with the mode visible, plus the session id or the commit it was taken on.
- **CI counted by hand from the API.** Never report green on a bot's word. A red that already existed on the base branch is named as inherited, with the run that shows it.
- **A named model.** Results without a model are not comparable; record it.

## 3. The prompt corpus

Rules taken from how Abelion tests:

- Ordered by how often he actually asks them, most frequent first ("di urut dari frequently ke yang cuma sekali", 2026-11-19 22:36).
- Varied material, not one example: "siapa tau di materi a oke tapi di materi b gabisa" (2026-11-18).
- Each entry says what it exercises, so a pass or a fail means something.

### Entry format

```
### <n>. <short label>
Prompt: <verbatim text, exactly as typed>
Exercises: <the surface or failure this catches>
Model: <model used, or any>
Lanes: <default | visual | both>
Last run: <date, build or commit, result>
```

### Prompts on record

Only prompts that appear verbatim in a session record are listed as verbatim. Topic labels without the full text are marked, so nobody types a reconstruction and calls it the original.

#### 1. Recommendation with a named service
Prompt: `recommend dracin modern romance dong, yang ada di iqiyi`
Exercises: a catalogue answer with real links; the case where a badge looked clickable and was not.
Model: `deepseek-v4.1-flash:free`
Lanes: both
Last run: 2026-12-27, reported 22:10. Both lanes answered; the difference was link handling, not the card.

#### 2. Ambiguous request that ends in a colon
Prompt: `Saya ingin melakukan traveling ke Shanghai:`
Exercises: an ambiguous prompt; whether the visual lane asks with choices and the default lane asks in text.
Model: not recorded
Lanes: both
Last run: 2026-12-28 08:46. Visual lane active and drawing; default lane answered as text.

#### 3. One-sentence answer, no card expected
Prompt: `halo, satu kalimat saja: apa kabar`
Exercises: the opposite direction. A visual lane must not turn a one-line answer into a card.
Model: not recorded
Lanes: both
Last run: 2026-12-28 16:47. A/B crops of the answer area; this is the case that exposed the action-bar difference.

#### 4. Vague wish, no stated preference
Prompt: `aku lagi pengen jajan, kasih saran`
Exercises: a recommendation request with nothing to go on. Named by Abelion on 2026-11-20 as a case the tests were missing.
Model: any
Lanes: both
Last run: not on record in this repository's evidence.

#### 5. Interview as clickable choices
Prompt: `/interview-me buat fitur login`
Exercises: a skill command whose output should become pickable choices instead of a wall of questions. Named by Abelion on 2026-11-19 as an example of his recurring prompts.
Model: any
Lanes: visual
Last run: not on record in this repository's evidence.

#### 6. Sweep topics (labels only, full prompts not on record)
From the 2026-12-27 21:54 sweep on 9160: `p4` a table comparison (IndiHome vs Biznet), `p5` a map of coffee places in Bandung, `p6` today's schedule.
Exercises: table, map and list surfaces with real content.
Model: several
Lanes: visual
Last run: 2026-12-27, partial: the sweep stopped at the API key limit, not at a model choice. Only the labels are on record here.

### Missing: the 35 prompts

Abelion sent a set of 35 prompts taken from his ChatGPT answers. They were never delivered to the agent writing this file, so they are not reproduced here. Writing them from memory would be fabrication.

Where to look, in order:

1. The ChatGPT links he sent on 2026-12-28: `chatgpt.com/c/6b31e058-aa60-83ee-a9a1-de8d4a261db1`, `chatgpt.com/c/6b322191-3c0c-83ee-8bbd-940cd74013d9`, `chatgpt.com/c/6b322ae2-e014-83ee-b749-5e27e46b8565`, and the share `chatgpt.com/share/6b31e0e1-b1a8-83ee-8167-b62808f27b36`.
2. The agent asked on 2026-12-28 to "tarik semua pola prompt-nya jadi satu daftar". That list lives in that agent's record.
3. The reference page built from the same material: `files.instinct.com/gz193pt6zphd-referensi-intelligent-ui-mode-visual`.

What is needed to finish §3: the 35 prompt texts, verbatim, with the conversation each came from. Then entries 1 to 6 fold into the same numbered list and the "last run" column gets filled per build.

## 4. Worst cases

Every change runs this matrix. A case with no result is a gap, not a pass.

| Case | Expected | Why it matters |
|---|---|---|
| Program arrives in `default` | Shown as text | The lane switch rule (`docs/adr/0004-answers-never-empty-on-mode-switch.md`) |
| Program with an unbalanced bracket | Text plus one short notice | The case that used to render nothing |
| Program asks for a component the app did not register | Text fallback, no blank grid | The renderer drops unknown components silently |
| Prose and a program in one answer | Prose stays, program drawn or fallen back | The model mixes them |
| Very long program | Scrolls inside the answer, no overflow out of the transcript | `overflow_events` in the metrics table exists for this |
| Narrow panel (two or three sessions side by side) | Layout adapts, tables scroll inside | He runs sessions side by side |
| Table wider than the panel | Horizontal scroll inside, transcript width unchanged | Same |
| Image that fails to load | The card keeps its text, no broken frame | Anti-fake-link rule |
| Answer with no real source | Text or an explicit "no source", never an invented link | His fabricated-link concern |
| Mode switched mid-turn | The finished answer still renders in the new lane | The rule again, from the other direction |
| Reload after a mode switch | Same answer, new lane, no blank | Persisted setting |
| One-sentence answer in `visual` | One line, no card | Corpus case 3 |
| Empty or refused answer | The refusal's words, not a blank card | Never-empty rule |
| Message starting with `/` | No note appended, command still parses | Note handlers skip a leading `/` |
| Slow provider | Progress line stays, first card time recorded | `first_card_ms` |
| Answer judged with `/ui` (once it exists) | One toast, no transcript row | Feedback design |

## 5. Run log template

```
Date:
Build or commit:
Machine:
Model:
Lane:
Prompt (from §3):
Result:
Screenshot:
Notes:
```
