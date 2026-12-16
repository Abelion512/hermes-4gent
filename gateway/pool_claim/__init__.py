"""Warm slots: http authenticates and persists a claim; apply activates it without a restart."""

from gateway.pool_claim.apply import apply_claim

__all__ = ["apply_claim"]
