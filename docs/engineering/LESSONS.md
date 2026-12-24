# Lessons

Append-only. One entry per mistake that reached `main`. Read this before you start work.

Format: date, the agent that got it wrong (Hermes / OpenCode / Instinct), what happened, the cost
we can measure, and the guard that stops it now. If there is no guard yet, the entry says
"no guard yet". That line is the next job, not a footnote.

A mistake that happens twice becomes a test, not another paragraph.

Entries are append-only, including their mistakes. Nothing is rewritten: a later entry adds to the
record, and the one edit allowed is a factual correction, written as a dated **Correction** line
inside the entry it corrects so the wrong version stays visible. A lessons log that quietly changes
its own history is worth less than no log, because every agent trusts it.

## 2026-12-24 — Instinct — main's tree was set to upstream instead of merged

**What happened.** `main`'s tree was replaced with upstream's tree instead of merging upstream into
it (#512 "set main's tree to upstream/main", the #551 and #563 "Upstream:main" merges, #540
"reconcile: upstream + lapisan patch fork"). A merge resolved as *take upstream's tree* deletes the
fork's files without leaving a deletion commit, so `git log -- <path>` shows nothing and the loss is
invisible in review. #527 and #529 were earlier restores of the same damage.

**Cost, measured 2026-12-24 over all 587 PRs.** 268 of the 441 merged PRs have a merge commit that
is not in `main`'s history, and 102 of those add files `main` does not have at all. Work merged in
December and believed present was gone: gateway resume recovery (#465), the PTY frame coalescer
(#136), the voice-engine picker (#85), phone boot priority (#192), the reasoning-payload and
reasoning-on-demand work (#184, #196), `osv-scanner.toml` (#487/#504/#509), the config redaction
test (#170), the upstream patch index test (#473). #598 restores 41 of those files.

**Guard.** `tests/ci/test_fork_owned_paths.py` with `scripts/ci/fork_owned_paths.json` (#598) fails
when a listed fork-owned path disappears, and `tests/ci/test_upstream_main_anchors.py` with
`scripts/ci/upstream_main_anchors.json` fails when a recorded upstream commit stops being an
ancestor of `HEAD`. Both are tripwires, not proof: a tree swap that keeps every listed path would
still pass.

## 2026-12-24 — Instinct — commits landed under the agent's own identity

**What happened.** The sandbox's `/etc/gitconfig` carried the agent's identity, so commits and
patches left the machine authored as the agent rather than as Abelion512. The identity gate in CI
did not reject that: it allowed the agent identity through a rank alias, so the wrong author was
accepted instead of blocked.

**Cost.** One PR (#173) had to be squashed, re-authored as `Abelion512 <agen.salva@gmail.com>` and
force-pushed after he called the commit "ngawur". The restore commit for #598 had to be re-authored
before it could be pushed at all.

**Guard.** #592, merged 2026-12-24 10:21 WIB (merge commit `08536f4fc19c`): "deny the platform's own
identity instead of aliasing it". The `.github/workflows/commit-identity.yml` job "Commit author and
committer" judges every commit's author and committer through `scripts/ci/upstream_identity.py`,
which reads `scripts/ci/commit_author_ranks.json`. The platform identity now sits in that file's
`denied_identities` instead of in `rank3_aliases`, which is where it used to be mapped to
Abelion512. The file records the incident itself: "it was an alias here until 2026-12-24, which is
how two commits written as `Instinct Agent <agent@instinct.com>` passed this gate."

**Correction, 2026-12-24.** This entry first said "No guard on `main` yet; #592 is open and not
merged." That was wrong: #592 had merged at 10:21 WIB that morning, before this entry was written.
The guard exists; the entry was the stale part. Kept here instead of deleted, per the rule above.

## 2026-12-24 - Menandai tiga berkas tidak menyelesaikan lane yang merah

**Apa yang terjadi.** Lane Python merah karena tes yang meng-assert budget wall-clock di
runner 4 vCPU. Tiga berkas yang gagal ditandai `pytest.mark.timing` dan PR #595 di-merge
dengan anggapan itu selesai. Hasilnya: 38 check, 6 merah - 4 di antaranya shard Python yang
masih membawa tes budget di berkas lain, plus satu tes yang mengasumsikan checkout CI punya
`HEAD~1`. Gejalanya sama, sumbernya beda: menandai yang terlihat gagal bukan menyapu kelasnya.

**Biaya terukur.** Satu PR merge merah (5 shard + gate required-checks), dan lane merah main
berlanjut sampai sapuan berikutnya. Sapuan yang seharusnya sekali jalan akhirnya dikerjakan
dua kali: 3 berkas, lalu 115 berkas / 145 tes.

**Guard.** Sapuan AST, bukan tambal per-gejala. Satu kali jalan mengklasifikasi setiap assert
durasi di `tests/**`: mana yang membandingkan durasi terukur dengan angka (masuk lane timing),
mana yang cuma wait longgar atau aritmetika nilai internal (bukan budget). Angka "diperiksa /
benar-benar budget / mirip tapi bukan" dicatat di badan PR, supaya cakupannya bisa diperiksa
dan tidak ada yang tertinggal diam-diam.

## 2026-12-24 — Instinct — the required check counted `main`'s own reds as the PR's failure

**What happened.** `All required checks pass (v2)` judged every job the classifier selected, and
the classifier selects `python` for almost any file. Once `main` went red on 2026-12-20 (four
Python shards, Python lints), every PR that touched Python ran the full six-shard suite and failed
on tests it never touched. #618 fixed four ruff errors in one test file and was blocked by four
shards it does not appear in. A required check that is red before the PR exists carries no
information, and "CI is red" stopped being a signal anyone could act on: 5 of the last 20 PR runs
were red only for inherited reasons.

**Cost, measured.** Every Python PR paid a full six-shard run to learn nothing, and each red had
to be classified by hand against `main` before anyone could merge. Two days of merges were
serialized behind an aggregate check whose red meant "main is red", not "this PR is broken".

**Guard.** `scripts/ci/required_results.py --inherited-baseline`, wired into `ci.yaml` for
`pull_request` runs only: a required job is excused when every failing check run it produced is
also failing in one of the last three completed push or nightly runs of this workflow on
`main`, and a job that adds any failing check run none of them has still fails, by name. `ci.yaml` also gains a nightly full
run on `main` (`0 19 * * *`), which re-measures every lane daily and is the baseline the next PRs
are compared with. Fail-closed everywhere: an unreadable baseline, no completed run on `main`, an
unattributable or cancelled job, and any classification error keep the strict verdict.
`tests/ci/test_required_results.py` covers the excuse, the new failure, the unattributable job and
every fail-closed path. Known limit, stated in the PR: the granularity is the check run, so a new
failure inside a shard that is already red on `main` is invisible to it, the nightly run is the
net under that.
