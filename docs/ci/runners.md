# Runners

Every job in this fork runs on a GitHub-hosted runner: `ubuntu-24.04`
(`ubuntu-24.04-arm` for native arm64), `windows-latest`, `macos-latest`. There is
no Blacksmith app installed here, so a `blacksmith-*` label has no runner behind
it and a job asking for one would queue forever.

The Windows and macOS jobs stay in the workflow files, because a reconcile with
upstream should not have to re-add them. They wait behind the `non_linux_lanes`
workflow input, which defaults to false, so a pull request, a push and an
ordinary dispatch never run them. Turning them on is one dispatch input away.

`tests-os.yml` and `bootstrap-installer.yml` carry the same switch.
