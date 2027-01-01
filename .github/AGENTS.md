# Aturan body PR dan gambar infografis

Berlaku untuk setiap agent yang membuka atau menyunting pull request di repo ini. Baca sebelum kerja.

- Body PR memakai urutan bagian yang disalin dari body PR rujukan, panjangnya dari body PR #84 (disalin
  utuh di `docs/engineering/pr-infographic-reference.md`): **Singkatnya**, **Yang berubah**,
  **Sebelum dan sesudah**, **Kredit dan kerja terkait**, **Yang tidak tercakup**, **Tes**,
  **Infografis**. Tidak menambah bagian, tidak membuang bagian, tidak menukar urutan.
- Teks body Bahasa Indonesia penuh. Yang tetap Inggris hanya path, perintah, SHA, nama check.
- Body ringkas: tiap bagian maksimal 2 baris prosa, satu kalimat satu ide, ubah jadi daftar satu baris
  per poin kalau lebih panjang. Total body di bawah 40 baris.
- Gambar infografis wajib ada di setiap body, hasil `scripts/ci/pr_infographic.py`, teksnya Bahasa
  Indonesia, diunggah ke body dan tidak pernah di-commit.
- Gambar tidak memuat verdict sama sekali: tidak ada badge, tidak ada skor, tidak ada nilai ketiga.
  Verdict hanya ada di komentar Stronsium di thread PR, jadi gambar tidak menghitungnya sendiri.
- Urutan gambar: SHA pendek head PR di pojok kanan atas, judul satu baris di kiri atas, panel
  sebelum/sesudah, meter risiko tiga kotak (rendah/sedang/tinggi, yang aktif terisi penuh), satu baris
  bukti angka. Nama repo tidak diulang di gambar, dan SHA tidak diulang di kaki.
- Dilarang di dalam gambar: judul raksasa, label huruf besar semua, daftar poin kalimat. Penjelasan
  kalimat masuk body bagian **Yang berubah**. Dampak dibaca dari meter, jadi tidak ada baris
  "Dampaknya rendah ..." di gambar.
- Panel sebelum/sesudah berisi keadaan nyata: potongan layar asli untuk PR yang punya permukaan, atau
  nilai yang benar-benar berubah (mis. `NousResearch/hermes-agent` menjadi `origin checkout`) untuk PR
  yang tidak punya layar. Tidak pernah gambar ulang, mock, atau kotak kosong bertanda silang.

Angka hasil ukur, gambar rujukan, dan padanan tiap bagian ada di
`docs/engineering/pr-infographic-reference.md`. Aturan panjangnya di
`docs/engineering/pr-body-standard.md`.
