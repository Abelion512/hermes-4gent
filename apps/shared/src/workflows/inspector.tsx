import { type ReactNode, useEffect, useId, useMemo, useState } from 'react'

import { useWorkflowHost } from './host'
import { conditionPaths } from './condition-paths'
import { AgentSettings } from './agent-settings'
import { edgeKey, type Edge, type LoopMode, type Operator, type Predicate, type Run, type Step, type StepConfig, type SwitchCase, type TestPins } from './model'
import { ScriptEditor } from './script-editor'
import { ValidatedField } from './validated-field'
import { identifierError, integerError, nameError } from './validation'

interface InspectorProps {
  step: Step
  triggerSettings: ReactNode
  connection: string
  profile: string
  edges: Edge[]
  /** Connections out of this step that use an output it no longer offers. */
  dangling?: DanglingConnection[]
  changeEdges?: (edges: Edge[]) => void
  exampleRun?: Run
  testPayload: string
  pins: TestPins
  change: (config: StepConfig) => void
  remove?: () => void
  importScript: () => void
  save: () => void
  busy: boolean
  sourceRevision: number
}

type PathOptions = { paths: string[]; types: Map<string, string> }

/** A connection whose source handle no longer exists on its source step. */
export interface DanglingConnection { handle: string; key: string; target: string }

/** Offer example paths while leaving expressions editable as plain text. */
function DataPath({ value, change, options, label = 'Data path' }: {
  value: string; change: (next: string) => void; options: PathOptions; label?: string
}) {
  const { Combobox: ComboboxInput } = useWorkflowHost()
  const field = useId()
  return <div className="workflows-path-field">
    <label htmlFor={field}>{label}</label>
    <ComboboxInput id={field} value={value} placeholder="inputs.step-id.field" onChange={change} browseOnFocus
      options={options.paths} renderOption={path => <span className="flex min-w-0 items-center gap-2">
        <code className="truncate" title={path}>{path}</code>
        <span className="shrink-0 text-(--ui-text-tertiary)">{options.types.get(path)}</span>
      </span>} />
  </div>
}

/**
 * Keep intermediate typing in the field and commit a value the operator accepts.
 *
 * The draft holds whatever is being typed; the predicate only moves on blur or Enter, so a
 * half-typed number or JSON fragment never reaches the draft and the last valid value stays put.
 */
function JsonValue({ value, change, numeric = false }: { value: unknown; change: (value: unknown) => void; numeric?: boolean }) {
  const { Input } = useWorkflowHost()
  const text = value === undefined ? '' : JSON.stringify(value)
  const [draft, setDraft] = useState(text)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { setDraft(text); setError(null) }, [text])

  function commitDraft() {
    if (draft === text) {
      setError(draft === '' ? 'Enter a value.' : null)
      return
    }
    if (numeric) {
      const number = Number(draft.trim())
      if (draft.trim() === '' || !Number.isFinite(number)) { setError('Enter a number.'); return }
      setError(null)
      change(number)
      return
    }
    try { change(JSON.parse(draft)); setError(null) } catch { setError('Enter a valid JSON value.') }
  }

  return <label>{numeric ? 'Number' : 'JSON value'}
    <Input aria-invalid={error !== null} value={draft} onBlur={commitDraft}
      onChange={event => setDraft(event.target.value)}
      onKeyDown={event => {
        if (event.key === 'Enter') { event.preventDefault(); commitDraft() }
      }} />
    {error !== null && <small role="alert">{error}</small>}
  </label>
}

/** Edit the path, operator, and comparison value shared by conditional steps. */
/** The operators whose comparison value must be a number. */
const ORDERING_OPS: Operator[] = ['gt', 'gte', 'lt', 'lte']

function Condition({ predicate, change, options }: {
  predicate: Partial<Predicate>; change: (value: Partial<Predicate>) => void; options: PathOptions
}) {
  const { Select } = useWorkflowHost()
  const op = predicate.op ?? 'eq'
  const needsValue = op !== 'exists' && op !== 'missing'

  /**
   * Keep only the fields the chosen operator accepts, so changing the operator never stores a
   * predicate the gateway rejects: exists and missing take no value, ordering operators need a
   * number. A value the new operator cannot use is dropped; a usable one is carried over.
   */
  function selectOp(next: Operator) {
    if (next === op) return
    const { value: current, ...rest } = predicate
    if (next === 'exists' || next === 'missing') { change({ ...rest, op: next }); return }
    const keep = ORDERING_OPS.includes(next) ? (typeof current === 'number' ? current : undefined) : current
    change(keep === undefined ? { ...rest, op: next } : { ...rest, op: next, value: keep })
  }

  return <>
    <DataPath value={predicate.path ?? ''} change={path => change({ ...predicate, path })} options={options} />
    <div className="workflows-field"><span>Operator</span>
      <Select label="Operator" value={op} change={value => selectOp(value as Operator)}
        options={[{ value: 'eq', label: 'Equals' }, { value: 'ne', label: 'Does not equal' },
          { value: 'gt', label: 'Greater than' }, { value: 'gte', label: 'At least' },
          { value: 'lt', label: 'Less than' }, { value: 'lte', label: 'At most' },
          { value: 'exists', label: 'Exists' }, { value: 'missing', label: 'Is missing' }]} />
    </div>
    {needsValue && <JsonValue numeric={ORDERING_OPS.includes(op)} value={predicate.value}
      change={value => change({ ...predicate, value })} />}
  </>
}

/** Edit Switch cases in the same order the gateway will evaluate them. */
function Cases({ cases, change, options }: { cases: SwitchCase[]; change: (value: SwitchCase[]) => void; options: PathOptions }) {
  const { Button, Input } = useWorkflowHost()
  const update = (index: number, value: SwitchCase) => change(cases.map((item, i) => i === index ? value : item))
  return <>
    {cases.map((rule, index) => <fieldset key={index}>
      <legend>Case {index + 1}</legend>
      <ValidatedField label="Output name" value={rule.id}
        validate={draft => identifierError(draft) ?? nameError(draft, cases.filter((_, i) => i !== index).map(item => item.id), ['default'])}
        commit={id => update(index, { ...rule, id })} />
      <Condition predicate={rule} change={value => update(index, { ...rule, ...value })} options={options} />
      {cases.length > 1 && <Button type="button" onClick={() => change(cases.filter((_, i) => i !== index))}>Remove case</Button>}
    </fieldset>)}
    <Button type="button" disabled={cases.length >= 20} onClick={() => change([
      ...cases, { id: `case-${crypto.randomUUID().slice(0, 8)}`, path: 'payload.type', op: 'eq', value: '' }
    ])}>Add case</Button>
  </>
}

const LOOP_CONDITION: Predicate = { path: 'payload.success', op: 'eq', value: true }

/** Configure an array loop, fixed count, or bounded condition without changing the node ID. */
function LoopSettings({ step, change, options }: {
  step: Step; change: (next: StepConfig) => void; options: PathOptions
}) {
  const { Select } = useWorkflowHost()
  const { config, id } = step
  const mode = config.mode ?? 'list'
  const condition = config.condition

  /** Keep only fields accepted by the new mode. */
  function selectMode(value: string) {
    const next = value as LoopMode
    if (next === mode) return
    const { title } = config
    if (next === 'list') change({ title, path: 'payload.items', max_items: 100 })
    else change({ title, mode: next, max_attempts: config.max_attempts ?? 5,
      ...(next === 'while' ? { condition: { ...LOOP_CONDITION, path: 'payload.continue' } } : {}) })
  }

  return <>
    <div className="workflows-field"><span>Loop mode</span>
      <Select label="Loop mode" value={mode} change={selectMode} options={[
        { value: 'list', label: 'For each item' }, { value: 'count', label: 'Count or retry' },
        { value: 'while', label: 'While condition is true' }
      ]} />
    </div>
    {mode === 'list' ? <>
      <DataPath label="Array path" value={config.path ?? ''} change={path => change({ ...config, path })} options={options} />
      <ValidatedField label="Maximum items" type="number" min={1} max={100} value={String(config.max_items ?? 100)}
        validate={draft => integerError(draft, 1, 100)} commit={text => change({ ...config, max_items: Number(text) })} />
      <small>Connect Item to repeat steps for <code>outputs.{id}.item</code>. Done returns the ordered results.</small>
    </> : <>
      <ValidatedField label="Maximum attempts" type="number" min={1} max={100} value={String(config.max_attempts ?? 5)}
        validate={draft => integerError(draft, 1, 100)} commit={text => change({ ...config, max_attempts: Number(text) })} />
      {mode === 'count' && <div className="workflows-field"><span>Finish when</span>
        <Select label="Finish when" value={condition ? 'condition' : 'count'} change={value => {
          const { condition, ...rest } = config
          change(value === 'condition' ? { ...rest, condition: condition ?? LOOP_CONDITION } : rest)
        }} options={[{ value: 'count', label: 'All attempts complete' }, { value: 'condition', label: 'Success condition matches' }]} />
      </div>}
      {condition && <fieldset>
        <legend>{mode === 'while' ? 'Continue condition' : 'Success condition'}</legend>
        <Condition predicate={condition} change={next => change({ ...config, condition: { ...condition, ...next } })} options={options} />
        <small>{mode === 'while' ? 'Success runs when the condition becomes false.' : 'Success runs when the condition matches.'}
          {' '}Exhausted runs when the limit is reached first.</small>
      </fieldset>}
      <small>Item starts each attempt. Later attempts can read <code>outputs.{id}.previous.outputs</code>.</small>
    </>}
  </>
}

/** Select the configuration controls for the current step kind. */
export function Inspector({ step, triggerSettings, connection, profile, edges, dangling = [], changeEdges, exampleRun, testPayload, pins,
  change, remove, importScript, save, busy, sourceRevision }: InspectorProps) {
  const { Button, Input, Textarea } = useWorkflowHost()
  const config = step.config
  const listLoop = step.kind === 'loop' && (config.mode ?? 'list') === 'list'
  const conditionalLoop = step.kind === 'loop' && !listLoop && Boolean(config.condition)
  const options = useMemo(() => {
    const types = step.kind === 'if' || step.kind === 'switch' || step.kind === 'loop'
      ? conditionPaths(edges, step.id, testPayload, pins, exampleRun, listLoop, conditionalLoop) : new Map<string, string>()
    return { types, paths: [...types.keys()] }
  }, [step.kind, step.id, edges, testPayload, pins, exampleRun, listLoop, conditionalLoop])
  const controls: Record<Step['kind'], () => ReactNode> = {
    trigger: () => <p>Starts a manual run or test. Existing schedules and webhooks can still use a workflow with this entry alone.</p>,
    schedule: () => triggerSettings,
    webhook: () => triggerSettings,
    script: () => <ScriptEditor config={config} change={change} importScript={importScript} save={save} busy={busy}
      sourceRevision={sourceRevision} />,
    if: () => <Condition predicate={config} change={predicate => change({ ...config, ...predicate })} options={options} />,
    switch: () => <Cases cases={config.cases ?? []} change={cases => change({ ...config, cases })} options={options} />,
    agent: () => <AgentSettings config={config} change={change} connection={connection} owner={profile}
      busy={busy} save={save} sourceRevision={sourceRevision} />,
    loop: () => <LoopSettings step={step} change={change} options={options} />,
    approval: () => <label>Approval question<Textarea rows={5} value={config.message ?? ''}
      onChange={event => change({ ...config, message: event.target.value })} /></label>,
    wait: () => <ValidatedField label="Seconds" type="number" min={1} max={604800} value={String(config.seconds ?? 60)}
      validate={draft => integerError(draft, 1, 604800)} commit={text => change({ ...config, seconds: Number(text) })} />
  }
  return <section className="workflows-inspector" aria-label="Step settings">
    <label>Step name<Input value={config.title ?? ''} onChange={event => change({ ...config, title: event.target.value })} /></label>
    {dangling.length > 0 && <div className="workflows-dangling" role="alert">
      <p>This step no longer offers {dangling.length === 1 ? 'an output' : 'outputs'} these connections use. Fix or remove them before saving.</p>
      <ul>{dangling.map(item => <li key={item.key}>Connection to {item.target} uses output <code>{item.handle || 'default'}</code>.
        {changeEdges && <Button type="button" onClick={() => changeEdges(edges.filter(edge => edgeKey(edge) !== item.key))}>
          Remove connection
        </Button>}
      </li>)}</ul>
    </div>}
    {controls[step.kind]()}
    {remove && <Button type="button" tone="danger" className="workflows-remove-step" onClick={remove}>Remove step</Button>}
  </section>
}
