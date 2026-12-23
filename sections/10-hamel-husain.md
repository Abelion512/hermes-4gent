# 10. Hamel Husain

## Siapa dia

Hamel Husain adalah insinyur machine learning dan pendidik AI yang kini bekerja pada Applied Evals di OpenAI. Sebelumnya ia berkarier di Airbnb dan GitHub, di mana ia membangun CodeSearchNet, sistem pencarian kode berbasis pembelajaran mesin yang dipakai OpenAI untuk menilai model awal. Ia juga pendiri Parlance Labs, konsultan yang membantu perusahaan mengukur dan memperbaiki produk AI, serta pendamping kursus "AI Evals for Engineers & PMs" bersama Shreya Shankar. Menurut laman resminya, ia telah mengajar lebih dari 5.000 siswa dari 500+ perusahaan.

## Ide besarnya

Husain mendorong tim memahami bagaimana produknya sebenarnya gagal, bukan mulai dari metrik yang sedang tren. Ia membedakan benchmark model — uji bersama untuk membandingkan model umum — dengan "product eval", uji yang mengukur apakah produk tertentu melakukan yang diinginkan pengguna, termasuk alat dan data perusahaan. Menurutnya, produk AI yang gagal hampir selalu berakar pada sistem evaluasi yang lemah. Dengan cara ini, kegagalan nyata seperti agen yang memilih pesanan salah sebelum memanggil alat bisa diukur, sesuatu yang benchmark publik tidak bisa lihat. Metodologi utamanya adalah analisis kesalahan: membaca rekaman interaksi (trace, jejak langkah sistem), menandai kegagalan, lalu mengelompokkannya menjadi jenis-jenis masalah. Setelah itu, kegagalan itu diubah menjadi uji otomatis yang berulang. Analoginya seperti menyelidiki masalah makanan dengan membaca banyak laporan konsumen lebih dulu, baru membuat daftar periksa pemeriksaan untuk dapur, bukan langsung menaruh termometer di setiap menu.

## Kenapa ini penting buat agent AI sekarang

Agent modern — sistem yang menjalankan beberapa langkah dan memakai alat — sering gagal bukan sebagai satu jawaban salah, melainkan sebagai rantai keputusan yang sedikit bergeser. Evaluasi yang dibangun dari data nyata membantu tim melihat di langkah mana kesalahan mulai, lalu menguji apakah perubahan memperbaiki rantai itu atau hanya menutupi gejalanya. Husain juga menekankan pengulangan: tes unit pada setiap perubahan kode, uji model dan manusia pada jadwal, serta uji A/B ketika produk sudah matang. Tanpa siklus ini, hasil yang bagus bisa berubah ketika model, data, atau pengguna berubah. Ia bukan pengganti pengujian biasa, melainkan lapisan ukuran untuk sistem yang sulit diprediksi.

## Yang bisa dipelajari atau dipraktikkan

1. Mulai dari sekitar 100 rekaman interaksi nyata; tandai minimal 30 sendiri sebelum membangun alat apa pun.
2. Kelompokkan kegagalan menjadi sedikit jenis, lalu buat satu uji otomatis untuk jenis yang paling merugikan.
3. Jalankan uji pada setiap perubahan dan bandingkan antarversi; perlakukan hasilnya sebagai indikator, bukan nilai akhir.

## Referensi

1. Laman blog Hamel Husain — dokumentasi — profil: Applied Evals di OpenAI, riwayat Airbnb dan GitHub, CodeSearchNet, kursus dengan 5.000+ siswa dari 500+ perusahaan. https://hamel.dev/
2. Hamel Husain, "Your AI Product Needs Evals" (29 Maret 2024) — artikel/blog — tiga tingkat evaluasi (tes unit, evaluasi model-manusia, uji A/B), studi kasus asisten real estat, dan pelaporan hasil alat integrasi berkelanjutan (CI). https://hamel.dev/blog/posts/evals/index.html
3. Hamel Husain dan Shreya Shankar, "AI Evals: Everything You Need to Know" (18 September 2026, diperbarui 28 November 2026) — panduan/blog — perbedaan benchmark model dan product eval, analisis kesalahan dengan 100 rekaman dan 30 penandaan, skor lulus-gagal, serta pemakaian CI versus pemantauan produksi. https://hamel.dev/blog/posts/evals-faq/
4. Bill Kerr, "Why AI Is Easy To Demo But Hard To Trust" (wawancara, 5 Februari 2026) — wawancara/blog — pengalaman Husain di GitHub Copilot dengan kerangka pengujian berbasis repositori kurasi, lingkungan kerja terisolasi (Docker), ribuan tes unit, dan telemetri; latar 25+ tahun dan Parlance Labs. https://www.opensourceceo.com/p/hamel-husain-interview