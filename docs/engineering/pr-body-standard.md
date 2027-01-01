# Standar body PR

Body PR di repo ini mengikuti body PR #84 di repo ini. Urutan bagiannya disalin dari
`NousResearch/hermes-agent#180716` (teknium1); panjang dan cara menulisnya disalin dari #84, bukan dari
versi panjang rujukan. Yang berbeda dari #84 hanya bahasanya kalau PR-nya bukan bahasa Indonesia, dan
isi faktanya.

Contoh hidupnya body PR #84, disalin utuh di `pr-infographic-reference.md`. Ringkasan aturannya untuk
agent ada di `.github/AGENTS.md`. Angka gambar ada di `pr-infographic-reference.md`.

## Urutan bagian

| # | Bagian | Isi | Panjang di body kita |
|---|---|---|---|
| 1 | `**Singkatnya:**` | keadaan lama, keadaan baru, siapa yang tidak terpengaruh | 2 baris |
| 2 | `## Yang berubah` | daftar satu baris per perubahan, path disebut di dalam barisnya | 3-5 poin |
| 3 | `## Sebelum dan sesudah` | tabel keadaan sebelum/sesudah, tanpa paragraf pengantar | tabel 5-8 baris |
| 4 | `## Kredit dan kerja terkait` | penulis bagian sebelumnya, PR yang harus mendarat lebih dulu | 1-2 baris |
| 5 | `## Yang tidak tercakup` | batas jujur: yang belum diuji, yang sengaja ditinggal | 3-4 poin |
| 6 | `## Tes` | perintah, jumlah lulus/gagal, head commit | 1-2 baris |
| 7 | `## Infografis` | gambar hasil generator, satu baris gambar | 1 gambar |

Tidak ada bagian `Files`, tidak ada `How to Test`, tidak ada `Checklist`. Di rujukan, path berkas
menyatu di bagian **Yang berubah** dan langkah pengujian menyatu di bagian **Tes**.

## Aturan panjang

- Tiap bagian maksimal 2 baris kalimat prosa. Bukan paragraf.
- Kalau isinya lebih panjang dari itu, ubah jadi daftar: satu baris per poin.
- Satu kalimat satu ide. Tanpa anak kalimat berlapis, tanpa kalimat sambung yang menjelaskan kalimat
  sebelumnya.
- Total body di bawah 40 baris, termasuk judul bagian dan tabel.

## Cara menulis tiap bagian

**Singkatnya.** Dua baris. Kalimat pertama: keadaan lama dan keadaan baru. Kalimat kedua: siapa yang
tidak terpengaruh.

**Yang berubah.** Daftar, satu baris per poin. Satu poin satu perubahan, bukan satu berkas. Path
disebut di dalam barisnya.

**Sebelum dan sesudah.** Tabel tiga kolom: hal, keadaan di `main`, keadaan di PR ini. Isinya keadaan,
bukan ringkasan. Tanpa paragraf pengantar.

**Kredit dan kerja terkait.** Satu atau dua baris: siapa menulis apa lebih dulu, PR mana yang harus
mendarat dulu. Kalau tidak ada, tulis tidak ada.

**Yang tidak tercakup.** Daftar batas, satu baris per poin: yang belum diuji, yang sengaja ditinggal,
yang jadi PR lain.

**Tes.** Perintah yang benar-benar dijalankan, jumlah lulus dan gagal, head commit. Yang tidak
dijalankan ditulis sebagai tidak dijalankan.

**Infografis.** Satu gambar, hasil `scripts/ci/pr_infographic.py`, diunggah ke body sebagai lampiran
GitHub. Bentuknya di `pr-infographic-reference.md`.

## Aturan gambar

Gambar memuat, berurutan dari atas: SHA pendek head PR di pojok kanan atas dengan `PR #nomor` kecil
di kiri atas, judul satu baris, panel sebelum/sesudah, meter risiko tiga kotak, dan satu baris bukti
angka. Nama repo tidak ditulis lagi di gambar: PR-nya memang di repo itu, dan SHA tidak diulang di
kaki.

Yang tidak boleh ada di gambar:

- judul raksasa di atas segalanya;
- label bagian huruf besar semua (`APA YANG BERUBAH`, `KENA KE SIAPA`, `RISIKO`, `BUKTI`);
- baris kalimat dampak. Dampak dibaca dari meter risiko, jadi tidak ada "Dampaknya rendah ..." di
  gambar; levelnya satu dari `rendah`, `sedang`, `tinggi`, dan yang aktif terisi penuh;
- daftar poin kalimat. Poin penjelasan adalah isi body bagian **Yang berubah**;
- diagram alur kerja generik (`PR dibuka -> fakta ditulis -> PNG dibuat`). Itu bukan isi PR.

Gambar tidak memuat verdict: tidak ada badge, tidak ada skor. Verdict hanya ada di komentar Stronsium
di thread PR, jadi gambar tidak menghitungnya sendiri. Field `verdict`, `score`, dan `repo` ditolak
generator kalau ada di berkas fakta.

```
python scripts/ci/pr_infographic.py --schema                      # bentuk berkas fakta
python scripts/ci/pr_infographic.py --facts pr-84.json --out pr-84.png
```

Angka 0-5 dari rujukan tidak dipakai: angka itu tidak menambah apa pun yang bisa dibaca pembaca, dan
keputusannya sudah ada di komentar Stronsium. Kalau CI belum hijau, itu masuk body bagian **Tes**, bukan gambar.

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
