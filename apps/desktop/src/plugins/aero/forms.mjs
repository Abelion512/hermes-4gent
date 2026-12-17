const clipText = (value, max) => (typeof value === 'string' && value.length > max ? value.slice(0, max - 1).trimEnd() + '\u2026' : value)

/**
 * Interview and quiz cards for the Aero `ui` directive (kinds `interview`, `quiz`).
 *
 * Data only: every attribute is an untrusted, length-capped string rendered as
 * React text. No markup, no URLs, no network, no script. The interview submits
 * through the owning chat composer (same path as `choice`); the quiz is local
 * state only, like `flow` and `chart`.
 *
 * interview: groups="Label A|Label B"  g1_options="Title::Explanation|Title::Explanation"
 *            g2_options=...  submit="Simpan keputusan"
 * quiz:      questions="Q1|Q2"  q1_options="A|B|C|D"  q1_answer="B"  q1_explain="Why"
 */
import { createElement as h, useState, useId } from 'react'

const MAX_RAW = 2048

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function split(raw, minCount, maxCount, maxLen) {
  if (typeof raw !== 'string' || raw.length > MAX_RAW) return null
  const parts = raw.split('|').map(v => v.trim())
  if (parts.length < minCount || parts.length > maxCount || parts.some(v => !v || v.length > maxLen)) return null
  return parts
}

export function normalizeInterview(attrs) {
  // A blank question is not a question. Each label is paired with its own option block before anything
  // is dropped, so removing one group never shifts another group onto the wrong options.
  const rawLabels = typeof attrs.groups === 'string' ? attrs.groups.split('|') : []
  const pairs = rawLabels.map((label, index) => ({ label: label.trim(), options: attrs[`g${index + 1}_options`] })).filter(pair => pair.label)
  if (!pairs.length) return { error: 'Belum ada pertanyaan yang bisa ditampilkan dari jawaban ini.' }
  if (pairs.length > 4) return { error: 'Pertanyaan di kartu ini lebih dari empat.' }
  const groups = []
  for (const pair of pairs) {
    const rows = split(pair.options, 2, 6, 400)
    if (!rows) return { error: 'Belum ada pilihan jawaban untuk pertanyaan ini.' }
    const options = rows.map(row => {
      const at = row.indexOf('::')
      return at < 0 ? { title: clipText(row, 60), desc: '' } : { title: clipText(row.slice(0, at).trim(), 60), desc: clipText(row.slice(at + 2).trim(), 180) }
    })
    if (options.some(o => !o.title)) return { error: 'Ada pilihan yang belum ada namanya.' }
    if (new Set(options.map(o => o.title)).size !== options.length) return { error: 'Ada pilihan yang isinya sama.' }
    groups.push({ label: clipText(pair.label, 80), options })
  }
  return { kind: 'interview', groups, submit: clipText(clean(attrs.submit, 400), 40) || 'Simpan keputusan' }
}

export function normalizeQuiz(attrs) {
  // Same rule as the interview card: a blank question leaves together with its own options, answer key
  // and explanation, so the keys of the questions that stay still point at their own options.
  const rawQuestions = typeof attrs.questions === 'string' ? attrs.questions.split('|') : []
  const pairs = rawQuestions.map((q, index) => ({
    q: q.trim(),
    options: attrs[`q${index + 1}_options`],
    answer: attrs[`q${index + 1}_answer`],
    explain: attrs[`q${index + 1}_explain`],
  })).filter(pair => pair.q)
  if (!pairs.length) return { error: 'Belum ada soal yang bisa ditampilkan dari jawaban ini.' }
  if (pairs.length > 5) return { error: 'Soal di kartu ini lebih dari lima.' }
  const questions = []
  for (const pair of pairs) {
    const options = split(pair.options, 2, 4, 200)
    const letter = clean(pair.answer, 1).toUpperCase()
    const answer = 'ABCD'.indexOf(letter)
    if (!options || !letter || answer < 0 || answer >= options.length) return { error: 'Kunci jawaban kuis ini belum lengkap.' }
    if (new Set(options).size !== options.length) return { error: 'Ada pilihan yang isinya sama.' }
    questions.push({ q: clipText(pair.q, 160), options: options.map(o => clipText(o, 80)), answer, explain: clipText(clean(pair.explain, 400), 180) })
  }
  return { kind: 'quiz', questions }
}

export const formsCss = `
.aero-int{border:1px solid color-mix(in srgb,currentColor 12%,transparent);border-radius:12px;padding:12px;margin:10px 18px 10px 0}
.aero-int fieldset{border:0;margin:0;padding:0;min-width:0}
.aero-int fieldset+fieldset{border-top:1px solid color-mix(in srgb,currentColor 12%,transparent);margin-top:12px;padding-top:12px}
.aero-int legend{font-size:15px;font-weight:600;padding:0;margin:0 0 6px}
.aero-tone{flex:0 0 10px;width:10px;height:10px;border-radius:1px;display:inline-block;box-sizing:border-box}
[data-tone=ok] .aero-tone{border:1.5px solid currentColor}
[data-tone=fail] .aero-tone{background:currentColor}
[data-tone=wait] .aero-tone{height:2px;margin-top:4px;background:color-mix(in srgb,currentColor 45%,transparent)}
.aero-int label{display:grid;grid-template-columns:20px minmax(0,1fr) minmax(0,2fr);gap:4px 10px;align-items:start;padding:8px 0;cursor:pointer;min-height:44px}
.aero-int label>span:first-of-type{font-weight:600}
.aero-int label>span+span{opacity:.82}
.aero-int input[type=radio]{margin:3px 0 0}
.aero-int button{display:block;text-align:left;width:100%;min-height:44px;border:0;border-radius:0;background:none;color:var(--ui-text-primary, currentColor);font:inherit;font-size:14px;font-weight:500;cursor:pointer;padding:0;margin-top:24px}
.aero-int button:disabled{opacity:.4;cursor:default}
@container (max-width:520px){.aero-int label{grid-template-columns:20px minmax(0,1fr)}.aero-int label>span+span{grid-column:2}}
.aero-quiz{border:1px solid color-mix(in srgb,currentColor 12%,transparent);border-radius:14px;padding:12px;margin:10px 18px 10px 0}
.aero-quiz-head{display:flex;justify-content:space-between;gap:8px;font-size:12px;opacity:.75;margin-bottom:6px}
.aero-quiz-track{height:3px;border-radius:99px;background:color-mix(in srgb,currentColor 12%,transparent);margin:2px 0 8px;overflow:hidden}
.aero-quiz-fill{display:block;height:100%;border-radius:99px;background:currentColor;transition:width .25s}
.aero-quiz-q{font-size:15px;font-weight:600;margin:4px 0 10px}
.aero-quiz-opt{display:flex;align-items:center;gap:10px;width:100%;text-align:left;font:inherit;color:inherit;background:transparent;border:1px solid transparent;border-radius:10px;padding:0 8px;min-height:44px;height:44px;box-sizing:border-box;cursor:pointer}
.aero-quiz-opt:hover:not(:disabled){background:color-mix(in srgb,currentColor 6%,transparent)}
.aero-quiz-opt:disabled{cursor:default}
.aero-quiz-badge{flex:0 0 28px;height:28px;border-radius:99px;border:1px solid color-mix(in srgb,currentColor 25%,transparent);display:grid;place-items:center;font-size:12px;font-weight:600}
.aero-quiz-opt[data-tone=ok]{border-color:currentColor}
.aero-quiz-opt[data-tone=fail]{border-color:currentColor;border-style:dashed}
.aero-quiz-opt[data-tone=ok] .aero-quiz-badge{border-color:currentColor}
.aero-quiz-opt[data-tone=fail] .aero-quiz-badge{border-color:currentColor;border-style:dashed}
.aero-quiz-tag{margin-left:auto;font-size:12px;font-weight:600}
.aero-quiz-note{margin:10px 0 0;padding:10px;border-radius:10px;background:color-mix(in srgb,currentColor 6%,transparent);font-size:13px;line-height:1.5}
.aero-quiz-next{display:block;margin:24px 0 0 auto;min-height:44px;padding:0;border-radius:0;border:0;background:none;color:var(--ui-text-primary, currentColor);font:inherit;font-size:14px;font-weight:500;cursor:pointer}
.aero-quiz-next:disabled{opacity:.4;cursor:default}
.aero-quiz-next:disabled{opacity:.4;cursor:default}
`

export function InterviewView({ model, title, owner, send, setError }) {
  const uid = useId()
  const [picked, setPicked] = useState({})
  const ready = model.groups.every((_, i) => Number.isInteger(picked[i]))
  const submit = () => {
    if (!ready) return
    const parts = model.groups.map((g, i) => `${g.label}: ${g.options[picked[i]].title}`)
    send(owner, `Jawaban: ${title} - ${parts.join('; ')}`, setError)
  }
  return h('div', { className: 'aero-int', role: 'group', 'aria-label': title }, h('style', null, formsCss),
    ...model.groups.map((g, gi) => h('fieldset', { key: gi },
      h('legend', null, g.label),
      ...g.options.map((o, oi) => h('label', { key: oi, 'data-tone': picked[gi] === oi ? 'ok' : 'wait' },
        h('input', { type: 'radio', name: `aero-int-${uid}-${gi}`, 'data-tone-marker': '', checked: picked[gi] === oi, onChange: () => setPicked(p => ({ ...p, [gi]: oi })) }),
        h('span', null, (/^[A-Z][.)]/.test(o.title) ? '' : `${'ABCDEF'[oi]}. `) + o.title),
        o.desc ? h('span', null, o.desc) : null)))),
    h('button', { type: 'button', disabled: !owner || !ready, onClick: submit }, model.submit))
}

export function QuizView({ model, title }) {
  const total = model.questions.length
  const [index, setIndex] = useState(0)
  const [picks, setPicks] = useState([])
  const done = index >= total
  const style = h('style', null, formsCss)
  if (done) {
    const score = model.questions.reduce((n, q, i) => n + (picks[i] === q.answer ? 1 : 0), 0)
    return h('div', { className: 'aero-quiz', role: 'status' }, style,
      h('div', { className: 'aero-quiz-q' }, `Skor ${score} dari ${total}`),
      ...model.questions.map((q, i) => h('div', { key: i, style: { padding: '4px 0', fontSize: 13 } },
        `${picks[i] === q.answer ? '\u2713' : '\u2717'} ${q.q}`)),
      h('button', { type: 'button', className: 'aero-quiz-next', onClick: () => { setIndex(0); setPicks([]) } }, 'Ulangi'))
  }
  const q = model.questions[index]
  const chosen = picks[index]
  const answered = Number.isInteger(chosen)
  const score = picks.reduce((n, p, i) => n + (p === model.questions[i].answer ? 1 : 0), 0)
  const progress = Math.round(((index + (answered ? 1 : 0)) / total) * 100)
  return h('div', { className: 'aero-quiz', role: 'group', 'aria-label': title }, style,
    h('div', { className: 'aero-quiz-head' }, h('span', null, `Soal ${index + 1} dari ${total} · Skor: ${score}`)),
    h('div', { className: 'aero-quiz-track', 'aria-hidden': 'true' }, h('span', { className: 'aero-quiz-fill', style: { width: `${progress}%` } })),
    h('div', { className: 'aero-quiz-q' }, q.q),
    ...q.options.map((o, oi) => {
      const state = !answered ? 'idle' : oi === q.answer ? 'correct' : oi === chosen ? 'wrong' : 'idle'
      const tone = state === 'correct' ? 'ok' : state === 'wrong' ? 'fail' : 'wait'
      return h('button', {
        // A quiz option is a selectable row, not a button: it keeps the row's corner and is
        // measured as a row.
        key: oi, type: 'button', 'data-aero-row': 'quiz-option', className: 'aero-quiz-opt', 'data-state': state, 'data-tone': tone, disabled: answered, 'aria-pressed': chosen === oi,
        onClick: () => setPicks(p => { const next = p.slice(); next[index] = oi; return next }),
      }, h('span', { className: 'aero-tone', 'data-tone-marker': '', 'aria-hidden': 'true' }), h('span', { className: 'aero-quiz-badge' }, 'ABCD'[oi]), h('span', null, o),
      state === 'correct' ? h('span', { className: 'aero-quiz-tag' }, 'Jawaban benar') : state === 'wrong' ? h('span', { className: 'aero-quiz-tag' }, 'Pilihanmu') : null)
    }),
    answered && q.explain ? h('div', { className: 'aero-quiz-note', role: 'status' }, q.explain) : null,
    h('button', { type: 'button', className: 'aero-quiz-next', disabled: !answered, onClick: () => setIndex(index + 1) }, index + 1 === total ? 'Lihat skor' : 'Berikutnya'))
}
