# Body PR

Body PR di repo ini mengikuti bentuk body PR teknium1 di `NousResearch/hermes-agent`. Urutannya
tetap; isi tiap bagian menyesuaikan besar perubahan.

Template: `.github/PULL_REQUEST_TEMPLATE.md`. Gate: `scripts/ci/check_pr_body.py`. Poster:
`docs/skills/pr-poster/SKILL.md` (masuk lewat PR #100).

## Urutan bagian

| # | Bagian | Wajib | Isi |
|---|---|---|---|
| 1 | `**In plain words:**` | ya | keadaan sebelum dan sesudah, untuk siapa, apa yang sengaja tidak berubah |
| 2 | `## What changed` | tidak | satu baris per perubahan, path disebut di ujung barisnya |
| 3 | `## Before and after` | tidak | tabel keadaan sebelum vs sesudah; potret dua kolom `base` dan `this PR`, opsional, wajib kalau ada yang kelihatan berubah |
| 4 | `## Cause` | tidak | akar masalah yang tidak kelihatan dari diff, dan kenapa perbaikan ini yang dipilih |
| 5 | `## Tests` | tidak | apa yang dibuktikan tes, nama berkas tes sekali di kurung, head yang diuji |
| 6 | `## Limits` | tidak | batas jujur: yang belum diuji, yang sengaja ditinggal, yang bergantung pada hal lain |
| 7 | `## Decision` | tidak | pilihan desain yang diambil di PR ini dan alasannya |
| 8 | `## Infographic` | ya | gambar poster sebagai lampiran, plus baris `digambar untuk head <sha-pendek>` |

Enam bagian tengah dipakai sesuai besar perubahan. Bagian yang dipakai harus terisi; bagian yang
tidak dipakai dihilangkan, bukan dikosongkan.

## Referensi bentuk

| PR | Yang diambil |
|---|---|
| https://github.com/NousResearch/hermes-agent/pull/181339 | urutan penuh: In plain words, What changed, Before and after berisi tabel nilai nyata, Cause, Tests, Limits, Infographic |
| https://github.com/NousResearch/hermes-agent/pull/181471 | Decision sebagai bagian sendiri, sebelum Infographic |
| https://github.com/NousResearch/hermes-agent/pull/181460 | Before and after memuat potret keadaan sebelum dan sesudah untuk perubahan yang punya layar |
| https://github.com/NousResearch/hermes-agent/pull/181438 | batas jujur di bagian Not covered |
| https://github.com/NousResearch/hermes-agent/pull/181436 | Cause yang menjelaskan akar masalah, bukan mengulang diff |
| https://github.com/NousResearch/hermes-agent/pull/181354 | satu paragraf siapa yang kena di dalam In plain words |
| https://github.com/NousResearch/hermes-agent/pull/181353 | potret keadaan `main` dan keadaan head untuk perubahan yang punya permukaan |

## Bahasa dan panjang

- Judul bagian tetap Inggris seperti rujukannya. Isi tiap bagian Bahasa Indonesia penuh; yang tetap
  Inggris hanya path, perintah, SHA, dan nama check.
- Tiap bagian maksimal 2 baris prosa, satu kalimat satu ide. Lebih dari itu, ubah jadi daftar satu
  baris per poin.
- Total body di bawah 40 baris.

## Larangan

- Bagian wajib yang kosong: `In plain words` dan `Infographic` harus ada di setiap PR.
- Bagian yang dipakai tapi hanya berisi "tidak dibuat", "TBD", atau "n/a".
- Tabel tanpa baris data, tabel berisi placeholder saja, atau tabel yang masih memakai baris contoh
  dari template.
- `Fixes #` tanpa nomor issue. Kalau tidak ada issue-nya, bagian itu tidak ditulis.
- Gambar tanpa baris `digambar untuk head <sha-pendek>`, atau baris itu menunjuk commit selain head
  PR-nya.
