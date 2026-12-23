# 2. Lauren Tan

## Siapa dia

Lauren Tan, dikenal sebagai @poteto, adalah insinyur perangkat lunak yang kini bekerja di tim Grok Bot di SpaceX AI dan sebelumnya di Cursor serta Meta. Ia anggota tim inti React Compiler di Meta, yaitu compiler — alat yang membaca kode dan menerjemahkannya ke bentuk lain agar lebih cepat atau lebih ringan — yang mengoptimalkan tampilan React secara otomatis. Sebelum Meta ia bekerja di Netflix, dan ia juga penulis pstack, paket keterampilan bagi agen kode yang dibuka ke publik.

## Ide besarnya

Dua ide utama menurutnya adalah compiler dan agen yang dipercaya melalui pemeriksaan.

Pertama, compiler. React Compiler membaca kode React, memetakan jalur eksekusi, lalu menentukan bagian tampilan yang aman dihitung ulang dan bagian yang dapat dipakai ulang. Hasilnya, komponen bisa dipercepat tanpa pengembang menulis optimasi manual seperti useMemo; versi stabil yang dirilis pada 2025 melaporkan hingga 12% percepatan muatan awal dan navigasi, sebagian interaksi lebih dari 2,5 kali lebih cepat, dan penggunaan memori tetap netral.

Kedua, pstack: kumpulan "skill" dan buku kerja yang mengajarkan agen cara bekerja seperti insinyur senior — memahami masalah lebih dulu, membuat perubahan kecil, lalu membuktikan hasilnya dengan menjalankan aplikasi. Intinya yang ia sebut koreksi sebagai kode: ketika agen salah, jangan hanya menambah petunjuk; ubah kode atau aturan statis supaya kesalahan itu tidak bisa diulang. Ia memakai analogi dapur, karena kualitas hasil ditentukan oleh dapur, yaitu lingkungan kode, bukan oleh tenaga kerja, yaitu agen.

## Kenapa ini penting buat agent AI sekarang

Karena agen kini bisa menghasilkan kode jauh lebih cepat daripada manusia bisa meninjaunya, tanpa pemeriksaan otomatis manusia menjadi komponen yang paling lambat dalam loop. Pendekatan Tan membuat agen bisa menguji dirinya sendiri: sebuah alat baris perintah yang menjalankan aplikasi dan mengembalikan hasil terstruktur, plus peta fitur yang menjelaskan apa saja yang bisa dilakukan aplikasi dan bagaimana penggunanya sampai ke sana. Dengan itu, agen bisa mencoba, membaca hasil, dan memperbaiki sampai pemeriksaan lulus tanpa menunggu manusia setiap kali. Angka 2.000 permintaan penggabungan kode (pull request) per bulan yang ia sebutkan adalah kasus luar biasa dari satu orang pada satu aplikasi, bukan resep umum untuk sistem dengan banyak layanan.

## Yang bisa dipelajari atau dipraktikkan

1. Buat alat sekali pakai yang menjalankan aplikasi dan memberi hasil terstruktur, lalu biarkan agen memakai alat itu setiap kali — jangan biarkan agen menulis skrip sendiri yang berbeda tiap kali.
2. Buat peta fitur sederhana: daftar fitur, cara membukanya, dan bagian yang sering rusak, agar agen tidak menebak maksud pengguna.
3. Ubah setiap koreksi menjadi aturan statis atau perubahan kode, bukan catatan tambahan.

## Referensi

1. react.dev, "React Compiler v1.0" (7 Oktober 2025), ditulis Lauren Tan, Joe Savona, dan Mofei Zhang — blog resmi — peran di compiler, cara kerja, dan hasil produksi. https://react.dev/blog/2025/10/07/react-compiler-1
2. The New Stack, "One engineer shipped 2,000 PRs a month to production. Verification is the key." (19 September 2026) — berita/analisis — perannya di SpaceXAI, pstack, angka 2.000 permintaan penggabungan per bulan, dan pentingnya verifikasi. https://thenewstack.io/agentic-verification-distributed-systems/
3. Repositori `cursor/plugins/pstack` — repositori kode — README pstack: latar belakang, gagasan "go deep first", dan cara pakai. https://github.com/cursor/plugins/tree/main/pstack
4. Ceramah Lauren Tan, "How I Shipped 2000 PRs Last Month — Trusting AI Agents" (21 September 2026) — ceramah/video — pengalaman, verifikasi lewat alat baris perintah dan peta fitur, serta koreksi sebagai perubahan kode. https://www.youtube.com/watch?v=NjoZoUm85x0