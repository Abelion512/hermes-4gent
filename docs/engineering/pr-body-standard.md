# Standar body PR

Body PR di repo ini mengikuti body PR #84 di repo ini. Urutan bagiannya disalin dari
`NousResearch/hermes-agent#180716` (teknium1); panjang dan cara menulisnya disalin dari #84, bukan dari
versi panjang rujukan. Yang berbeda dari #84 hanya bahasanya kalau PR-nya bukan bahasa Indonesia, dan
isi faktanya.

Contoh hidupnya body PR #84, disalin utuh di `pr-infographic-reference.md`. Ringkasan aturannya untuk
agent ada di `.github/AGENTS.md`. Angka gambar ada di `pr-infographic-reference.md`.

## Bahasa

Body ditulis untuk orang yang memakai produknya, bukan yang menulis kodenya.

- Kalimat penjelas — **Singkatnya**, **Yang berubah**, **Sebab**, **Keputusan**, dan baris akibat di
  infografis — memakai bahasa biasa: apa yang sekarang berbeda buat orangnya.
- Nama berkas, selector, nama fungsi, dan angka boleh muncul di tabel sebagai rujukan. Itu data,
  bukan penjelasan.
- **Tes** menulis apa yang dibuktikan, bukan nama fungsi tesnya. Nama berkas tes boleh disebut sekali
  di dalam kurung.
- Jargon yang tidak bisa dihindari dijelaskan dalam tujuh kata di tempatnya, bukan di catatan kaki.

## Urutan bagian

Dua bagian wajib di setiap PR: paragraf pembuka `**Singkatnya:**` di awal dan `## Infografis` di
akhir. Bagian lain dipakai sesuai besar perubahan; yang ada tetap diperiksa isinya.

| # | Bagian | Wajib | Isi |
|---|---|---|---|
| 1 | `**Singkatnya:**` | ya | keadaan lama, keadaan baru, siapa yang tidak terpengaruh, plus tabel ringkas |
| 2 | `## Yang berubah` | tidak | satu baris per perubahan, path disebut di dalam barisnya |
| 3 | `## Sebab` | tidak | akar masalah yang tidak kelihatan dari diff |
| 4 | `## Tangkapan layar` | tidak | potret sebelum/sesudah, atau `tidak ada` beserta alasannya |
| 5 | `## Tes` | tidak | perintah, jumlah lulus/gagal, head commit |
| 6 | `## Keputusan` | tidak | pilihan yang diambil di PR ini dan alasannya |
| 7 | `## Yang tidak tercakup` | tidak | batas jujur: yang belum diuji, yang sengaja ditinggal |
| 8 | `## Infografis` | ya | gambar nyata plus SHA head yang digambarnya |

Body yang masih memakai template lama tetap lolos: `## Sebelum dan sesudah` dan `## Kredit dan kerja
terkait` boleh ada, dan isinya diperiksa seperti bagian lain. Yang tidak boleh: tabel yang isinya
masih baris contoh template, karena baris itu menjelaskan template, bukan perubahannya.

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

**Infografis.** Satu gambar, diunggah ke body sebagai lampiran GitHub, dan body menyebut SHA head
yang digambar. Bentuknya di `pr-infographic-reference.md`.

Isinya bukti nyata, bukan ringkasan:
- PR yang punya permukaan: potret aplikasi yang benar-benar berjalan, sebelum dan sesudah.
- PR tes, CI, dokumen, atau backend: potret bukti jalannya tes — terminal yang menunjukkan tes lulus,
  atau aplikasi yang menjalankan perilaku yang diuji. Bukan tabel nilai, bukan tulisan.

Di bawah gambar ada satu baris: `digambar untuk head <sha-pendek>`. SHA tidak dicetak di dalam gambar
(PR rujukan tidak satu pun mencetaknya); yang menyebut commit adalah body, dan gate yang membacanya.

Gate menolak tiga hal: bagian gambar yang kosong atau hanya tulisan, URL gambar yang mati (404/410),
dan baris `digambar untuk head` yang menunjuk commit selain head saat itu. Yang terakhir itu yang
menahan merge: gambar adalah bukti untuk satu commit, jadi begitu ada push baru, gambarnya dibuat ulang
untuk head baru dan barisnya ikut diperbarui sebelum PR-nya bisa masuk.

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
