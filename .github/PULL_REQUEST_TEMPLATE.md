<!--
  Body standar. Dua bagian wajib: paragraf "Singkatnya" dan gambar di "Infografis". Sisanya dipakai
  sesuai besar perubahan — body yang mengisi semua bagian untuk perubahan tiga baris lebih sulit
  dibaca daripada body yang mengisi yang perlu. Bagian yang ada tetap diperiksa: tidak boleh kosong,
  dan tabelnya harus berisi baris data.

  Bahasanya bahasa biasa, bukan jargon. Pembaca body ini orang yang memakai produknya, bukan yang
  menulis kodenya. Nama berkas, selector, dan nama fungsi boleh muncul di tabel sebagai rujukan; di
  kalimat penjelas, yang ditulis adalah apa yang berubah buat orangnya.
-->

**Singkatnya:** Apa yang pembaca lihat sebelum dan sesudah perubahan ini, untuk siapa, dan apa yang
sengaja tidak berubah. Bahasa biasa: apa yang berubah buat orang yang memakainya, bukan nama fungsi.

| Bagian | base | PR ini |
|---|---|---|
| nama berkas, komponen, selector, atau perintah | nilai sebelum | nilai sesudah |

## Yang berubah

- Satu baris per perubahan, dalam bahasa biasa: apa yang sekarang berbeda buat orang yang memakai.
  Nama berkas boleh disebut di ujung baris sebagai rujukan, bukan sebagai isi kalimatnya.

## Sebab

- Kalau akar masalahnya tidak kelihatan dari diff, tulis di sini dalam bahasa biasa: apa yang salah
  buat pemakainya, dan kenapa perbaikan yang ini yang dipilih.

## Tangkapan layar

Gambar keadaan sebelum dan sesudah untuk perubahan yang terlihat. Perubahan yang tidak punya
permukaan (skrip, CI, data, dokumen) menulis `tidak ada` beserta alasannya.

## Tes

- Apa yang dibuktikan tes ini, dalam bahasa biasa. Nama berkas tes boleh disebut sekali di kurung.
  Jangan menulis nama fungsi tesnya sebagai penjelas.

## Keputusan

- Pilihan yang diambil di PR ini dan alasannya, satu baris per keputusan, bahasa biasa.

## Yang tidak tercakup

- Batas yang jujur: apa yang tidak dijalankan, apa yang tidak diubah, apa yang bergantung pada hal
  lain.

## Infografis

Satu gambar, hasil `scripts/ci/pr_infographic.py`, diunggah ke body sebagai lampiran GitHub. Di
bawahnya satu baris: `digambar untuk head <sha-pendek>`.
