/**
 * When this webapp was built, stamped in by `vite.config.ts` at build time.
 *
 * It is the second half of the update check's date comparison: a backend whose
 * version cannot be read still has a release date, and this build has a build
 * date, so the two can be compared without asking the backend for anything.
 * A development run that never went through the define answers null, which the
 * comparison reads as "not comparable" rather than "newer".
 */
declare const __WEBAPP_BUILD_TIME__: string | undefined

export const webappBuildTime: null | string =
  typeof __WEBAPP_BUILD_TIME__ === 'string' && __WEBAPP_BUILD_TIME__ ? __WEBAPP_BUILD_TIME__ : null
