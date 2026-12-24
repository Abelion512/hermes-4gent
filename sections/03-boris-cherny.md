# 3. Boris Cherny

## Siapa dia

Boris Cherny adalah pencipta Claude Code, alat bantu pengembangan perangkat lunak yang berjalan di dalam terminal dan dikembangkan di Anthropic. Ia menjabat sebagai ketua tim Claude Code dan sebelumnya menghabiskan lima tahun di Meta sebagai engineer tingkat utama (Principal Engineer). Ia pula penulis buku *Programming TypeScript*, sebuah tanda bahwa ia sudah lama menulis tentang pengembangan perangkat lunak yang rapi.

## Ide besarnya

Gagasannya sederhana dan agak berani: jangan membuat bantuan yang menutupi kemampuan model, tetapi buat cangkang tipis di sekelilingnya. Bayangkan asisten yang lihai membuka map dan memanggil orang lain, tetapi diberi tugas yang jelas dan alat yang cukup, bukan disiram aturan panjang. Claude Code memberi model akses membaca dan menulis berkas, menjalankan perintah, lalu membaca hasilnya. Cherny membangunnya dari prototipe sangat kecil—aplikasi chat di terminal yang dulu hanya bisa memutar musik lewat skrip—setelah itu model menelusuri kode sendiri, membuka berkas berdasarkan impor, dan sampai pada jawaban. Ia menyebut ini *product overhang*: model sudah mampu, tetapi tidak ada produk yang menangkap kemampuan itu. Karena itu desainnya berulang kali dijalankan lebih ringan: berjalan di komputer pengguna, tidak di mesin virtual, dan meminta izin sebelum tindakan yang mengubah sistem.

## Kenapa ini penting buat agent AI sekarang

Karena agen yang praktis bukan hanya model yang lebih pintar, melainkan model yang punya cara memeriksa hasilnya. Jika agen bisa menjalankan uji lalu membaca kesalahan, ia bisa memperbaiki sendiri; jika hanya bisa berbicara, manusia harus menjadi tangan dan mata di setiap langkah. Sistem izin juga bagian dari kepercayaan, bukan penghalang: agen yang boleh menghapus berkas perlu cara yang jelas meminta persetujuan. Sementara itu, menjalankan beberapa agen sekaligus mempercepat pekerjaan, tetapi menambah beban koordinasi dan verifikasi. Berkas aturan proyek yang ditulis bersama tim membuat sesi baru tidak mengulang kesalahan yang sama.

## Yang bisa dipelajari atau dipraktikkan

1. Mulai dari rencana, bukan langsung kode. Tulis tujuan, batas kerja, dan cara membuktikan hasil berhasil; baru minta eksekusi. Menurut Cherny, rencana yang bagus membuat implementasi selesai hampir setiap kali.
2. Buat satu berkas aturan proyek kecil dan simpan di git. Setiap kali model mengulang kesalahan, tambahkan satu baris. Dokumentasi resmi menyarankan berkas itu tetap singkat—di bawah dua ratus baris—agar tidak memakan ruang dan tetap dipahami.
3. Uji alatnya pada tugas yang punya cara cek: uji, pemeriksaan gaya kode, atau build. Kalau tidak ada cara cek yang bisa diandalkan, jangan beri agen hak istimewa yang luas. Menurut Cherny, umpan balik yang jelas bisa menaikkan kualitas hasil dua sampai tiga kali.

## Referensi

1. [How I Use Claude Code](https://blog.unun.io/claude-code-setup-tips-parallel-sessions) — tulisan Boris Cherny (blog, 6 Februari 2026). Mendukung lima agen paralel, berkas aturan bersama, subagen, hook pemformatan, dan verifikasi sebagai kunci kualitas.
2. [Building Claude Code with Boris Cherny](https://newsletter.pragmaticengineer.com/p/building-claude-code-with-boris-cherny) — wawancara Pragmatic Engineer (4 Maret 2026). Mendukung perannya sebagai pencipta dan ketua tim, asal prototipe, sistem izin, dan pilihan berjalan lokal.
3. [How Claude Code is built](https://newsletter.pragmaticengineer.com/p/how-claude-code-is-built) — laporan Pragmatic Engineer (23 September 2025). Mendukung pilihan teknologi TypeScript dan React, perkiraan 90% kode yang ditulis sendiri, serta konsep *product overhang*.
4. [How Claude remembers your project](https://code.claude.com/docs/en/claude-md) — dokumentasi Claude Code. Mendukung cara *CLAUDE.md* dimuat pada setiap sesi dan anjuran menulisnya singkat dan konkret.