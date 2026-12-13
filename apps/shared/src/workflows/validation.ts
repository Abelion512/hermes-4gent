/** Field rules the gateway enforces, so the editor can say what is wrong before a save fails. */

/** The gateway's ID rule: 1-64 letters, digits, hyphens or underscores, starting with one. */
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/

export function identifierError(value: string): string | null {
  return ID.test(value)
    ? null
    : 'Use 1-64 letters, digits, hyphens or underscores, starting with a letter or digit.'
}

/** An entry name must be unique among its siblings, and must not take a reserved name. */
export function nameError(value: string, siblings: readonly string[], reserved: readonly string[] = []): string | null {
  if (reserved.includes(value)) {
    return `"${value}" is reserved.`
  }

  return siblings.includes(value) ? `"${value}" is already used here.` : null
}

/** A whole number inside the range the gateway accepts. */
export function integerError(value: string, min: number, max: number): string | null {
  const text = value.trim()

  if (!/^-?\d+$/.test(text)) {
    return 'Enter a whole number.'
  }

  const number = Number(text)

  return number >= min && number <= max ? null : `Enter a whole number from ${min} to ${max}.`
}
