/** Update-notification shapes the desktop reads off the backend's update API.
 *  Split out of ./hermes so that module stays inside the code-health file cap;
 *  ./hermes re-exports them, so import sites do not change. */

export interface UpdateActiveWorkUnit {
  kind: 'chat' | 'managed' | 'session' | 'cron' | 'delegation' | 'process' | string
  session_key?: string | null
  session_id?: string | null
  profile?: string | null
  title?: string | null
  model?: string | null
  current_tool?: string | null
  elapsed_s?: number | null
  waiting_for_user?: boolean
  pid?: number | null
  job_id?: string | null
  work_id?: string | null
}

export interface UpdateActiveWorkResponse {
  active_work: UpdateActiveWorkUnit[]
  count: number
}

export interface CancelUpdateResponse {
  ok: boolean
  cancelled: boolean
  pending_exit?: boolean
}

export interface UpdateReceiptSummary {
  outcome: 'running' | 'success' | 'partial' | 'failed' | 'refused' | string
  started_at: string | null
  finished_at: string | null
  pre_sha: string | null
  post_sha: string | null
  post_version: string | null
  fleet_states: string[]
  /** Post-commit steps a committed (successful) update still owes. */
  followups?: Array<{ step: string; reason: string }>
  user_action?: { step: string; reason: string } | null
  /** Dashboard action that wrote the receipt; null for a CLI-run update. */
  action_id?: string | null
}

export interface BackendUpdateCommit {
  sha: string
  summary: string
  author: string
  at: number
}

/** Shape of `GET /api/hermes/update/check` — the backend's own update state.
 *  Used by the desktop's remote update overlay so the backend version (not the
 *  Electron client clone) drives "what's changed + Install" in remote mode. */
export interface BackendUpdateCheckResponse {
  install_method: string
  current_version: string
  behind: number | null
  update_available: boolean
  /** A stable release this build already contains: applying it moves back. */
  rollback_to?: null | string
  /** A stable release `hermes update` refuses: the backend stays on its build. */
  held?: 'downgrade' | null
  /** Resolved update channel (absent/null on main/branch tracks or older backends). */
  channel?: null | string
  branch?: null | string
  /** Resolved release version for pinned release channels, e.g. `0.22.0`. */
  source_version?: null | string
  /** True when the checkout is proven ahead of the channel's latest published release; null when
   *  that relation is unknown (the backend still keeps its build) or the track pins no release. */
  ahead_of_release?: boolean | null
  can_apply: boolean
  /** True when the connected backend is a git source install that can persist a channel via
   *  `POST /api/hermes/update/channel`. Absent on older backends that predate channel switching. */
  channel_selectable?: boolean
  update_command: string | null
  message: string | null
  commits?: BackendUpdateCommit[]
}
