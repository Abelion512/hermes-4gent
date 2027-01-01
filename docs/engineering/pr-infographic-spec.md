# Historical only. This document is not an active poster specification. Follow
# `docs/skills/pr-poster/SKILL.md` for all current poster rules and measurements.

# Spesifikasi poster infografis PR (arsip, tidak berlaku)

Poster adalah satu gambar per PR di bagian `## Infografis`. Fungsinya membuat orang paham apa yang
berubah dalam sekali lihat, tanpa membaca diff dan tanpa membuka aplikasi.

Poster **bukan** pengganti bukti. Screenshot nyata tetap ada di bagian `## Tangkapan layar`, dan
poster tidak boleh memuat klaim yang tidak dibuktikan screenshot atau angka tes.

Rujukan bentuk: `pr-infographic-reference.md` (34 poster teknium1, angka dan gayanya).

## 1. Ukuran berhasil

Poster dianggap berhasil kalau tiga hal ini benar, dan ketiganya bisa diperiksa orang lain:

1. Orang non-teknis bisa menyebut apa yang berubah setelah melihat 5 detik.
2. Ada satu angka atau satu keadaan yang bisa dibandingkan (sebelum -> sesudah).
3. Tidak ada satu kata pun yang hanya bisa dimengerti orang yang membaca diff.

## 2. Wajib ada

| # | Unsur | Aturan |
|---|---|---|
| 1 | Judul | Satu kalimat, maksimal 10 kata, bahasa manusia. Sebut akibatnya, bukan nama berkas atau fungsi. Contoh rujukan: "Linux updates no longer fetch the whole app again for every changed part" (181335). |
| 2 | Metafora visual | Satu benda atau adegan yang bisa digambar dan mewakili perubahan: jendela, tumpukan kardus, kunci, papan tulis, mesin, ruang. Bukan ikon generik, bukan diagram alur kerja. |
| 3 | Angka dampak | Kalau perubahannya punya angka, tulis satu saja dengan bentuk `sebelum -> sesudah` (3.895,5 MB -> 141,6 MB; 1.436 -> 0). Kalau tidak ada angka, ganti dengan satu keadaan yang bisa dibandingkan. |
| 4 | Wordmark | Nama repo di kaki poster. |
| 5 | Satu palet | Satu latar, satu warna teks, satu aksen. Palet dipilih bersama gaya, bukan dipakai ulang dari poster sebelumnya. |

## 3. Dilarang

| # | Dilarang | Kenapa |
|---|---|---|
| 1 | Nomor PR, SHA, badge verdict, skor | Itu metadata PR, bukan isi perubahan. Tidak ada di 34 poster rujukan. |
| 2 | Meter risiko, kotak rendah/sedang/tinggi | Menggantikan penjelasan dengan penilaian yang tidak bisa diperiksa. |
| 3 | Daftar berkas, tabel, checklist | Itu isi body, bukan isi gambar. |
| 4 | Jargon: nama fungsi, nama berkas, nama internal | Poster dibaca orang yang tidak membuka kode. |
| 5 | Kotak kosong berisi dua-tiga kata | Kotak kosong adalah tanda template, bukan gambar. Tiap panel harus berisi benda atau adegan. |
| 6 | Satu template untuk semua PR | Ukuran huruf, palet, dan objek harus ikut jenis perubahan. Rujukan memakai tinggi judul 38 sampai 307 px. |
| 7 | Klaim mekanisme yang tidak diverifikasi | Poster tidak boleh menggambar cara kerja internal yang tidak dibuktikan tes. |
| 8 | Lebih dari 25 kata di seluruh gambar | Kalau tidak muat, kalimatnya masih terlalu panjang. |

## 4. Memilih gaya

Gaya dipilih dari **jenis perubahan**, bukan dari selera. Tabel lengkap ada di
`pr-infographic-reference.md` bagian 5. Ringkasnya:

| Jenis perubahan | Genre |
|---|---|
| Yang terlihat di layar (UI, desktop, TUI) | ruang atau benda yang berubah |
| Angka, ukuran, biaya, waktu | poster data satu perbandingan besar |
| Keamanan, izin, rahasia | dokumen, dossier, kunci, stempel |
| Proses, CI, alur | papan tulis, blueprint, jadwal |
| Rilis model atau alat | sampul rilis, atau contoh keluaran modelnya |
| Perbaikan kecil satu perilaku | kartu label atau sticker |
| Percakapan dan pesan | komik atau ukiyo-e, dua keadaan |
| Tema dan tampilan aplikasi | grid label empat keadaan |
| Dokumen dan data panjang | koran atau risograph |

Dua PR berturut-turut dengan jenis perubahan sama boleh memakai genre sama (181427 dan 181428 di
rujukan). Yang dilarang bukan pengulangan genre, tapi satu gambar template yang dipakai untuk semua
jenis perubahan.

## 5. Alur kerja per PR

1. **Kumpulkan tiga fakta**: apa yang berubah buat pemakai, siapa yang tidak terpengaruh, dan satu
   angka (dari tes, ukuran, atau waktu). Ketiganya harus sudah ada di body.
2. **Pilih genre** dari tabel bagian 4.
3. **Tulis brief tiga baris**: klaim (judul), metafora (benda/adegan), angka. Contoh di bagian 7.
4. **Hasilkan satu gambar 1024x1024**. Satu percobaan, bukan sepuluh varian.
5. **QC enam pertanyaan** di bagian 6. Kalau ada satu "tidak", perbaiki brief, bukan gambarnya.
6. **Tempel** di `## Infografis`, lalu pastikan `## Tangkapan layar` berisi screenshot nyata
   sebelum/sesudah untuk perubahan yang punya permukaan.

## 6. QC sebelum poster dipasang

Jawab enam pertanyaan ini; semua harus "ya".

1. Bisa saya sebut apa yang berubah setelah melihat 5 detik?
2. Ada satu benda atau adegan yang digambar, bukan kotak berisi teks?
3. Ada satu angka atau satu keadaan sebelum -> sesudah?
4. Nol nomor PR, SHA, badge, meter risiko, daftar berkas?
5. Nol jargon nama fungsi atau nama berkas?
6. Gambarnya tidak bisa dipakai untuk PR lain tanpa diubah?

Pertanyaan 6 yang paling sering gagal: kalau poster yang sama bisa dipasang di PR lain, itu template.

## 7. Dua contoh brief

**PR #47, satu menu aksi dipakai dua jalur.** Fakta: di jalur desktop dan jalur sentuh, menu `⋯` dulu
dua menu terpisah; sekarang satu komponen; 9 berkas, 499 baris. Brief: judul "Dua menu, sekarang satu";
metafora dua laci yang berbeda isi lalu jadi satu laci dengan dua tarikan; angka "2 menu -> 1 menu".
Genre: kartu label.

**PR #60, chevron baris kartu.** Fakta: di base tidak ada panah di baris kartu, jadi kartu yang terpotong
tidak bisa dicapai; PR ini menambah panah prev/next yang hanya muncul di sisi yang masih ada isinya, dan
tidak muncul di baris yang muat. Bukti: diff menambah `openui-card-rail.tsx` 258 baris dan menghapus 0
baris. Brief: judul "Panah yang tidak membawa ke mana-mana" (kalau mau lebih tepat: "Kartu yang tadinya
tidak bisa dicapai"); metafora pintu yang sebelumnya tidak punya pegangan, sekarang punya pegangan yang
benar-benar membuka; angka "0 panah -> 1 panah". Genre: sticker.

## 8. Batas dan yang belum diputuskan

- Poster tidak boleh dibuat kalau tidak ada fakta yang bisa ditulis. Lebih baik `## Infografis` kosong
  dengan alasan daripada gambar yang mengarang.
- Perubahan yang tidak punya permukaan (skrip, CI, dokumen) tetap butuh poster, tapi isinya angka tes
  atau keadaan berkas, bukan tangkapan layar palsu.
- Belum diputuskan dan bukan wewenang agent: model gambar mana yang dipakai, biaya per PR, dan siapa
  yang memilih metafora. Tidak ada pemanggilan model berbayar tanpa persetujuan pemilik repo.
