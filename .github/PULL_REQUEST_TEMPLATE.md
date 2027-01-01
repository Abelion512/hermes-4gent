<!--
  Body standar. Urutannya tetap, dan gate `Body fills the template` menolak body yang melewatkan
  salah satu bagian wajib, mengosongkannya, atau menulis tabel tanpa baris data.
  "Kredit dan kerja terkait" opsional: tulis kalau ada kerja sebelumnya yang jadi dasar PR ini.
-->

**Singkatnya:** Apa yang pembaca lihat sebelum dan sesudah perubahan ini, untuk siapa, dan apa yang
sengaja tidak berubah. Kalau ada pengukuran, sebutkan di mana diukur dan dengan apa.

| Bagian | base | PR ini |
|---|---|---|
| nama berkas, komponen, selector, atau perintah | nilai sebelum | nilai sesudah |

## Yang berubah

- Satu baris per perubahan: nama berkas atau komponen, apa yang berubah, dan sebabnya kalau tidak
  kelihatan dari diff.

## Tangkapan layar

Gambar keadaan sebelum dan sesudah untuk perubahan yang terlihat. Perubahan yang tidak punya
permukaan (skrip, CI, data, dokumen) menulis `tidak ada` beserta alasannya.

## Tes

- Tes baru: nama berkas dan perilaku yang dikuncinya, termasuk kasus yang gagal tanpa perubahan ini.
- Tes yang disesuaikan, dan jumlah yang lulus kalau dijalankan.

## Keputusan

- Pilihan yang diambil di PR ini dan alasannya, satu baris per keputusan.

## Yang tidak tercakup

- Batas yang jujur: apa yang tidak dijalankan, apa yang tidak diubah, apa yang bergantung pada hal
  lain.

## Kredit dan kerja terkait

tidak ada

## Infografis

Satu gambar, hasil `scripts/ci/pr_infographic.py`, diunggah ke body sebagai lampiran GitHub.
