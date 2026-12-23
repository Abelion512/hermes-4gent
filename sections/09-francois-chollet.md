# 9. François Chollet

## Siapa dia

François Chollet adalah insinyur perangkat lunak dan peneliti AI yang menciptakan Keras, pustaka open source untuk membangun jaringan neural — jaring komputasi yang belajar dari data — sejak 2015. Ia juga pendiri bersama ARC Prize, organisasi yang memimpin kompetisi benchmark kecerdasan, dan pendiri bersama Ndea, proyek risetnya. Menurut laman resminya, minat utamanya adalah memahami abstraksi dan membangun algoritma yang mampu menyerap pengetahuan baru secara otonom.

## Ide besarnya

Chollet menantang cara kita mengukur kecerdasan mesin. Ia berpendapat bahwa seberapa baik sebuah model menyelesaikan tugas yang sudah dikenal tidak cukup, karena keterampilan itu bisa dibeli oleh pengalaman dan data yang banyak. Kecerdasan, dalam definisinya, lebih tepat diukur dari seberapa cepat sistem menyerap kemampuan baru pada tugas yang belum pernah dilihat: efisiensi penangkapan keterampilan. Melalui makalah "On the Measure of Intelligence" (2019), ia merancang ARC-AGI, kumpulan teka-teki grid yang masing-masing hanya disertai beberapa contoh input dan keluaran; sistem harus menemukan aturannya sendiri tanpa pelatihan khusus. Analoginya seperti memberi seseorang tiga contoh cara menyusun pola tertentu lalu memintanya menyelesaikan variasi baru yang belum pernah dia lihat. Tantangannya bukan menghafal jawaban, tetapi menarik aturan yang berlaku umum.

## Kenapa ini penting buat agent AI sekarang

Untuk agen AI — sistem yang mengerjakan beberapa langkah dengan alat bantu — pertanyaan ARC-AGI relevan: apakah agen benar-benar menyesuaikan diri dengan situasi baru, atau hanya mengulang pola dari pelatihannya? Karena tugasnya dibuat manusia dan dirancang agar sulit dipersiapkan lebih dahulu, skor tinggi menunjukkan penalaran jarak jauh yang lebih dapat dipercaya daripada skor pada uji yang mudah dihafal. Hingga akhir 2024, model apa pun belum menyelesaikan ARC-AGI-1; kemudian model o3-preview milik OpenAI mencapai sekitar 75% dengan komputasi rendah dan 87% dengan komputasi lebih besar. Namun penyelenggara berhati-hati: skor 100% belum membuktikan kecerdasan sejajar manusia, dan benchmark terus berkembang, termasuk ARC-AGI-3 yang menilai agen yang bermain permainan interaktif. Praktisnya, benchmark publik lebih baik dipakai sebagai penyaring awal, bukan bukti bahwa agen akan berjalan baik pada pekerjaan Anda.

## Yang bisa dipelajari atau dipraktikkan

1. Buat set uji baru yang tidak ada di data latih: 20–50 soal dengan dua atau tiga contoh input–keluaran, lalu ukur apakah model menemukan aturannya sendiri.
2. Ukur prosesnya, bukan hanya hasilnya: berapa percobaan dan berapa lama sampai berhasil. Model yang cepat belajar lebih bermanfaat daripada model yang menang sekali.
3. Simpan sebagian soal sebagai uji terakhir yang tidak dibaca saat merancang metode, dan perbarui set uji bila pola mudah dihafal.

## Referensi

1. Laman pribadi François Chollet — dokumentasi — Keras sebagai pencipta sejak 2015, pendiri bersama Ndea dan ARC Prize, buku "Deep Learning with Python". https://fchollet.com/
2. François Chollet, "On the Measure of Intelligence" — paper — definisi kecerdasan sebagai efisiensi penangkapan keterampilan, konsep cakupan, prior, dan pengalaman; pengenalan ARC. https://arxiv.org/abs/1911.01547
3. ARC Prize, "ARC-AGI-1" — dokumentasi — 800 tugas grid, sekitar tiga contoh per tugas, susunan 400/400/100/100, belum selesai sampai akhir 2024, skor o3 75% dan 87%. https://arcprize.org/arc-agi/1
4. ARC Prize, "History of ARC Prize" — dokumentasi — kompetisi Kaggle 2020 dengan skor 20%, ARCathon 2022, hadiah dan skor 2024, badan amal 2025, kompetisi $2 juta dan ARC-AGI-3 pada 2026. https://arcprize.org/history
5. ARC Prize, "ARC-AGI FAQs" — dokumentasi — skor 100% belum membuktikan AGI, dan ARC-AGI-3 menilai agen dalam permainan interaktif. https://arcprize.org/faqs