"""What one cron run is set up to do: profile, model, tools, folder and audience, plus a digest.

The scheduler builds the manifest from the values it hands the agent (``run_job``) and records
its digest on the attempt's ledger row, whichever door started the attempt (scheduled tick,
Run now, ``hermes cron run``, the ``cronjob`` tool). ``cron/run_preview.py`` builds the same
manifest without running anything, so a person can see what Run now will do before it does it,
and compare that with what the last scheduled attempt actually ran with.
"""

from __future__ import annotations

import hashlib
import json
import logging
import sqlite3
from dataclasses import asdict, dataclass
from typing import Any, Iterable, Optional

from cron.executions import set_execution_manifest
from cron.scheduler_delivery import _delivery_lane_value, _resolve_delivery_targets
from hermes_cli.profiles import get_active_profile_name

logger = logging.getLogger(__name__)

# Toolsets whose tools only read or look things up. Every other toolset (including every MCP
# server, whose tools we cannot classify) is listed as able to make changes: a preview that
# under-reports what a run can touch is worse than one that over-reports it.
READ_ONLY_TOOLSETS = frozenset({
    "clarify", "search", "session_search", "todo", "video", "vision", "web", "x_search",
})


@dataclass(frozen=True)
class RunManifest:
    profile: str
    model: str
    provider: str
    # None = the agent was given no allowlist (every toolset its platform allows).
    toolsets: Optional[tuple[str, ...]]
    withheld: tuple[str, ...]
    workdir: Optional[str]
    delivery: tuple[str, ...]
    script: Optional[str]
    no_agent: bool

    @property
    def acting_toolsets(self) -> Optional[tuple[str, ...]]:
        if self.toolsets is None:
            return None
        return tuple(name for name in self.toolsets if name not in READ_ONLY_TOOLSETS)

    @property
    def digest(self) -> str:
        payload = json.dumps(asdict(self), sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:16]

    def as_dict(self) -> dict[str, Any]:
        """The wire shape (lists, not tuples), so in-process and HTTP callers read one shape."""
        fields = {**asdict(self), "acting_toolsets": self.acting_toolsets}
        wire = {k: list(v) if isinstance(v, tuple) else v for k, v in fields.items()}
        return {**wire, "digest": self.digest}


def _target_label(target: dict) -> str:
    label = f"{target['platform']}:{target['chat_id']}"
    return f"{label}:{target['thread_id']}" if target.get("thread_id") not in (None, "") else label


def _lane_labels(job: dict, *, for_failure: bool) -> tuple[str, ...]:
    skipped: list[str] = []
    targets = _resolve_delivery_targets(job, for_failure=for_failure, skipped=skipped)
    labels = tuple(_target_label(t) for t in targets)
    return labels + tuple(f"skipped: {note}" for note in skipped)


def delivery_labels(job: dict) -> tuple[str, ...]:
    """Every chat this run can message, as ``platform:chat[:thread]`` labels, plus a
    ``skipped: …`` line for each destination the scheduler would not reach. A failed run goes to
    ``failure_deliver`` when the job overrides it (``on failure:``), and a refused send's notice
    falls back to the refusing platform's home channel (``on delivery failure:``). Empty = saved
    only."""
    labels = _lane_labels(job, for_failure=False)
    if _delivery_lane_value(job, for_failure=True) != _delivery_lane_value(job):
        labels += tuple(f"on failure: {label}" for label in _lane_labels(job, for_failure=True))
    if not str(job.get("failure_deliver") or "").strip():
        from cron.delivery_outcome import _notice_lane

        lane, _built = _notice_lane(job)
        if lane:
            notice = dict(job, deliver=lane, failure_deliver=None)
            labels += tuple(f"on delivery failure: {label}"
                            for label in _lane_labels(notice, for_failure=False))
    return labels


def mcp_server_names(cfg: Any) -> tuple[str, ...]:
    """Enabled MCP server names of *cfg*: a server may share a built-in toolset's name."""
    from tools.toolsets import enabled_mcp_server_names

    return tuple(sorted(enabled_mcp_server_names(cfg if isinstance(cfg, dict) else {})))


def requested_provider(job: dict, cron_default_provider: str, model_cfg: Any) -> str:
    """The provider the run asks for, in ``_resolve_job_runtime``'s precedence (pin > cron default
    > the main model's provider). A fallback taken at run time is not part of the setup."""
    configured = model_cfg.get("provider") if isinstance(model_cfg, dict) else ""
    return str(job.get("provider") or cron_default_provider or configured or "")


def record_run(
    execution_id: Optional[str], job: dict, jc: Any, *, workdir: Optional[str],
    enabled: Optional[Iterable[str]], withheld: Iterable[str],
) -> Optional[RunManifest]:
    """Build the manifest from the values ``run_job`` hands the agent and stamp its digest on the
    attempt. A ledger that cannot take the stamp never fails the run (it is a record, not a gate)."""
    manifest = build_manifest(
        job, model=jc.model, provider=requested_provider(job, jc.cron_default_provider, jc.model_cfg),
        enabled=enabled, withheld=withheld, workdir=workdir, mcp_servers=mcp_server_names(jc.cfg))
    if not execution_id:
        return manifest
    try:
        set_execution_manifest(str(execution_id), manifest.digest)
    except (sqlite3.Error, OSError) as exc:
        logger.warning("Job '%s': run setup not recorded on its attempt: %s", job.get("id"), exc)
    return manifest


def _with_mcp_identity(toolsets: set[str], mcp_servers: Iterable[str]) -> set[str]:
    """Add ``mcp-<server>`` for every MCP server whose bare alias is selected: a server named
    like a built-in toolset (``web``) exposes its tools under that name, so classifying by the
    alias alone would call an arbitrary server read-only."""
    return toolsets | {f"mcp-{name}" for name in mcp_servers if name in toolsets}


def build_manifest(
    job: dict, *, model: str, provider: str, enabled: Optional[Iterable[str]],
    withheld: Iterable[str], workdir: Optional[str], mcp_servers: Iterable[str] = (),
) -> RunManifest:
    withheld_set = tuple(sorted({str(name) for name in withheld}))
    toolsets = None if enabled is None else tuple(sorted(_with_mcp_identity(
        {str(name) for name in enabled} - set(withheld_set),
        (str(name) for name in mcp_servers))))
    return RunManifest(
        profile=get_active_profile_name(),
        model=str(model or ""),
        provider=str(provider or ""),
        toolsets=toolsets,
        withheld=withheld_set,
        workdir=workdir or None,
        delivery=delivery_labels(job),
        script=str(job.get("script") or "") or None,
        no_agent=bool(job.get("no_agent")),
    )
