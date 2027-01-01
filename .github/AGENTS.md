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
- Urutan gambar: pita judul yang menyatakan masalahnya (bukan judul PR), pita akibat satu baris,
  grid panel (baris atas `sebelum` dan `sesudah`, baris bawah dua fakta dari diff), bilah keterangan di
  bawah tiap panel, lalu kaki berisi `PR #nomor` dan SHA pendek head.
- Tiap panel membawa potret nyata untuk PR yang punya permukaan, atau satu fakta pendek dari diff
  untuk PR tes, CI, dokumen, dan backend. Panel tanpa keduanya ditolak generator: tidak ada ikon
  hiasan, tidak ada kotak kosong bertanda silang, tidak ada gambar ulang.
- Dilarang di dalam gambar: meter risiko, skor, badge, verdict, judul raksasa, daftar poin kalimat,
  dan ruang kosong yang menganggur. Dampak dibaca dari pita akibat, bukan dari meter.
- Tinggi kanvas mengikuti isi. Kalau isinya sedikit, lembarnya ikut pendek, bukan separuh kosong.

Angka hasil ukur, gambar rujukan, dan padanan tiap bagian ada di
`docs/engineering/pr-infographic-reference.md`. Aturan panjangnya di
`docs/engineering/pr-body-standard.md`.
