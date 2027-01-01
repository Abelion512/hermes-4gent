# Rujukan poster infografis PR

Gambar di body PR menyalin poster teknium1 di `NousResearch/hermes-agent`, bukan render generator kita.
Dokumen ini ditulis ulang 1 Jan 2027 dari 34 PR yang saya buka pikselnya, bukan dari judul bagian.

- Bahan: 34 PR teknium1, 91 berkas media (37 PNG poster, 49 PNG screenshot, 5 MP4 contoh video).
- Diunduh ke `/downloads/prs/<nomor-pr>/`; nama berkas aslinya dipertahankan.
- Yang diukur: kanvas, pita judul, pita angka, warna latar. Yang tidak bisa dipisahkan dari ilustrasi
  tidak saya tulis sebagai angka.

## 1. Bentuk berkas

| Sifat | Nilai | Bukti |
|---|---|---|
| Kanvas poster | 1024 x 1024 px | 34 dari 34 PR |
| Jumlah poster per PR | 1 | 34 PR; pengecualian PR rilis model: 181405 (4), 181406 (3), 181407 (4) |
| Bukan poster | 1024x576, 576x1024, 1536x2720 | 181405, 181406: isinya contoh keluaran model, bukan poster PR |
| Screenshot nyata | 49 berkas di 11 PR | 181342 (10), 181410 (8), 181438 (7), 181364 (6), 181346 (4), 181334 (3), 181354 (3), 181340 (2), 181349 (2), 181352 (2), 181363 (2) |
| PR poster saja, tanpa screenshot | 23 dari 34 | sisa |

Screenshot selalu pasangan `main` dan `head`, jendela yang sama, satu bagian kecil yang berubah.
Contoh 181349: `main-end.png` dan `head-end.png`, 1356x847, satu baris berubah dari
`/end - error…` jadi `/end · Session closed for today`.

## 2. Angka hasil ukur (sampel yang bisa dipisahkan dari ilustrasi)

Diukur dengan profil baris pada crop x=40..984, ambang 2% lebar kolom.

| PR | Yang diukur | Nilai |
|---|---|---|
| 181335 | pita judul dua baris | mulai y=76, baris 1 setinggi 54 px, baris 2 setinggi 35 px |
| 181388 | judul + kicker | kicker y=4..14 (11 px), judul y=34..100 (67 px) |
| 181427 | judul | y=25..99 (75 px, termasuk subjudul satu baris) |
| 181436 | judul | y=44..81 (38 px) |
| 181353 | judul | y=0..69 (70 px), baris kedua y=88..169 (82 px) |
| 181418 | blok judul tiga baris | tiga pita 272 px, 307 px, 30 px; blok berakhir di y=584 |
| 181427 | latar | krem `#f9e8c6`, bingkai di y=0..8 |
| 181436 | latar | krem `#f1e3d0` |
| 181335 | latar | putih `#fefefe` |
| 181418 | latar | hitam `#060606` |
| 181363 | latar | biru `#001a77` |

Kesimpulan angka: **tidak ada satu ukuran judul.** Tinggi huruf judul di enam poster yang terukur
38, 54, 67, 70, 75, dan 272-307 px. Rentangnya tujuh kali. Jadi "satu ukuran judul untuk semua poster"
bukan sifat rujukan ini; itu sifat template.

## 3. Struktur yang berulang di 34 poster

Urutan dari atas ke bawah, dengan jumlah poster yang memakainya:

1. **Judul satu klaim** (34/34). Kalimat bahasa manusia tentang akibatnya, bukan judul PR.
   Contoh: "Linux updates no longer fetch the whole app again for every changed part" (181335),
   "Your linked device shows as used once a day" (181338), "A sidebar that tells the truth" (181342).
2. **Panel gambar** (34/34). Dua panel sebelum/sesudah (27 poster) atau grid 2x2 (181341, 181410,
   181427, 181428). Tiap panel berisi gambar benda atau adegan, bukan kotak berisi teks.
3. **Satu angka dampak**, kalau perubahannya punya angka (11 poster yang saya hitung: 181334, 181335, 181337, 181339, 181363, 181364, 181388, 181406, 181407, 181436, 181437). 3.895,5 MB -> 141,6 MB
   (181335), 1.436 -> 0 (181363), 26 of 26 (181364), 75 s -> 5 s (181437).
4. **Wordmark** "Nous Research" di kaki (34/34).
5. **Tidak ada**: nomor PR, SHA, badge verdict, meter risiko, daftar berkas, tabel, skor (0/34).

## 4. Daftar gaya yang saya temukan

| Gaya | PR | Ciri yang terlihat |
|---|---|---|
| Papan tulis kapur | 181334, 181437 | papan hitam/hijau, kapur putih, garis bawah berwarna, tulisan tangan |
| Etsa / ukiran klasik | 181336, 181363, 181388, 181404 | garis rapat satu warna di atas kertas, ornamen, bingkai ganda |
| Blueprint / sketsa teknis | 181337, 181346, 181436 | latar biru atau kertas, garis ukur, panah, potongan mesin |
| Risograph / koran | 181340, 181407 | halftone titik, tinta terbatas, huruf koran |
| Komik pop-art | 181342, 181344, 181349, 181356, 181372, 181438 | panel bergaris tebal, warna tabrak, ledakan, foto dicampur gambar |
| Neon arkade / synthwave | 181338, 181364, 181403, 181406 | latar gelap, ungu-magenta-cyan, grid dan glow |
| Grid ikon flat | 181427, 181428 | empat kotak warna tegas, ikon tebal, label di dalam kotak |
| Tipografi brutalist | 181418 | huruf raksasa memenuhi kanvas, dua warna, satu kata disorot |
| Kartu label / papan kayu | 181339, 181341, 181352, 181401 | papan gantung, lencana, tombol dan dial, bingkai tebal |
| Ukiyo-e | 181354 | gelombang kayu, kertas washi, kapsul judul bertepi |
| Panel kontrol retro | 181395 | ruang kendali, layar kecil, tombol fisik, lampu indikator |
| Manga / anime | 181410 | panel manga hitam-putih, tokoh, kotak dialog |

Dua poster berbagi gaya yang sama dan berurutan (181427 dan 181428, grid ikon flat). Jadi aturannya
bukan "setiap PR harus beda gaya", tapi "gaya dipilih menurut jenis perubahan".

## 5. Aturan pemilihan gaya

| Jenis perubahan | Genre yang dipakai rujukan | Contoh PR |
|---|---|---|
| Yang terlihat di layar (UI, desktop, TUI) | ruang atau benda yang berubah: jendela, panel, papan tombol | 181334, 181403, 181410, 181436 |
| Angka, ukuran, biaya, waktu | poster data satu perbandingan besar | 181335, 181363, 181364, 181437 |
| Keamanan, izin, rahasia | dokumen, dossier, kunci, stempel | 181336, 181353, 181388 |
| Proses, CI, alur kerja | papan tulis, blueprint, jadwal | 181436, 181437 |
| Rilis model atau alat baru | sampul rilis, atau contoh keluaran modelnya sendiri | 181406, 181407, 181405 |
| Perbaikan kecil satu perilaku | kartu label atau sticker, bukan poster penuh | 181427, 181428 |
| Percakapan, pesan, balasan | komik atau ukiyo-e: dua keadaan orang/objek | 181342, 181344, 181354 |
| Tema dan tampilan aplikasi | grid label dengan empat keadaan | 181341 |
| Data yang harus dibaca sebagai dokumen | koran atau risograph | 181340 |

## 6. Kenapa dokumen versi lama salah

Versi sebelumnya dokumen ini menyatakan bentuk gambar diambil dari "render PR #25" di repo kita, dan
teknium1 hanya dipakai untuk urutan bagian body. Itu benar sebagai catatan sejarah, dan itu juga
sebabnya generator tidak pernah menyalin satu poster teknium1 pun.

Tiga hal yang dulu dianggap bagian rujukan (judul raksasa, label huruf besar semua, meter risiko)
tidak ada di 34 poster ini. Yang benar-benar ada di rujukan: satu klaim, satu metafora bergambar, satu
angka dampak, wordmark.

## 7. Batas dokumen ini

- Tinggi huruf hanya terukur di 6 poster; 28 lainnya crop-nya bercampur ilustrasi sehingga angkanya
  tidak bisa dipisahkan tanpa menebak.
- 49 screenshot tidak dibuka satu per satu. Tiga pasang yang saya buka (181349, 181334, 181354)
  semuanya tangkapan aplikasi nyata, bukan mockup.
- Saya tidak tahu apakah poster dibuat model gambar, digambar tangan, atau dirakit; yang bisa
  dibuktikan hanya isinya. Yang jelas bukan template: ukuran huruf, palet, dan objeknya berubah tiap PR.
