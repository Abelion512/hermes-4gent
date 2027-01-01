<!--
  Body standar. Dua bagian wajib: paragraf "In plain words" di awal, dan gambar di "Infographic" di
  akhir. Semua bagian lain opsional: pakai yang perlu untuk perubahan ini, dan bagian yang dipakai
  harus terisi.

  Urutan di bawah ini urutan tetap. Bagian yang tidak dipakai dihapus, bukan dikosongkan. Judul bagian
  tetap Inggris; isi tiap bagian Bahasa Indonesia penuh, kecuali path, perintah, SHA, dan nama check.

  Daftar ini katalog lengkap dari body PR rujukan, jadi agent tahu bagian mana yang tersedia dan di
  mana letaknya. Frekuensi pemakaian tiap bagian dan contohnya ada di docs/engineering/pr-body.md.
-->

**In plain words:** Apa yang pembaca lihat sebelum dan sesudah perubahan ini, untuk siapa, dan apa
yang sengaja tidak berubah. Bahasa biasa: apa yang berubah buat orang yang memakainya, bukan nama
fungsi.

## Fixes #N / Part of #N

- Nomor issue yang ditutup atau disinggung PR ini. Hapus bagian ini kalau tidak ada issue-nya.

## Cause

- Akar masalah yang tidak kelihatan dari diff: apa yang salah buat pemakainya, dan kenapa perbaikan
  yang ini yang dipilih.

## What changed

- Satu baris per perubahan, dalam bahasa biasa: apa yang sekarang berbeda buat orang yang memakai.
  Nama berkas boleh disebut di ujung baris sebagai rujukan, bukan sebagai isi kalimatnya.

## Before and after

| Bagian | base | this PR |
|---|---|---|
| nama berkas, komponen, selector, atau perintah | nilai sebelum | nilai sesudah |

Potret keadaan sebelum dan sesudah, opsional: wajib diisi kalau perubahan ini kelihatan (UI, template,
halaman, keluaran terminal). Kalau tidak ada yang kelihatan, tulis `tidak ada` beserta satu alasan
singkat.

| base | this PR |
|---|---|
| potret keadaan sebelum | potret keadaan sesudah |

## Evidence / live repro

- Bukti dari sistem yang benar-benar dijalankan: keluaran perintah, potongan log, atau langkah
  reproduksi yang bisa diulang pembaca.

## Screenshots

- Potret layar untuk perubahan yang terlihat. Kalau tidak ada yang bisa dipotret, tulis `tidak ada`
  beserta alasannya.

## Tests

- Apa yang dibuktikan tes ini, dalam bahasa biasa. Nama berkas tes boleh disebut sekali di kurung.
  Jangan menulis nama fungsi tesnya sebagai penjelas.

## Decision

- Pilihan desain yang diambil di PR ini dan alasannya, satu baris per keputusan, bahasa biasa.

## Review

- Catatan review yang relevan: siapa yang perlu melihat, temuan yang sudah ditutup dan bagaimana.

## Credit

- Kerja orang lain yang dipakai di PR ini, atau PR lain yang harus mendarat lebih dulu.

## Not covered

- Batas yang jujur: apa yang tidak dijalankan, apa yang tidak diubah, apa yang bergantung pada hal
  lain.

## How it works

- Alur perubahan ini dalam beberapa baris, kalau tidak kelihatan dari diff.

## Related

- PR, issue, atau dokumen lain yang berhubungan dengan perubahan ini.

## Infographic

One image following `docs/skills/pr-poster/SKILL.md`, linked from its committed file under
`docs/pr-evidence/<PR>/`. Under it, one line: `digambar untuk head <sha-pendek>`.

## Legacy sections (jangan dipakai)

Bagian di bawah ini pernah ada di template lama. Jangan dipakai untuk PR baru; ditulis di sini hanya
supaya agent tahu asalnya kalau menemukannya di PR lama. Gate tidak memeriksa blok ini.

- **Summary** — dipakai sampai Oktober 2026, 0 sejak itu.
- **Checklist** — 8 dari 1.600 body (0,5%), era template lama.
