# Aturan body PR dan gambar infografis

Berlaku untuk setiap agent yang membuka atau menyunting pull request di repo ini — Hermes, OpenCode,
Freebuff, atau agent lain. Baca sebelum kerja.

## Aturan

- Setiap PR dari akun `Abelion512` dan `belbelion` wajib memakai struktur body di
  `.github/PULL_REQUEST_TEMPLATE.md`. Body yang tidak mengikuti urutan bagian dianggap belum siap
  merge.
- Urutan bagiannya: **In plain words**, **What changed**, **Before and after**, **Cause**, **Tests**,
  **Limits**, **Decision**, **Infographic**. Wajib ada di setiap PR: **In plain words** dan
  **Infographic**. Enam sisanya dipakai sesuai besar perubahan, tapi yang dipakai harus terisi.
  Tidak menambah bagian, tidak menukar urutan.
- Judul bagian tetap Inggris seperti rujukannya. Isi tiap bagian Bahasa Indonesia penuh; yang tetap
  Inggris hanya path, perintah, SHA, dan nama check.
- Body ringkas: tiap bagian maksimal 2 baris prosa, satu kalimat satu ide, ubah jadi daftar satu baris
  per poin kalau lebih panjang. Total body di bawah 40 baris.
- Bagian wajib yang kosong, atau tabel yang isinya masih baris contoh template, membuat body dianggap
  belum siap.

## Referensi bentuk

Bentuk body-nya disalin dari body PR teknium1 di `NousResearch/hermes-agent`:

- https://github.com/NousResearch/hermes-agent/pull/181339
- https://github.com/NousResearch/hermes-agent/pull/181471
- https://github.com/NousResearch/hermes-agent/pull/181460
- https://github.com/NousResearch/hermes-agent/pull/181438
- https://github.com/NousResearch/hermes-agent/pull/181436
- https://github.com/NousResearch/hermes-agent/pull/181354
- https://github.com/NousResearch/hermes-agent/pull/181353

## Poster dan infografis

Ikuti `docs/skills/pr-poster/SKILL.md` (masuk lewat PR #100). Aturan panjang dan angka hasil ukurnya
ada di `docs/engineering/pr-body-standard.md` dan `docs/engineering/pr-infographic-reference.md`.

## Gate

`scripts/ci/check_pr_body.py` membaca template dan menolak body yang kehilangan bagian wajib, bagian
kosong, tabel tanpa baris data, gambar yang tidak ada, dan baris `digambar untuk head` yang menunjuk
commit selain head.
