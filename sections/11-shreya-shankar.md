# 11. Shreya Shankar

## Siapa dia

Shreya Shankar adalah peneliti komputer yang membangun sistem mengolah dokumen dan laporan tidak terstruktur dengan bantuan model bahasa. Doktornya di UC Berkeley (2021–2026) di bawah Aditya Parameswaran; sebelumnya ia insinyur machine learning dan lulusan sarjana Stanford. Pada 2027 ia akan menjadi asisten profesor di Carnegie Mellon, Database Group, sekaligus berafiliasi dengan pusat riset manusia dan komputer (HCII).

## Ide besarnya

Penilaian kualitas, menurutnya, bukan ujian sekali di akhir, melainkan pengawasan yang berjalan bersama pekerjaan. Saat pengembang memperbaiki instruksi karena hasil salah, perubahan itu menunjukkan apa yang dianggap baik; risetnya membaca riwayat perubahan itu, menjadikannya daftar pemeriksaan otomatis, lalu memilih pemeriksaan yang sedikit tetapi menangkap banyak kesalahan tanpa terlalu sering menandai hasil benar salah. Analogi tim dapur: alih-alih menulis buku resep dari nol, tim itu menuliskan ulang catatan setiap ada keluhan lalu menjadikannya daftar cek otomatis. Ia juga merumuskan tiga "galak" yang membuat pipeline LLM sulit dipahami — pemahaman data dan hasil, maksud yang jelas, dan keandalan saat model berperilaku berbeda antar-input — lalu membangun DocWrangler dan DocETL agar pengguna bisa melihat data, memecah langkah kompleks, dan menguji versi baru.

## Kenapa ini penting buat agent AI sekarang

Agent umumnya bukan satu model, melainkan rantai langkah: mencari informasi, memanggil alat, menulis kode, lalu memeriksa hasil. Karena model bahasa tidak menentu dan sering melanggar instruksi, satu langkah salah bisa berjalan jauh sebelum terlihat. Pemeriksaan pada setiap hasil membantu tim menemukan masalah lebih awal dan tahu kapan perubahan model membuat sistem lebih buruk. Batasnya jujur: pemeriksaan otomatis hanya menangkap hal yang bisa dinyatakan jelas, bukan selera; terlalu banyak pemeriksaan membuat tim mengabaikan alarm; dan standar "baik" bisa berubah saat pengguna melihat perilaku baru — criteria drift. Evaluasi yang baik bukan angka tunggal, melainkan cara menjaga sistem tetap jujur terhadap dirinya sendiri.

## Yang bisa dipelajari atau dipraktikkan

1. Tulis tiga sampai lima hal yang dianggap gagal, dari kesalahan yang terlihat saat menguji; koreksi Anda sendiri adalah bahan aturan pemeriksaan.
2. Ukur dua hal: kesalahan yang terlewat dan hasil benar yang ditandai salah. Satu angka membuat tim cenderung memilih pemeriksaan yang mudah "dimainkan".
3. Simpan riwayat perubahan instruksi dan model, lalu jalankan pemeriksaan yang sama setelah setiap perubahan, supaya dampaknya terlihat, bukan dugaan.

## Referensi

1. Situs resmi Shreya Shankar, https://www.sh-reya.com/ — karier (doktor UC Berkeley, Carnegie Mellon 2027), latar insinyur machine learning, DocETL, dan buku *Evals for AI Engineers*.
2. "SPADE: Synthesizing Data Quality Assertions for Large Language Model Pipelines", paper VLDB 2024 (arXiv), https://arxiv.org/abs/2401.03038 — pemeriksaan otomatis dari riwayat perubahan instruksi; sembilan pipeline; 14% lebih sedikit pemeriksaan dan 21% lebih sedikit kesalahan palsu; dipakai LangSmith untuk 2.000+ pipeline.
3. "PROMPTEVALS: A Dataset of Assertions and Guardrails for Custom Production Large Language Model Pipelines", paper NAACL 2025 (ACL Anthology), https://aclanthology.org/people/shreya-shankar/ — dataset 2.087 instruksi dan 12.623 kriteria; model kecil yang dilatih lebih unggul dari GPT-4o rata-rata 20,93%.
4. "Building Effective AI-Powered Data Systems", pernyataan riset, https://www.sh-reya.com/SS_ResearchStatement.pdf — tiga galak, criteria drift, DocWrangler 3.500+ pipeline dalam enam bulan, dan DocETL untuk pembela publik di California.
5. MIT Rising Stars, profil Shreya Shankar, https://risingstars-eecs.mit.edu/participants/shreya-shankar/ — DocETL 3.000+ bintang (September 2025), pembela publik di dua kabupaten California, dan mata kuliah 2.000+ peserta dari 500+ perusahaan.

Catatan bukti: semua klaim faktual bersandar pada rujukan 1–5 yang dibuka dan dicek (HTTP 200). Penilaian risiko agent bersifat perkiraan penulis, bukan pengukuran.