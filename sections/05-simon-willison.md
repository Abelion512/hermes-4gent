# 5. Simon Willison

## Siapa dia

Simon Willison adalah pengembang perangkat lunak sumber terbuka yang menulis tentang model bahasa besar (LLM — sistem yang memprediksi teks), agen kode, dan keamanan AI di blognya sejak 2002. Ia pencipta Datasette, alat open source untuk menjelajahi dan menerbitkan basis data, dan pencipta LLM, alat baris perintah serta pustaka Python untuk bekerja dengan model bahasa. Ia juga salah satu pencipta Django, kerangka kerja web populer, dan sebelumnya menjabat sebagai direktur teknik di Eventbrite.

## Ide besarnya

Yang berulang dalam karyanya sederhana: model bahasa itu kuat, tetapi banyak masalah praktis muncul di batas antara model dan dunia nyata, bukan di dalam model. Karena itu ia lebih banyak membangun alat kecil yang menjembatani keduanya. Datasette mengubah basis data menjadi halaman web dan API yang bisa ditanyakan; LLM menjalankan perintah dari baris perintah atau skrip Python. Pada 2025 ia menambahkan "tools", yaitu kemampuan model meminta fungsi Python yang disiapkan developer dijalankan, lalu hasilnya dibawa kembali ke model. Ia mendemonstrasikan hal itu dengan meminta model menulis kode SQL untuk menjelajahi basis data Datasette: model menebak nama kolom yang tidak ada, mendapat pesan kesalahan, lalu mencoba lagi sampai query-nya benar. Analoginya seperti memberi asisten buku catatan dan alat hitung, bukan hanya memintanya menebak isi buku. Ia juga banyak menulis tentang prompt injection, yaitu ketika instruksi yang disisipkan di konten pihak lain — sebuah email atau halaman web — membuat model mengikuti arahan itu seolah-olah berasal dari pengguna. Menurut halaman "tentang" miliknya, ia yang memperkenalkan istilah tersebut dan istilah "trifecta beracun" untuk tiga keadaan berbahaya sekaligus: akses ke data pribadi, paparan instruksi berbahaya, dan kemampuan mengirim data keluar.

## Kenapa ini penting buat agent AI sekarang

Karena agen yang bisa memanggil alat memang lebih kuat, tetapi juga lebih mudah disusupi. Kalau model yang punya akses ke data pribadi dan bisa mengirim data ke luar menerima instruksi berbahaya dari halaman web, satu halaman bisa memindahkan data Anda. Willison mendemonstrasikan serangan seperti itu pada plugin Datasette miliknya sendiri. Karena ia tidak menemukan pertahanan yang bekerja seratus persen, saran praktisnya adalah memberi akses secukupnya, meminta konfirmasi manusia untuk tindakan berbahaya, dan menganggap instruksi internal mudah bocor. Ini mengingatkan bahwa kemampuan alat bukan jaminan keamanan.

## Yang bisa dipelajari atau dipraktikkan

1. Mulai dari satu alat kecil dan satu tugas sempit, lalu beri aksesnya hanya pada data yang benar-benar perlu.
2. Untuk setiap tindakan yang mengubah sesuatu — mengirim email, membayar, menghapus — minta konfirmasi manusia sebelum eksekusi.
3. Sajikan hasil alat secara ringkas dan terstruktur, bukan seluruh dokumen, agar konten berbahaya tidak ikut menyebar ke model.

## Referensi

1. Halaman "About Simon Willison" — dokumentasi pribadi — karier, penciptaan Datasette dan LLM, perannya di Django, dan klaim bahwa ia memperkenalkan istilah "prompt injection" serta "lethal trifecta". https://simonwillison.net/about/
2. "Large Language Models can run tools in your terminal with LLM 0.26" — artikel/blog — dukungan alat pada LLM 0.26, fungsi Python sebagai alat, dan contoh SQL terhadap Datasette. https://simonwillison.net/2025/may/27/llm-tools/
3. "Prompt injection: What's the worst that can happen?" — artikel/blog — penjelasan prompt injection, serangan kebocoran data, dan saran minta konfirmasi. https://simonwillison.net/2023/Apr/14/worst-that-can-happen/
4. "Tools" pada dokumentasi LLM — dokumentasi — cara kerja alat dalam loop, peringatan bahaya, dan definisi trifecta beracun. https://llm.datasette.io/en/latest/tools.html
5. Beranda Datasette — dokumentasi/proyek — Datasette sebagai alat open source untuk menjelajahi dan menerbitkan data. https://datasette.io/