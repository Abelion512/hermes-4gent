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

**Infografis.** Satu gambar, diunggah ke body sebagai lampiran GitHub. Di bawahnya satu baris:
`digambar untuk head <sha-pendek>`, supaya jelas gambar itu bukti untuk commit yang mana.

Gate menolak tiga hal: bagian gambar yang kosong atau tanpa gambar, URL gambar yang mati (404/410),
dan baris `digambar untuk head` yang menunjuk commit selain head saat itu. Yang terakhir itu yang
menahan merge: gambar adalah bukti untuk satu commit, jadi begitu ada push baru, gambarnya dibuat ulang
untuk head baru dan barisnya ikut diperbarui sebelum PR-nya bisa masuk.

Bentuk gambarnya tidak diatur di sini.

