"""A sideload source is confined before anything opens it.

The path comes from an HTTP request body (``POST /api/local-models/sideload``), so it is a claim
about this machine made by whoever called the route, not a path the server chose. These are the
refusals that keep it inside the user's own directories, and the acceptance that keeps the feature
usable.
"""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from hermes_cli.local_runtime import sideload


@pytest.fixture
def home(tmp_path, monkeypatch):
    root = tmp_path / "home"
    root.mkdir()
    monkeypatch.setattr(sideload, "sideload_source_roots", lambda: [root])
    return root


def _model(path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"GGUF" + b"\x00" * 32)
    return path


def test_a_model_inside_the_allowed_root_resolves(home):
    model = _model(home / "Downloads" / "Llama-Q4_K_M.gguf")
    assert sideload.resolve_sideload_source(str(model)) == model.resolve()


def test_a_relative_path_is_refused(home):
    with pytest.raises(ValueError, match="absolute path"):
        sideload.resolve_sideload_source("Downloads/Llama-Q4_K_M.gguf")


def test_a_missing_file_is_refused(home):
    with pytest.raises(ValueError, match="exists"):
        sideload.resolve_sideload_source(str(home / "gone.gguf"))


def test_a_non_gguf_file_is_refused(home):
    other = home / "model.bin"
    other.write_bytes(b"nope")
    with pytest.raises(ValueError, match=r"Pick a \.gguf model file"):
        sideload.resolve_sideload_source(str(other))


def test_a_file_outside_the_allowed_roots_is_refused(home, tmp_path):
    outside = _model(tmp_path / "elsewhere" / "Llama-Q4_K_M.gguf")
    with pytest.raises(ValueError, match="must be inside"):
        sideload.resolve_sideload_source(str(outside))


def test_a_traversal_out_of_the_allowed_root_is_refused(home, tmp_path):
    outside = _model(tmp_path / "elsewhere" / "Llama-Q4_K_M.gguf")
    traversal = home / ".." / outside.parent.name / outside.name
    with pytest.raises(ValueError, match="must be inside"):
        sideload.resolve_sideload_source(str(traversal))


def test_a_symlink_that_leaves_the_allowed_root_is_refused(home, tmp_path):
    outside = _model(tmp_path / "elsewhere" / "secret.gguf")
    link = home / "innocent.gguf"
    os.symlink(outside, link)
    with pytest.raises(ValueError, match="must be inside"):
        sideload.resolve_sideload_source(str(link))


def test_a_nul_byte_is_refused(home):
    with pytest.raises(ValueError, match=r"Pick a \.gguf model file"):
        sideload.resolve_sideload_source(str(home / "a.gguf") + "\x00.png")


def test_an_empty_path_is_refused(home):
    with pytest.raises(ValueError, match=r"Pick a \.gguf model file"):
        sideload.resolve_sideload_source("")


def test_a_configured_extra_root_is_honoured(tmp_path, monkeypatch):
    extra = tmp_path / "external-drive"
    model = _model(extra / "Llama-Q4_K_M.gguf")
    monkeypatch.setattr(sideload, "_configured_source_roots", lambda: [extra])
    assert sideload.resolve_sideload_source(str(model)) == model.resolve()


def test_the_configured_roots_read_as_absolute_paths_only(monkeypatch):
    from hermes_cli import config

    monkeypatch.setattr(config, "read_raw_config_readonly",
                        lambda: {"local_models": {"sideload_roots": ["/srv/models", "relative/dir", 7, ""]}})
    assert sideload._configured_source_roots() == [Path("/srv/models")]


def test_an_unreadable_config_reads_as_no_extra_roots(monkeypatch):
    from hermes_cli import config

    def boom():
        raise RuntimeError("config is not loadable here")

    monkeypatch.setattr(config, "read_raw_config_readonly", boom)
    assert sideload._configured_source_roots() == []


def test_a_refusal_does_not_name_the_allowed_roots(home, tmp_path):
    outside = _model(tmp_path / "elsewhere" / "Llama-Q4_K_M.gguf")
    with pytest.raises(ValueError) as refused:
        sideload.resolve_sideload_source(str(outside))
    assert "must be inside" in str(refused.value)
    assert str(home) not in str(refused.value)


def test_a_root_that_cannot_resolve_is_skipped_not_fatal(home, tmp_path, monkeypatch):
    loop = tmp_path / "loop"
    os.symlink(loop, loop)
    monkeypatch.setattr(sideload, "sideload_source_roots", lambda: [home, loop])
    model = _model(home / "Downloads" / "Llama-Q4_K_M.gguf")
    assert sideload.resolve_sideload_source(str(model)) == model.resolve()
