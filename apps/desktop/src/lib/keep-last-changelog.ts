/**
 * Keeping the last changelog a check could actually read.
 *
 * The update dialog renders whatever status the store holds. A re-read that fails (the GitHub
 * compare came back unusable) answers with no rows, and an empty list on screen reads as "nothing
 * changed" — older builds printed a placeholder row instead. Both are wrong: the list exists, it
 * just could not be read this time. These two helpers decide when the previous rows survive.
 */
import type { DesktopUpdateStatus } from '@/global'

/** True when the check ran but could not read the changelog: no rows, and a named reason. */
export function lostChangelogList(status: DesktopUpdateStatus): boolean {
  return Boolean(status.behindReason) && !status.commits?.length
}

/**
 * Keep the rows and the count from the last good check when the new answer lost them, and stamp
 * `listFailedAt` so the state records that the refresh failed without claiming the update is empty.
 */
export function keepLastGoodList(
  previous: DesktopUpdateStatus | null,
  next: DesktopUpdateStatus
): DesktopUpdateStatus {
  if (!lostChangelogList(next) || !previous?.commits?.length || previous.error) {
    return next
  }

  return {
    ...next,
    behind: previous.behind ?? next.behind,
    commits: previous.commits,
    listFailedAt: next.fetchedAt,
    listReadAt: previous.listReadAt ?? previous.fetchedAt
  }
}
