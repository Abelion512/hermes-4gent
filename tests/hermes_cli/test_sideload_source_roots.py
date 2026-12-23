"""A sideloaded model file must live in a root the user controls.

``POST /api/local-models/sideload`` is handed a path on the request's word and then links that file
into the managed models dir, so the path is settled before anything opens it: absolute, existing, a
``.gguf`` file and, after symlinks resolve, inside the user's own directories. An external drive is
opted in with ``local_models.sideload_roots``; nothing else is.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from hermes_cli.local_runtime import sideload


@pytest.fixture
def roots(tmp_path, monkeypatch):
    """Two directories the user controls: a home-like root and an opted-in extra root."""
    home = tmp_path / "home"
    extra = tmp_path / "external-drive"
    outside = tmp_path / "somewhere-else"
    for folder in (home, extra, outside):
        folder.mkdir()
    monkeypatch.setattr(sideload, "sideload_source_roots", lambda: [home, extra])
    return {"home": home, "extra": extra, "outside": outside}


def _model(folder: Path, name: str = "m.gguf") -> Path:
    path = folder / name
    path.write_bytes(b"GGUF")
    return path


def test_a_model_inside_a_root_is_accepted(roots):
    path = _model(roots["home"])
    assert sideload.resolve_sideload_source(str(path)) == path.resolve()


def test_an_opted_in_extra_root_is_accepted(roots):
    path = _model(roots["extra"])
    assert sideload.resolve_sideload_source(str(path)) == path.resolve()


def test_a_model_outside_every_root_is_refused(roots):
    path = _model(roots["outside"])

    with pytest.raises(ValueError) as refused:
        sideload.resolve_sideload_source(str(path))

    assert "must be inside your home folder" in str(refused.value)
    # The answer names no root: an absolute path carries the user's name and this machine's layout.
    assert str(roots["home"]) not in str(refused.value)
    assert str(roots["outside"]) not in str(refused.value)


def test_a_symlink_inside_a_root_cannot_reach_outside_it(roots):
    target = _model(roots["outside"], "escaped.gguf")
    link = roots["home"] / "innocent.gguf"
    link.symlink_to(target)

    with pytest.raises(ValueError) as refused:
        sideload.resolve_sideload_source(str(link))

    assert "must be inside your home folder" in str(refused.value)


def test_a_symlink_to_a_model_inside_the_roots_is_accepted(roots):
    target = _model(roots["extra"], "real.gguf")
    link = roots["home"] / "link.gguf"
    link.symlink_to(target)

    assert sideload.resolve_sideload_source(str(link)) == target.resolve()


@pytest.mark.parametrize("raw", ["", "   ", "m.gguf", "./m.gguf", "/nope/does-not-exist.gguf"])
def test_a_path_that_is_not_an_absolute_existing_file_is_refused(raw, roots):
    with pytest.raises(ValueError):
        sideload.resolve_sideload_source(raw)


def test_a_non_gguf_file_inside_a_root_is_refused(roots):
    path = roots["home"] / "notes.txt"
    path.write_text("hi", encoding="utf-8")

    with pytest.raises(ValueError):
        sideload.resolve_sideload_source(str(path))


@pytest.fixture
def client(tmp_path, monkeypatch, roots):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path / ".hermes"))
    from hermes_cli import web_server
    from hermes_cli.local_runtime import catalog

    monkeypatch.setattr(catalog, "refresh_catalog_soon", lambda: None)
    test_client = TestClient(web_server.app)
    test_client.headers[web_server._SESSION_HEADER_NAME] = web_server._SESSION_TOKEN
    return test_client


def test_the_route_refuses_a_model_outside_the_roots(client, roots):
    path = _model(roots["outside"])

    response = client.post("/api/local-models/sideload", json={"path": str(path)})

    assert response.status_code == 422
    assert "must be inside your home folder" in response.json()["detail"]
    assert str(roots["home"]) not in response.json()["detail"]


def test_a_malformed_config_reads_as_no_extra_roots(monkeypatch):
    """A broken config.yaml raises the YAML library's error, which is not a ValueError."""
    from hermes_cli.local_runtime import sideload

    class _Broken:
        def __init__(self):
            raise RuntimeError("scanner error: mapping values are not allowed here")

    monkeypatch.setattr("hermes_cli.config.read_raw_config_readonly", lambda: _Broken())
    assert sideload._configured_source_roots() == []


def test_a_host_without_a_home_still_offers_its_other_roots(monkeypatch):
    """HOME/USERPROFILE unset raises RuntimeError from Path.home(); the request must still work."""
    from hermes_cli.local_runtime import sideload

    def no_home():
        raise RuntimeError("Could not determine home directory")

    monkeypatch.setattr(sideload.Path, "home", staticmethod(no_home))
    roots = sideload.sideload_source_roots()
    # Whatever it can name is fine; what must not happen is the RuntimeError escaping as a 500.
    assert all(isinstance(root, Path) for root in roots)
    assert isinstance(roots, list)


def test_a_tilde_path_on_a_host_without_a_home_is_refused_as_a_path(monkeypatch):
    """expanduser() raises RuntimeError with no HOME/USERPROFILE; the route must answer 422, not 500."""
    from hermes_cli.local_runtime import sideload

    def no_home(self, *args, **kwargs):
        raise RuntimeError("Could not determine home directory")

    monkeypatch.setattr(sideload.Path, "expanduser", no_home)
    with pytest.raises(ValueError) as refused:
        sideload.resolve_sideload_source("~/models/m.gguf")
    assert "by absolute path" in str(refused.value)


def test_a_root_whose_resolve_raises_value_error_is_skipped(monkeypatch, tmp_path):
    """A malformed root path can raise ValueError from resolve(); it must not escape as a 500."""
    from hermes_cli.local_runtime import sideload

    broken = tmp_path / "broken-root"
    monkeypatch.setattr(sideload, "sideload_source_roots", lambda: [broken])

    def bad_resolve(self, *args, **kwargs):
        raise ValueError("embedded null byte")

    monkeypatch.setattr(sideload.Path, "resolve", bad_resolve)
    assert sideload.resolved_source_roots() == []


def test_a_configured_root_with_a_tilde_on_a_host_without_a_home_is_skipped(monkeypatch):
    """A configured ``~`` root cannot expand with no HOME/USERPROFILE; the entry is skipped."""
    from hermes_cli.local_runtime import sideload

    monkeypatch.setattr("hermes_cli.config.read_raw_config_readonly",
                        lambda: {"local_models": {"sideload_roots": ["~/models"]}})

    def no_home(self, *args, **kwargs):
        raise RuntimeError("Could not determine home directory")

    monkeypatch.setattr(sideload.Path, "expanduser", no_home)
    assert sideload._configured_source_roots() == []
