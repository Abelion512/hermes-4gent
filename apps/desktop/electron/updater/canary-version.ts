import { SemVer, eq as semverEq, gt as semverGt, parse as semverParse } from 'semver'

const CANARY_STAMP_RE = /^\d{8}T\d{6}Z$/

type SemVerConstructor = new (version: string) => SemVer

/** True for a real `SemVer` instance, whatever semver copy produced it. */
function isSemVerInstance(version: unknown): version is SemVer {
  return (
    typeof version === 'object' &&
    version !== null &&
    typeof (version as { version?: unknown }).version === 'string' &&
    Array.isArray((version as { build?: unknown }).build)
  )
}

/**
 * Canonical string form of a version, build metadata included. Callers can hand us a `SemVer` that
 * belongs to a different semver copy (electron-updater pins its own `~7.7.3` while this package
 * declares `7.8.6`), and every semver function rejects an object that is not an instance of its own
 * class, so versions are normalized to strings before they reach one. A value that is not a version
 * becomes the empty string, which every caller then treats as unparseable.
 */
function versionString(version: string | SemVer): string {
  if (typeof version === 'string') {
    return version
  }

  if (!isSemVerInstance(version)) {
    return ''
  }

  return version.build.length > 0 ? `${version.version}+${version.build.join('.')}` : version.version
}

/**
 * Build `version` with the semver copy that produced `template`. Any version handed to
 * electron-updater has to belong to its own copy, because its `semver.eq/gt/lt` reject an object
 * from another copy. A missing, string or non-SemVer template falls back to this package's copy.
 */
export function sameCopySemVer(template: SemVer | string | null | undefined, version: string): SemVer {
  const SemVerOfTemplate: SemVerConstructor = isSemVerInstance(template)
    ? (template as unknown as { constructor: SemVerConstructor }).constructor
    : SemVer

  return new SemVerOfTemplate(version)
}

/** Extract the UTC stamp from canonical `+canary.<YYYYMMDDTHHMMSSZ>` build metadata, or null. */
export function canaryBuildStamp(version: string | SemVer): string | null {
  const parsed: SemVer | null = semverParse(versionString(version))

  if (!parsed || parsed.build.length !== 2 || parsed.build[0] !== 'canary') {
    return null
  }

  return CANARY_STAMP_RE.test(parsed.build[1]) ? parsed.build[1] : null
}

/**
 * SemVer treats build metadata as precedence-neutral, so electron-updater's `semver.eq(latest, current)`
 * rejects every same-base canary update (`0.23.5+canary.T1` -> `0.23.5+canary.T2`). Returns true only
 * when both versions share the exact same SemVer precedence and carry strictly ordered canary stamps.
 */
export function isNewerSameBaseCanary(currentVersion: string | SemVer, latestVersion: string | SemVer): boolean {
  const current: SemVer | null = semverParse(versionString(currentVersion))
  const latest: SemVer | null = semverParse(versionString(latestVersion))

  if (!current || !latest || !semverEq(latest, current)) {
    return false
  }

  const currentStamp: string | null = canaryBuildStamp(current)
  const latestStamp: string | null = canaryBuildStamp(latest)

  return currentStamp !== null && latestStamp !== null && latestStamp > currentStamp
}

/**
 * Temporary lower bound for electron-updater's `currentVersion` while checking a strictly newer
 * same-base canary so rollout, compatibility, and `allowDowngrade = false` gates stay active.
 */
export function sameBaseCanaryFloorVersion(
  currentVersion: string | SemVer,
  latestVersion: string | SemVer
): SemVer | null {
  if (!isNewerSameBaseCanary(currentVersion, latestVersion)) {
    return null
  }

  const latest: SemVer | null = semverParse(versionString(latestVersion))

  if (!latest) {
    return null
  }

  const floor: string = semverGt(latest, '0.0.0') ? '0.0.0' : '0.0.0-0'

  // The floor replaces electron-updater's own `currentVersion`, so it has to be an instance of the
  // semver copy that produced the version it replaces.
  return sameCopySemVer(currentVersion, floor)
}
