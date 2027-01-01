# Aturan body PR

Setiap PR dari akun `Abelion512` dan `belbelion` wajib memakai struktur body di
`.github/PULL_REQUEST_TEMPLATE.md`; body yang tidak mengikuti urutan bagiannya dianggap belum siap
merge, dan `scripts/ci/check_pr_body.py` yang menahannya di CI. Urutan bagian, referensi bentuk dari
tujuh PR teknium1, dan larangannya ada di `docs/engineering/pr-body.md`.


Berlaku untuk setiap agent yang membuka atau menyunting pull request di repo ini. Baca sebelum kerja.

- Teks body Bahasa Indonesia penuh. Yang tetap Inggris hanya path, perintah, SHA, nama check.
- Body ringkas: tiap bagian maksimal 2 baris prosa, satu kalimat satu ide, ubah jadi daftar satu baris
  per poin kalau lebih panjang. Total body di bawah 40 baris.
- Gambar infografis wajib ada di setiap body dan harus mengikuti satu sumber aturan: `docs/skills/pr-poster/SKILL.md`. Poster yang tidak lolos pemeriksaan terhadap ukuran dan geometri di skill itu ditolak, bukan dipakai.
- Teks poster berbahasa Indonesia dan tidak memuat verdict. Verdict hanya ada di komentar Stronsium di thread PR.
- Simpan gambar di `docs/pr-evidence/<PR>/<what it shows>.png`, tautkan di body, lalu tulis satu baris di bawahnya: `digambar untuk head <sha-pendek>`. Jangan unggahnya sebagai lampiran atau membuat salinan aturan render yang bersaing.
- Aturan poster lama di `docs/engineering/pr-infographic-reference.md` sudah digantikan oleh skill poster.
