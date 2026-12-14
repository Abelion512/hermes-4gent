import { useEffect, useState } from 'react'

import { useWorkflowHost } from './host'

/**
 * A field that commits when the operator is done with it, never per keystroke.
 *
 * The draft holds whatever is being typed, so an intermediate value is allowed while typing; the
 * committed value only moves when the text passes *validate*. A rejected commit says why inline
 * and leaves the last valid value in the draft, so a half-typed value is never stored.
 */
export function ValidatedField({ label, value, validate, commit, type = 'text', min, max, placeholder, spellCheck }: {
  commit: (value: string) => void
  label: string
  max?: number
  min?: number
  placeholder?: string
  spellCheck?: boolean
  type?: 'number' | 'text'
  validate: (draft: string) => string | null
  value: string
}) {
  const { Input } = useWorkflowHost()
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setDraft(value)
    setError(null)
  }, [value])

  function commitDraft() {
    if (draft === value) {
      setError(null)

      return
    }

    const problem = validate(draft)

    setError(problem)

    if (problem === null) {
      commit(draft)
    }
  }

  return <label>{label}
    <Input aria-invalid={error !== null} max={max} min={min} onBlur={commitDraft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
        if (event.key === 'Enter') {
          event.preventDefault()
          commitDraft()
        }
      }} placeholder={placeholder}
      spellCheck={spellCheck}
      type={type}
      value={draft} />
    {error !== null && <small role="alert">{error}</small>}
  </label>
}
