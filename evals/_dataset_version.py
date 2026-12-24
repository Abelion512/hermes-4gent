"""Dataset identity and criteria-drift guards for eval result sets.

A manifest records which criteria produced a run. Two result sets with the
same ``dataset_id`` and criteria hash are comparable; a criteria hash change
is a different measurement, not a number to average.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import hermes_yaml as yaml

SCHEMA_VERSION = 1


class DatasetVersionError(ValueError):
    """Raised when datasets cannot be treated as comparable."""


def criteria_hash(text: str) -> str:
    """Hash criteria text after whitespace normalization.

    Line wrapping and key order do not change the hash; wording does.
    """
    normalized = " ".join((text or "").split())
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _require(mapping: dict, key: str, where: str) -> Any:
    value = mapping.get(key)
    if value is None or (isinstance(value, str) and not value.strip()):
        raise DatasetVersionError(f"{where}: missing required key '{key}'")
    return value


def load_manifest(path: str | Path) -> dict:
    """Load and validate a dataset manifest.

    The stored criteria hash must match ``criteria.text``; a manifest whose
    hash is stale is rejected rather than silently compared.
    """
    manifest_path = Path(path)
    try:
        raw = manifest_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise DatasetVersionError(
            f"cannot read dataset manifest {manifest_path}: {exc}"
        ) from exc
    try:
        data = yaml.safe_load(raw)
    except Exception as exc:  # ruamel.YAML errors are the useful part of the message
        raise DatasetVersionError(f"{manifest_path}: invalid YAML: {exc}") from exc
    if not isinstance(data, dict):
        raise DatasetVersionError(f"{manifest_path}: manifest must be a YAML mapping")

    if data.get("schema_version") != SCHEMA_VERSION:
        raise DatasetVersionError(
            f"{manifest_path}: unsupported schema_version "
            f"{data.get('schema_version')!r}; expected {SCHEMA_VERSION}"
        )
    dataset_id = _require(data, "dataset_id", str(manifest_path))
    version = _require(data, "version", str(manifest_path))
    if not isinstance(dataset_id, str) or not dataset_id.strip():
        raise DatasetVersionError(
            f"{manifest_path}: dataset_id must be a non-empty string"
        )
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise DatasetVersionError(
            f"{manifest_path}: version must be a positive integer"
        )

    criteria = _require(data, "criteria", str(manifest_path))
    if not isinstance(criteria, dict):
        raise DatasetVersionError(f"{manifest_path}: criteria must be a mapping")
    criteria_id = _require(criteria, "id", f"{manifest_path}:criteria")
    if not isinstance(criteria_id, str) or not criteria_id.strip():
        raise DatasetVersionError(
            f"{manifest_path}: criteria.id must be a non-empty string"
        )
    text = criteria.get("text")
    if not isinstance(text, str) or not text.strip():
        raise DatasetVersionError(
            f"{manifest_path}: criteria.text is required so the hash can be verified"
        )
    stored_hash = criteria.get("hash")
    if not isinstance(stored_hash, str) or not stored_hash.strip():
        raise DatasetVersionError(
            f"{manifest_path}: criteria.hash is required; without it criteria drift "
            "cannot be detected"
        )
    computed = criteria_hash(text)
    if stored_hash != computed:
        raise DatasetVersionError(
            f"{manifest_path}: criteria.hash does not match criteria.text "
            f"(stored {stored_hash[:12]}..., computed {computed[:12]}...); refresh the manifest"
        )

    for key in ("created_at", "commit"):
        _require(data, key, str(manifest_path))
    cases = data.get("cases")
    if cases is not None and (
        not isinstance(cases, int) or isinstance(cases, bool) or cases < 0
    ):
        raise DatasetVersionError(
            f"{manifest_path}: cases must be a non-negative integer"
        )
    return data


def assert_comparable(
    first: dict, second: dict, *, allow_version_bump: bool = False
) -> None:
    """Raise :class:`DatasetVersionError` unless the datasets are comparable.

    ``allow_version_bump=True`` permits a version increase when the criteria
    hash matches; the caller must label the comparison across versions.
    """
    if first.get("dataset_id") != second.get("dataset_id"):
        raise DatasetVersionError(
            f"dataset_id differs: {first.get('dataset_id')!r} vs {second.get('dataset_id')!r}"
        )
    first_hash = (first.get("criteria") or {}).get("hash")
    second_hash = (second.get("criteria") or {}).get("hash")
    if first_hash != second_hash:
        raise DatasetVersionError(
            f"criteria hash differs for {first.get('dataset_id')!r}: "
            f"{first_hash} vs {second_hash}; results are not comparable"
        )
    if first.get("version") != second.get("version") and not allow_version_bump:
        raise DatasetVersionError(
            f"version differs: {first.get('version')} vs {second.get('version')} "
            "(same criteria; pass allow_version_bump=True to label the comparison)"
        )


def record_run(records: Any, manifest: dict, path: str | Path) -> dict:
    """Write a result file carrying dataset identity next to the records."""
    payload = {
        "dataset_id": manifest["dataset_id"],
        "version": manifest["version"],
        "criteria_hash": manifest["criteria"]["hash"],
        "commit": manifest["commit"],
        "records": records,
    }
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(
        json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return payload
