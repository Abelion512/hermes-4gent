// Reads bun.lock without a JSON5 dependency: node-deps.mjs runs before any
// dependency is installed. bun writes the text lockfile format (JSONC, trailing
// commas); anything that does not parse is an error, never a guess.

/** The lock as an object: bun's text format minus the trailing commas. */
export function parseBunLock(text) {
  let parsed
  try {
    parsed = JSON.parse(text.replace(/,(?=\s*[}\]])/g, ''))
  } catch (error) {
    throw new Error(`bun.lock: not a JSON document (${error.message})`)
  }
  if (typeof parsed.lockfileVersion !== 'number') throw new Error('bun.lock: no lockfileVersion')
  return parsed
}

/**
 * The workspace directories the lock records, `.` first: `{ [projectDir]: true }`.
 * bun stores them under `workspaces`, one entry per declared path or glob match.
 */
export function lockWorkspaces(text) {
  const lock = parseBunLock(text)
  // bun records the root project as "" beside the workspace directories.
  const dirs = Object.keys(lock.workspaces ?? {}).map(dir => dir.replace(/\/$/, '')).filter(dir => dir && dir !== '.')
  if (!dirs.length) throw new Error('bun.lock: no workspaces')
  return Object.fromEntries(['.', ...dirs].map(dir => [dir, true]))
}

/**
 * The version the lock resolves `name` to for one project's dependency field, or undefined.
 * bun records each workspace's own fields under `workspaces[project]`, the root as "".
 */
export function lockedDependency(text, project, name, field = 'devDependencies') {
  const lock = parseBunLock(text)
  const entry = (lock.workspaces ?? {})[project === '.' ? '' : project]
  return entry?.[field]?.[name]
}
