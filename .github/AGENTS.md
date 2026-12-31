# Aturan body PR dan gambar infografis

Berlaku untuk setiap agent yang membuka atau menyunting pull request di repo ini. Baca sebelum kerja.

- Body PR memakai urutan bagian yang disalin dari body PR rujukan: **Singkatnya**, **Yang berubah**,
  **Sebelum dan sesudah**, **Kredit dan kerja terkait**, **Yang tidak tercakup**, **Tes**,
  **Infografis**. Tidak menambah bagian, tidak membuang bagian, tidak menukar urutan.
- Teks body Bahasa Indonesia penuh. Yang tetap Inggris hanya path, perintah, SHA, nama check.
- Gambar infografis wajib ada di setiap body, hasil `scripts/ci/pr_infographic.py`, teksnya Bahasa
  Indonesia, diunggah ke body dan tidak pernah di-commit.
- Verdict di gambar hanya **MERGE** atau **JANGAN MERGE**, plus skor 0-5. Tidak ada nilai ketiga.
- Dilarang di dalam gambar: judul raksasa, label huruf besar semua, meter risiko, daftar poin
  kalimat. Penjelasan kalimat masuk body bagian **Yang berubah**.
- Panel sebelum/sesudah berisi keadaan nyata: potongan layar asli untuk PR yang punya permukaan, atau
  nilai yang benar-benar berubah (mis. `NousResearch/hermes-agent` menjadi `origin checkout`) untuk PR
  yang tidak punya layar. Tidak pernah gambar ulang, mock, atau kotak kosong bertanda silang.

Angka hasil ukur, gambar rujukan, dan padanan tiap bagian ada di
`docs/engineering/pr-infographic-reference.md`. Aturan panjangnya di
`docs/engineering/pr-body-standard.md`.
