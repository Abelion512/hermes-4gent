# 6. Dex Horthy

## Siapa dia

Dex Horthy adalah pendiri dan kepala eksekutif HumanLayer, perusahaan yang membuat alat untuk menjalankan agen AI dalam produksi. Ia menulis 12-Factor Agents, seperangkat prinsip membangun aplikasi berbasis model bahasa yang layak dipakai pelanggan, berdasarkan pembicaraan dengan sekitar 100 insinyur AI. Sebelum itu ia bekerja di bidang infrastruktur platform.

## Ide besarnya

Argumen utamanya: agen yang baik bukan "satu arahan besar dan kumpulan alat yang berputar sampai selesai". Istilah "context engineering" — yang ia ciptakan, menurut wawancara di The Pragmatic Engineer — merujuk pada upaya menyiapkan dan memangkas konteks supaya model menerima informasi yang tepat, bukan sekadar memberi perintah. Sebagian besar sistem yang benar-benar berjalan adalah perangkat lunak biasa dengan beberapa langkah model di tengahnya — model memutuskan langkah berikutnya, lalu kode mengeksekusi keputusan itu, menyimpan hasilnya, dan menentukan langkah berikutnya. Karena itu ia mengusulkan 12 faktor, antara lain kendalikan instruksi Anda sendiri, kendalikan jendela konteks sendiri (bagian model yang memproses teks), perlakukan alat sebagai keluaran terstruktur, gabungkan status pelaksanaan dan status pekerjaan, bisa berhenti lalu berlanjut dengan API sederhana, dan bikin agen kecil yang fokus. Analoginya seperti dapur: penulis menu bisa model, tetapi urutan memasak dan kebersihan dapur tetap tanggung jawab kode.

## Kenapa ini penting buat agent AI sekarang

Karena sistem yang dipakai pelanggan tidak boleh hilang saat konteks penuh atau model keliru dua kali. Jika seluruh logika ada di dalam instruksi, satu perubahan kecil bisa merusak banyak hal sekaligus dan sulit dilacak. Pemisahan antara keputusan model dan eksekusi kode membuat kegagalan bisa diulang, diuji, dan dihentikan di titik yang tepat. Ia juga menulis bahwa banyak produk yang menyebut diri agen sebenarnya kode deterministik dengan beberapa langkah model — bukan kebobrokan, melainkan harapan yang meleset. Bukti terkuatnya datang dari dirinya sendiri: pada Juli 2025 ia mencoba membiarkan model menulis kode tanpa tinjauan manusia. Setelah empat bulan, sistem itu dibatalkan, produknya rusak, dan butuh tiga minggu agar kembali bisa bekerja.

## Yang bisa dipelajari atau dipraktikkan

1. Pisahkan bagian yang harus pasti — memeriksa data, menyimpan hasil, mengirim notifikasi — dari bagian yang boleh diputuskan model.
2. Batasi agen ke beberapa langkah, kira-kira 3 sampai 10 dan sampai 20 dalam kasus besar; jika perlu, pecah menjadi agen kecil.
3. Ketika konteks jadi panjang, ringkasnya ke satu dokumen lalu mulai sesi baru, bukan menumpuk lebih banyak lagi.

## Referensi

1. HumanLayer, "12 Factor Agents" — artikel/blog — 12 faktor, gagasan agen sebagai perangkat lunak sebagian besar deterministik, dan contoh agen kecil untuk deployment. https://www.humanlayer.dev/blog/12-factor-agents
2. Repositori humanlayer/12-factor-agents — repositori kode — daftar 12 faktor versi 1.0; proyek sumbernya publik, dan fork pribadi bukan versi utama. https://github.com/humanlayer/12-factor-agents
3. The Pragmatic Engineer, wawancara "Context engineering with Dex Horthy" (15 Juli 2026) — wawancara — istilah "context engineering", pengalaman dengan sekitar 100 insinyur, zona bodoh, pemadatan konteks, dan percobaan Juli 2025 tanpa tinjauan kode. https://newsletter.pragmaticengineer.com/p/context-engineering-with-dex-horthy
4. Ceramah "12-Factor Agents: Patterns of reliable LLM applications" — ceramah dan transkrip — penjelasan langsung 12 faktor, termasuk agen kecil 3–10 langkah untuk deployment, pada acara AI Engineer 3 Juli 2025. https://www.youtube.com/watch?v=8kMaTybvDUw