<!--
  Body standar. Dua bagian wajib: paragraf "In plain words" dan gambar di "Infographic". Sisanya
  dipakai sesuai besar perubahan — body yang mengisi semua bagian untuk perubahan tiga baris lebih
  sulit dibaca daripada body yang mengisi yang perlu. Bagian yang ada tetap diperiksa: tidak boleh
  kosong, dan tabelnya harus berisi baris data.

  Urutan dan nama bagiannya disalin dari body PR teknium1 di NousResearch/hermes-agent (#181339,
  #181471, #181460, #181438, #181436, #181354, #181353). Judul bagian tetap Inggris seperti
  rujukannya; isi tiap bagian Bahasa Indonesia penuh.

  Bahasanya bahasa biasa, bukan jargon. Pembaca body ini orang yang memakai produknya, bukan yang
  menulis kodenya. Nama berkas, selector, dan nama fungsi boleh muncul di tabel sebagai rujukan; di
  kalimat penjelas, yang ditulis adalah apa yang berubah buat orangnya.
-->

**In plain words:** Apa yang pembaca lihat sebelum dan sesudah perubahan ini, untuk siapa, dan apa
yang sengaja tidak berubah. Bahasa biasa: apa yang berubah buat orang yang memakainya, bukan nama
fungsi.

## What changed

- Satu baris per perubahan, dalam bahasa biasa: apa yang sekarang berbeda buat orang yang memakai.
  Nama berkas boleh disebut di ujung baris sebagai rujukan, bukan sebagai isi kalimatnya.

## Before and after

| Bagian | base | this PR |
|---|---|---|
| nama berkas, komponen, selector, atau perintah | nilai sebelum | nilai sesudah |

Potret keadaan sebelum dan sesudah, opsional: wajib diisi kalau perubahan ini kelihatan (UI, template,
halaman, keluaran terminal). Kalau tidak ada yang kelihatan, tulis `tidak ada` beserta satu alasan
singkat.

| base | this PR |
|---|---|
| potret keadaan sebelum | potret keadaan sesudah |

## Cause

- Kalau akar masalahnya tidak kelihatan dari diff, tulis di sini dalam bahasa biasa: apa yang salah
  buat pemakainya, dan kenapa perbaikan yang ini yang dipilih.

## Tests

- Apa yang dibuktikan tes ini, dalam bahasa biasa. Nama berkas tes boleh disebut sekali di kurung.
  Jangan menulis nama fungsi tesnya sebagai penjelas.

## Limits

- Batas yang jujur: apa yang tidak dijalankan, apa yang tidak diubah, apa yang bergantung pada hal
  lain.

## Decision

- Pilihan yang diambil di PR ini dan alasannya, satu baris per keputusan, bahasa biasa.

## Infographic

Satu gambar, hasil `scripts/ci/pr_infographic.py`, diunggah ke body sebagai lampiran GitHub. Di
bawahnya satu baris: `digambar untuk head <sha-pendek>`.
