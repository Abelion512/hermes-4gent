"""The rebuilt-restart bound's bookkeeping: why the chain moved, and what it cost.

The bound ends a turn that kept re-activating the fallback chain (``agent/turn_iteration_prep``),
and it reports that turn under the provider reason that drove the chain. Two facts have to travel
from the activation to the finalizer for that to be true, and both live here so the modules that
call them stay within their line budgets:

* why the chain moved - ``record_fallback_reason``, called from every fallback activation, not
  only the Nous cooldown path that sets it on the retry state;
* how many failed requests it cost - ``stamp_bound_failure_attempts``, which reads the count the
  bound recorded, stamps it on this turn's result only, and clears it so a later turn that fails
  for another reason cannot inherit it.
"""

from __future__ import annotations

from typing import Any, Optional


def record_fallback_reason(agent: Any, reason: Any, activated: bool) -> bool:
    """Keep ``reason`` on the agent when the chain really moved; return ``activated`` unchanged."""
    if activated:
        agent._last_fallback_reason = str(getattr(reason, "value", reason) or "")
    return activated


def stamp_bound_failure_attempts(agent: Any, result: dict, turn_exit_reason: Optional[str]) -> None:
    """Stamp this turn's bound attempts on ``result``, then clear them.

    Only a turn that ended under the bound's own reason is stamped: the count on the agent is not
    evidence that this turn hit the bound, because an agent outlives its turns.
    """
    bound_reason = str(getattr(agent, "_rebuilt_restart_bound_reason", "") or "")
    if not bound_reason or bound_reason != str(turn_exit_reason):
        return
    attempts = getattr(agent, "_rebuilt_restart_failure_attempts", None)
    if isinstance(attempts, int) and not isinstance(attempts, bool) and attempts > 0:
        result["failure_attempts"] = attempts
    agent._rebuilt_restart_bound_reason = ""
    agent._rebuilt_restart_failure_attempts = None
