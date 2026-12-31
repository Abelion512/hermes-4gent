<!-- Urutan bagian di bawah ini disalin dari body PR rujukan (teknium1, NousResearch/hermes-agent
     #180716): Singkatnya, Yang berubah, Sebelum dan sesudah, Kredit dan kerja terkait, Yang tidak
     tercakup, Tes, Infografis. Jangan menambah, membuang, atau menukar urutannya.
     Aturan panjangnya: docs/engineering/pr-body-standard.md
     Bentuk gambarnya: docs/engineering/pr-infographic-reference.md -->

**Singkatnya:** <!-- Satu paragraf, bahasa biasa: apa yang berubah bagi orang yang memakai ini,
sebelum dan sesudahnya. Sebut istilah teknisnya kalau memang perlu, tapi jangan mulai dari situ. -->



## Yang berubah

<!-- Kalimat penuh, bukan potongan. Sebut path berkasnya di dalam kalimat itu. Satu poin untuk satu
     perubahan, bukan satu poin untuk satu berkas. -->

-

## Sebelum dan sesudah

<!-- Tabel keadaan, bukan ringkasan: satu baris untuk satu hal yang berubah. Untuk PR yang punya
     permukaan, tambahkan tabel potongan layar nyata sesudah tabel ini.
     PR tanpa permukaan: tulis apa yang dibandingkan dan dengan cara apa. -->

| Hal | Sebelum | Sesudah |
|---|---|---|
|  |  |  |

## Kredit dan kerja terkait

<!-- Siapa yang menulis bagian ini lebih dulu, PR lain yang bertumpuk, PR yang harus mendarat lebih
     dulu atau belakangan. Tulis "tidak ada" kalau memang tidak ada. -->

## Yang tidak tercakup

<!-- Batas jujur: apa yang tidak ditangani PR ini, apa yang belum diuji, apa yang sengaja
     ditinggal. Daftar ini yang membuat pembaca tidak perlu menebak. -->

-

## Tes

<!-- Perintah yang benar-benar dijalankan, jumlah lulus/gagal, dan head commit-nya. Check CI yang
     berjalan di commit ini disebut namanya. Yang tidak dijalankan ditulis sebagai tidak dijalankan. -->

## Infografis

<!-- Hasil generator, diunggah ke body (URL lampiran GitHub), tidak pernah di-commit.
     python scripts/ci/pr_infographic.py --schema
     python scripts/ci/pr_infographic.py --facts fakta.json --out pr-<nomor>.png -->

![Infografis PR #<nomor>](<url-lampiran-github>)
