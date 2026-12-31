# Standar body PR

Body PR di repo ini adalah salinan struktur body PR rujukan: `NousResearch/hermes-agent#180716`
(tknium1). Bukan tafsiran, bukan versi yang lebih rapi. Urutan bagian, panjang tiap bagian, dan
tempat gambarnya sama; yang berbeda hanya bahasanya (Indonesia) dan isi faktanya (PR kita).

Ringkasan aturannya untuk agent ada di `.github/AGENTS.md`. Angka gambar ada di
`pr-infographic-reference.md`.

## Urutan bagian

| # | Bagian | Isi | Panjang di rujukan |
|---|---|---|---|
| 1 | `**Singkatnya:**` | satu paragraf bahasa biasa: apa yang berubah bagi orang yang memakainya | 3-5 baris |
| 2 | `## Yang berubah` | daftar kalimat penuh, path berkas disebut di dalam kalimat | 3-6 poin, tiap poin 2-4 baris |
| 3 | `## Sebelum dan sesudah` | tabel keadaan sebelum/sesudah, lalu satu paragraf cara memverifikasinya | tabel 5-15 baris + 1 paragraf |
| 4 | `## Kredit dan kerja terkait` | penulis bagian sebelumnya, PR bertumpuk, PR yang harus mendarat lebih dulu | 1-2 paragraf |
| 5 | `## Yang tidak tercakup` | batas jujur: yang tidak ditangani, yang belum diuji, yang sengaja ditinggal | 5-10 poin |
| 6 | `## Tes` | perintah, jumlah lulus/gagal, head commit, nama check CI | 1-3 baris |
| 7 | `## Infografis` | gambar hasil generator, satu baris gambar | 1 gambar |

Tidak ada bagian `Files`, tidak ada `How to Test`, tidak ada `Checklist`. Di rujukan, path berkas
menyatu di bagian **Yang berubah** dan langkah pengujian menyatu di bagian **Tes**.

## Cara menulis tiap bagian

**Singkatnya.** Satu paragraf, dimulai dari yang dialami orang, bukan dari nama berkas. Kalimat
pertama menyebut keadaan lama dan keadaan baru dalam satu tarikan. Istilah teknis boleh, tapi bukan
kalimat pertama.

**Yang berubah.** Kalimat penuh, bukan potongan kata. Satu poin untuk satu perubahan, bukan satu poin
untuk satu berkas: satu perubahan yang menyentuh tiga berkas tetap satu poin, dan ketiga path-nya
disebut di dalam kalimat itu.

**Sebelum dan sesudah.** Tabel dengan tiga kolom: hal yang dibandingkan, keadaan di `main`, keadaan di
PR ini. Isinya keadaan, bukan ringkasan. Di bawah tabel, satu paragraf yang menyebut bagaimana tabel
itu dihasilkan (perintah apa, di lingkungan apa, siapa yang menjawab prompt). Untuk PR yang punya
permukaan, tabel potongan layar nyata menyusul sesudah paragraf itu: kolom kiri `main`, kolom kanan
PR ini, potongan asli tanpa digambar ulang.

**Kredit dan kerja terkait.** Kalau ada bagian yang ditulis orang lain lebih dulu, sebut namanya dan
PR asalnya. Kalau PR ini bertumpuk di atas PR lain, atau akan bentrok dengan PR lain, sebut nomornya
dan apa yang harus terjadi lebih dulu. Kalau tidak ada, tulis "tidak ada".

**Yang tidak tercakup.** Daftar batas. Yang paling berguna justru yang membuat pembaca berhenti
menebak: kasus yang sengaja tidak ditangani, jalur yang belum diuji, hal yang harus dikerjakan PR
lain. Jangan diisi pujian atau rencana.

**Tes.** Perintah yang benar-benar dijalankan, jumlah lulus dan gagal, dan head commit-nya. Check CI
disebut namanya. Yang tidak dijalankan ditulis sebagai tidak dijalankan, bukan dihilangkan.

**Infografis.** Satu gambar, hasil `scripts/ci/pr_infographic.py`, diunggah ke body sebagai lampiran
GitHub. Bentuknya di `pr-infographic-reference.md`.

## Aturan gambar

Gambar memuat lima hal, tidak lebih: baris repo dan nomor PR, badge verdict dengan skor 0-5, satu
baris apa yang berubah, panel sebelum/sesudah dari potongan nyata (kalau ada potongan), satu baris
dampak, satu baris bukti, dan kaki commit.

Yang tidak boleh ada di gambar:

- judul raksasa di atas segalanya;
- label bagian huruf besar semua (`APA YANG BERUBAH`, `KENA KE SIAPA`, `RISIKO`, `BUKTI`);
- meter risiko tiga kotak;
- daftar poin kalimat. Poin penjelasan adalah isi body bagian **Yang berubah**;
- diagram alur kerja generik (`PR dibuka -> fakta ditulis -> PNG dibuat`). Itu bukan isi PR.

Verdict hanya `MERGE` atau `JANGAN MERGE`, plus skor 0-5. `BUTUH`, `BUTUH SIAP REVIEW`, dan nilai
ketiga lainnya ditolak generator.

```
python scripts/ci/pr_infographic.py --schema                      # bentuk berkas fakta
python scripts/ci/pr_infographic.py --facts pr-84.json --out pr-84.png
```

Skor mengikuti arti yang sama dengan rujukan: 5 untuk siap merge dengan check hijau dan tanpa temuan,
4 untuk temuan kecil yang tidak menghalangi, 3 untuk masalah implementasi, 2 untuk bug berarti, 0-1
untuk masalah kritis. Skor adalah fakta yang ditulis di berkas fakta, bukan angka yang dihitung
gambar.

Panel sebelum/sesudah berisi keadaan nyata, dan bentuknya tergantung PR-nya:

- **PR yang punya permukaan** memakai tangkapan layar aplikasi yang benar-benar berjalan, atau
  potongan body PR sebelum dan sesudah.
- **PR yang tidak punya layar** (skrip, CI, data, dokumen) memakai nilai yang benar-benar berubah,
  ditulis besar di dalam panel: `NousResearch/hermes-agent` di kiri, `origin checkout` di kanan.
  Ini keputusan pemilik: gambar tanpa panel jatuh kembali jadi teks, dan teks itulah yang gambar ini
  gantikan.
- **Tidak pernah** gambar ulang, mock, kotak kosong bertanda silang, atau tangkapan layar yang
  direkayasa.

Satu panel membawa satu isi: `image` untuk potongan, `value` untuk nilai, tidak keduanya. Dua panel
dalam satu gambar harus sejenis. Nilai dibatasi lima kata dan 64 karakter untuk kedua panel, supaya
masih terbaca sekali lihat.

Gambar tidak pernah di-commit: `scripts/ci/check_infographic_images.py` menggagalkan build kalau ada
gambar infografis yang terlacak git. Satu-satunya gambar di repo adalah gambar rujukan di
`docs/engineering/assets/`, yang bukan keluaran PR mana pun.
