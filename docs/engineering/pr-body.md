# Body PR

Body PR di repo ini mengikuti bentuk body PR teknium1 di `NousResearch/hermes-agent`. Urutannya
tetap; bagian yang dipakai menyesuaikan besar perubahan.

Template: `.github/PULL_REQUEST_TEMPLATE.md`. Gate: `scripts/ci/check_pr_body.py`. Poster:
`docs/skills/pr-poster/SKILL.md` (masuk lewat PR #100).

## Urutan bagian

Dua bagian wajib: `In plain words` di awal dan `Infographic` di akhir. Sisanya katalog: pakai yang
perlu, hapus yang tidak, dan yang dipakai harus muncul dalam urutan ini.

Angka frekuensi diambil dari 1.600 body PR teknium1.

| # | Bagian | Wajib | Frekuensi | Isi |
|---|---|---|---|---|
| 1 | `**In plain words:**` | ya | 97% | keadaan sebelum dan sesudah, untuk siapa, apa yang sengaja tidak berubah |
| 2 | `## Fixes #N / Part of #N` | tidak | kecil | nomor issue yang ditutup atau disinggung |
| 3 | `## Cause` | tidak | 49% | akar masalah yang tidak kelihatan dari diff, dan kenapa perbaikan ini |
| 4 | `## What changed` | tidak | 50% | satu baris per perubahan, path disebut di ujung barisnya |
| 5 | `## Before and after` | tidak | 21% | tabel keadaan sebelum vs sesudah; potret dua kolom `base` dan `this PR`, opsional, wajib kalau ada yang kelihatan berubah |
| 6 | `## Evidence / live repro` | tidak | 39% | keluaran perintah, potongan log, langkah reproduksi |
| 7 | `## Screenshots` | tidak | 8,8% | potret layar untuk perubahan yang terlihat |
| 8 | `## Tests` | tidak | 39% | apa yang dibuktikan tes, nama berkas tes sekali di kurung |
| 9 | `## Decision` | tidak | 34% | pilihan desain yang diambil dan alasannya |
| 10 | `## Review` | tidak | 21% | siapa yang perlu melihat, temuan yang sudah ditutup |
| 11 | `## Credit` | tidak | 16% | kerja orang lain yang dipakai, atau PR yang harus mendarat dulu |
| 12 | `## Not covered` | tidak | 73% | batas jujur: yang belum diuji, yang sengaja ditinggal |
| 13 | `## How it works` | tidak | 3,4% | alur perubahan kalau tidak kelihatan dari diff |
| 14 | `## Related` | tidak | 2,3% | PR, issue, atau dokumen lain yang berhubungan |
| 15 | `## Infographic` | ya | 97% | gambar poster sebagai lampiran, plus baris `digambar untuk head <sha-pendek>` |

Body yang cuma berisi `In plain words` dan `Infographic` sah: perubahan tiga baris tidak perlu
mengisi katalog.

## Bagian legacy

Blok `Legacy sections` di template menyebut bagian yang pernah ada dan tidak dipakai lagi, supaya
agent mengenalinya di PR lama. Gate tidak memeriksa blok itu, dan PR baru tidak memakainya.

- **Summary** — dipakai sampai Oktober 2026, 0 sejak itu.
- **Checklist** — 8 dari 1.600 body (0,5%), era template lama.

## Referensi bentuk

| PR | Yang diambil |
|---|---|
| https://github.com/NousResearch/hermes-agent/pull/181339 | urutan penuh dengan tabel nilai nyata di Before and after |
| https://github.com/NousResearch/hermes-agent/pull/181471 | Decision sebagai bagian sendiri sebelum Infographic |
| https://github.com/NousResearch/hermes-agent/pull/181460 | Screenshots sebagai bagian sendiri, potret keadaan sebelum dan sesudah |
| https://github.com/NousResearch/hermes-agent/pull/181438 | batas jujur di bagian Not covered |
| https://github.com/NousResearch/hermes-agent/pull/181436 | Cause yang menjelaskan akar masalah, bukan mengulang diff |
| https://github.com/NousResearch/hermes-agent/pull/181354 | satu paragraf siapa yang kena di dalam In plain words |
| https://github.com/NousResearch/hermes-agent/pull/181353 | potret keadaan `main` dan keadaan head |

## Bahasa dan panjang

- Judul bagian tetap Inggris seperti rujukannya. Isi tiap bagian Bahasa Indonesia penuh; yang tetap
  Inggris hanya path, perintah, SHA, dan nama check.
- Tiap bagian maksimal 2 baris prosa, satu kalimat satu ide. Lebih dari itu, ubah jadi daftar satu
  baris per poin.
- Total body di bawah 40 baris.

## Larangan

- `In plain words` atau `Infographic` hilang dari body.
- Bagian yang dipakai tapi hanya berisi "tidak dibuat", "TBD", atau "n/a".
- Tabel tanpa baris data, tabel berisi placeholder saja, atau tabel yang masih memakai baris contoh
  dari template. Tabel potret `base` / `this PR` dikecualikan: boleh kosong.
- Bagian yang urutannya tidak sesuai katalog.
- `Fixes #` tanpa nomor issue.
- Gambar tanpa baris `digambar untuk head <sha-pendek>`, atau baris itu menunjuk commit selain head
  PR-nya.
