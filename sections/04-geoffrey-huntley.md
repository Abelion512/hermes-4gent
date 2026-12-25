# 4. Geoffrey Huntley

## Siapa dia

Geoffrey Huntley adalah pengembang perangkat lunak dan menciptakan teknik "Ralph Wiggum". Namanya diambil dari karakter animasi yang selalu terus mencoba meski gagal. Ia bukan peneliti dengan laboratorium; perkembangan utamanya datang dari praktik membangun perangkat lunak sendiri, dan tekniknya menjadi terkenal lewat satu ide yang sangat sederhana.

## Ide besarnya

Inti caranya: jangan menunggu model selesai dalam satu tarikan napas panjang, tapi jalankan model berulang dengan satu perintah di shell. Setiap putaran, model mulai dari nol—tidak membawa ingatan percakapan—tetapi melihat berkas, kode, dan riwayat perubahan yang sudah berubah. Karena itu kemajuan tidak disimpan di kepala model, melainkan di disk: hasil, catatan, dan daftar pekerjaan yang tersisa. Satu sesi panjang berisiko kehilangan arah karena setiap kesalahan baru menumpuk di atas kesalahan lama; putaran bersih memungkinkannya dinilai ulang dari keadaan awal yang terdokumentasi. Huntley menyarankan satu hal per putaran, bukan proyek besar, dan menempatkan "tekanan kembali" (*backpressure*) di ujungnya: mekanisme penolakan yang membuat hasil salah gagal cepat, misalnya uji yang merah atau pengikat tipe yang tidak cocok. Setiap putaran bisa melakukan hal bodoh, tetapi loop terus berjalan dan uji menahan arah; ia menyebut hasilnya buruk secara deterministik di dunia yang tidak deterministik. Teknik ini menurutnya paling cocok memulai proyek dari nol, bukan mengubah kode yang sudah ada, dan insinyur tetap diperlukan untuk menentukan kriteria serta mengawasi.

## Kenapa ini penting buat agent AI sekarang

Model punya batas ruang ingatan: makin lama percakapan, makin banyak sampah dan kesalahan lama yang mengganggu. Loop dengan konteks segar menjaga kualitas tiap putaran, karena model tidak berjalan penuh dengan beban riwayat. Namun begitu banyak agen bekerja bersamaan, persoalannya berubah menjadi verifikasi: tanpa cek yang kuat, sebuah loop bisa melaporkan selesai dengan jalan pintas. Peran insinyur pun bergeser—dari menulis baris demi baris menjadi merancang lingkungan yang bisa dinilai dan menilai hasilnya. Ini bukan cara untuk semua pekerjaan; keputusan desain dan kode produksi masih butuh pertimbangan manusia. Tanpa cara cek yang kuat, loop hanya mengulang kesalahan yang sama dengan biaya lebih besar.

## Yang bisa dipelajari atau dipraktikkan

1. Pilih tugas kecil dengan garis akhir yang bisa diuji otomatis, seperti "semua uji lulus", bukan "buat aplikasi yang bagus".
2. Simpan kemajuan di berkas dan git, bukan di ingatan model; minta setiap putaran menulis catatan singkat tentang apa yang dilakukan.
3. Batasi jumlah putaran dan biayanya, jalankan di cabang atau mesin terpisah, dan pastikan ada cara menilai hasil yang sulit dipalsukan. Tanpa itu, jangan pasang loop tersebut.

## Referensi

1. [Ralph Wiggum as a "software engineer"](https://ghuntley.com/ralph/) — tulisan Geoffrey Huntley (blog, 14 Juli 2025). Sumber primer: loop bash, satu hal per putaran, konteks segar, tekanan kembali, dan batasan untuk proyek hijau.
2. [The Loop](https://wiggum.dev/concepts/the-loop/) — dokumentasi proyek ralph (wiggum.dev). Menjelaskan alur putaran, manfaat konteks segar, dan penyimpanan status di kode.
3. [The Ralph Wiggum Technique](https://masteringclaude.com/learn/22-ralph-wiggum.html) — pelajaran Mastering Claude. Menjelaskan cara menjalankannya dengan batas putaran dan biaya, perbedaan loop bash dan plugin, serta cara menulis instruksi yang aman diulang.
4. [How Ralph Wiggum Built a Serverless SaaS with Pulumi](https://www.pulumi.com/blog/how-ralph-wiggum-built-a-serverless-saas-with-pulumi/) — blog Pulumi (14 Januari 2026). Menjelaskan percobaan nyata membangun layanan otomatis dan penilaian jujur soal batasannya.