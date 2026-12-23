# 7. Omar Khattab

## Siapa dia

Omar Khattab adalah dosen (assistant professor) di bidang teknik elektro dan ilmu komputer di MIT, serta anggota pusat penelitian CSAIL. Ia memimpin laboratorium OASYS di MIT dan meneliti cara membuat sistem AI yang sebagian besar ditulis dalam bahasa alami, lalu dijalankan pada skala besar dengan biaya yang bisa diatur. Ia juga dikenal lewat proyek perangkat lunak terbuka yang dipakai banyak orang, termasuk DSPy.

## Ide besarnya

Gagasannya sederhana tapi mengubah cara kerja pengembang: alih-alih menulis kalimat perintah yang panjang dan menebak-nebak untuk model bahasa, tulis tugasnya sebagai kode yang menjelaskan apa masuk, apa keluar, dan bagaimana hasil dinilai. DSPy membagi tugas besar menjadi bagian-bagian kecil yang saling tersambung, lalu memperbaiki bagian itu secara otomatis dengan mencoba beberapa cara dan memakai data latih yang sedikit. Analoginya seperti memakai koki: menuliskan resep panjang dan mengubahnya berulang tanpa alat ukur, daripada memberi target rasa dan membiarkan koki mencobanya berulang sampai pas. Optimasi ini bisa menyentuh petunjuk dan contoh-contoh (demo) yang diberikan ke model, sehingga sistem belajar pola jawaban yang berhasil tanpa mengganti modelnya.

## Kenapa ini penting buat agent AI sekarang

Agent biasanya bukan satu model saja, melainkan rantai langkah: mencari informasi, menuliskan kode, memanggil alat, lalu mengevaluasi hasilnya. Kalau setiap langkah punya petunjuk tangan yang disesuaikan satu per satu, sistem menjadi rapuh dan mahal untuk diperbaiki, terutama ketika model yang dipakai berubah. Pendekatan seperti DSPy menawarkan cara memperbaiki rantai itu dengan data dan metrik, bukan dengan menulis ulang petunjuk dari nol. Ini relevan karena banyak alat agen kini dibangun atas rantai model yang berlapis, dan kebutuhan untuk mengukur serta menyempurnakan bagian yang tidak terlihat itu tumbuh seiringnya. Tentu, hasilnya bergantung pada tugas dan model; optimasi yang bagus pada satu sistem tidak otomatis bagus pada sistem lain.

## Yang bisa dipelajari atau dipraktikkan

1. Tulis tugas dengan format jelas: apa input, apa output yang diharapkan, dan metrik sederhana untuk menilai hasilnya. Tanpa ukuran, sulit mengetahui apakah perubahan memperbaiki atau merusak.
2. Mulai dengan data kecil dan bandingkan sebelum serta sesudah perubahan. Cukup beberapa contoh untuk menemukan kesalahan besar, asalkan hasilnya dicek ulang pada kasus lain.
3. Pisahkan bagian yang menjawab dengan bagian yang menilai. Jangan memakai satu skor yang bisa "dimainkan" untuk menilai kualitas akhir, karena sistem cenderung mencari jalan pintas menuju skor tersebut.

## Referensi

1. "DSPy: Compiling Declarative Language Model Calls into Self-Improving Pipelines", paper konferensi (ICLR 2024), https://proceedings.iclr.cc/paper_files/paper/2024/hash/f1cf02ce09757f57c3b93c0db83181e0-Abstract-Conference.html — mendefinisikan model DSPy dan compiler yang mengoptimalkan pipeline.
2. "Optimizing Instructions and Demonstrations for Multi-Stage Language Model Programs" (MIPRO), paper arXiv, https://arxiv.org/abs/2406.11695 — menjelaskan optimasi instruksi dan contoh tanpa label per bagian.
3. Repositori stanfordnlp/dspy di GitHub, https://github.com/stanfordnlp/dspy — dokumentasi dan pernyataan tujuan DSPy: memprogram sistem AI, bukan hanya memberi perintah singkat kepada model.
4. Situs resmi Omar Khattab, https://omarkhattab.com/ — biodata karier, lab yang ia pimpin, dan daftar proyek termasuk DSPy.

Catatan bukti: semua klaim faktual di atas bersandar pada rujukan 1–4 yang dibuka dan dicek (HTTP 200). Gambaran soal dampak ke agent bersifat perkiraan penulis, bukan hasil pengukuran.