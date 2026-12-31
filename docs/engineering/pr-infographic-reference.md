# Rujukan gambar infografis PR

Gambar di body PR menyalin satu rujukan, bukan didesain ulang. Rujukan utamanya sekarang PR #84 di
repo ini: gambarnya dan body-nya, persis seperti yang mendarat.

- Gambar acuan: [`assets/pr-infographic-example.png`](assets/pr-infographic-example.png) — hasil
  `scripts/ci/pr_infographic.py` untuk PR #84, 1200x749 px.
- Body acuan: PR #84, 37 baris, disalin utuh di bagian **Contoh body** di bawah.
- Asal bentuknya: `NousResearch/hermes-agent#180716` (teknium1) untuk urutan bagian body, dan render
  PR #25 untuk bentuk gambar (sekarang di bagian **Riwayat**).

## Angka hasil ukur

Diukur dari piksel gambar rujukan, bukan dari ingatan.

| Ukuran | Nilai |
|---|---|
| kanvas | 1200 px lebar, 749 px tinggi (dengan panel, tanpa judul panjang) |
| margin kiri dan kanan | 76 px |
| lebar kolom isi | 1048 px |
| panel sebelum/sesudah | 464 x 214 px, dua panel |
| jarak antar panel | 120 px |
| garis pemisah bagian | 1 px, `#D9D9D9` |
| latar | `#FFFFFF` |
| teks utama | `#111111` |
| teks meta dan kaki | `#767676` |
| satu warna aksen | `#0B57D0`, hanya untuk badge verdict |
| teks nomor PR | 20 px |
| badge verdict | 22 px tebal, putih di atas aksen, tinggi 40 px, sudut 9 px, di pojok kanan atas |
| baris apa yang berubah | 34 px tebal |
| label panel | 20 px tebal |
| meter risiko | tiga kotak, tinggi 46 px, jarak 12 px, sudut 8 px, label 22 px, kata `risiko` 18 px |
| baris bukti | 22 px |
| kaki commit | 19 px |
| tanda silang (kiri) | 20 px, `#767676`, tebal 4 px |
| tanda centang (kanan) | 20 px, `#111111`, tebal 5 px |
| panah antar panel | garis 3 px, kepala segitiga 16x16 px |
| font | Virgil (Excalidraw), satu berkas, dibundel di `scripts/ci/assets/` |

## Urutan dari atas ke bawah

1. Badge verdict di pojok kanan atas — `MERGE` atau `JANGAN MERGE`, tanpa skor.
2. `PR #nomor` — 20 px, abu-abu, di kiri atas sebaris dengan badge.
3. Satu baris apa yang berubah — 34 px tebal, judul.
4. Panel sebelum/sesudah: label pendek bertanda silang di kiri, bertanda centang di kanan, dua
   kotak bersebelahan, panah di antaranya. Isinya potongan layar nyata untuk PR yang punya
   permukaan, atau nilai yang benar-benar berubah untuk PR yang tidak punya layar.
5. Meter risiko: tiga kotak sejajar `rendah` / `sedang` / `tinggi`, yang aktif terisi penuh, dua
   lainnya garis tepi saja, dengan satu kata kecil `risiko` di atasnya. Baris kalimat dampak tidak
   dipakai; dampak dibaca dari meter.
6. Satu baris bukti — 22 px.
7. Kaki: SHA commit saja — 19 px, abu-abu. Nama repo tidak diulang; PR-nya memang di repo itu.

## Yang dibuang dari rujukan, atas permintaan pemilik

| Ada di rujukan | Sekarang |
|---|---|
| judul raksasa `BUTUH SIAP REVIEW` setinggi 90 px | badge kecil `MERGE` di pojok kanan atas |
| label huruf besar semua: `APA YANG BERUBAH`, `KENA KE SIAPA`, `RISIKO`, `BUKTI` | dihapus; isinya jadi kalimat biasa |
| meter risiko tiga kotak (rendah/sedang/tinggi) | dipakai lagi: yang aktif terisi penuh, tanpa label huruf besar |
| kotak kosong bertanda silang sebagai pengganti gambar | panel berisi potongan nyata, atau nilai yang benar-benar berubah kalau PR tidak punya layar |

Yang tetap dipertahankan dari rujukan: urutan bagian, margin 76 px, dua panel bersebelahan dengan
tanda silang dan centang, panah di antaranya, meter risiko tiga kotak, satu warna aksen, kaki commit,
dan font Virgil.

## Padanan bagian body rujukan dan template kita

| Body rujukan (`#180716`) | Template kita (`.github/PULL_REQUEST_TEMPLATE.md`) | Catatan |
|---|---|---|
| `**In plain words:**` | `**Singkatnya:**` | 2 baris: keadaan lama, keadaan baru, siapa yang tidak terpengaruh |
| `## What changed` | `## Yang berubah` | daftar, satu baris per perubahan, path di dalam barisnya |
| `## Before and after` | `## Sebelum dan sesudah` | tabel keadaan, tanpa paragraf pengantar |
| `## Credit and related work` | `## Kredit dan kerja terkait` | 1-2 baris: penulis sebelumnya, PR bertumpuk |
| `## Not covered` | `## Yang tidak tercakup` | daftar batas, satu baris per poin |
| `## Tests` | `## Tes` | 1-2 baris: perintah, jumlah lulus/gagal, head commit |
| `## Infographic` | `## Infografis` | gambar di akhir body, sama seperti rujukan |

Tidak ada bagian tambahan di kedua sisi. Rujukan tidak punya `Files`, `How to Test`, atau
`Checklist`, jadi template kita juga tidak.

## Bentrok dengan elemen Greptile, dan mana yang menang

Komentar review Greptile di PR-PR rujukan memuat: skor keyakinan 0-5, baris dampak, daftar temuan
berchip P1/P2/P3, ringkasan, dan diagram mermaid. Aturan pemilik menang di empat tempat:

| Elemen Greptile | Di gambar kita |
|---|---|
| skor keyakinan 0-5 | dibuang: angka tanpa arti bagi pembaca, verdict sudah menyatakan keputusan |
| baris dampak | diganti meter risiko tiga kotak |
| daftar temuan P1/P2/P3 | tidak masuk gambar; temuan adalah isi body dan komentar review |
| diagram mermaid (alur kerja) | diganti panel sebelum/sesudah dari potongan nyata |

Greptile tidak pernah mengunggah berkas gambar: yang terlihat di PR adalah badge SVG dan blok mermaid
yang dirender GitHub. Karena itu gambar yang disalin adalah render kita sendiri, dan acuannya sekarang
PR #84.

## Contoh body

Body PR #84 apa adanya, 37 baris. Ini yang disalin PR lain: urutan bagian, panjang tiap bagian, dan
cara menulisnya.

```markdown
**Singkatnya:** Dialog update selalu membaca changelog dari `NousResearch/hermes-agent`, bukan dari repo yang dipakai checkout.
Sekarang checkout yang berjalan yang menentukan asalnya; aplikasi terpaket tetap upstream.

## Yang berubah

- `apps/desktop/electron/updater/repository-remote.ts` (baru): membaca `owner/repo` dari `[remote "origin"]` checkout.
- `apps/desktop/src/lib/update-notes.ts`: halaman rilis, compare, daftar commit, dan changelog ikut repo itu.
- `apps/desktop/electron/updater/checkout.ts` dan `index.ts`: mengisi `status.repository` saat checkout diperiksa.
- Tes baru: `apps/desktop/src/lib/update-notes.test.ts` dan `apps/desktop/electron/updater/repository-remote.test.ts`.

## Sebelum dan sesudah

| Hal | Sebelum (`main`) | PR ini |
|---|---|---|
| Asal changelog | `NousResearch/hermes-agent` | origin checkout, kalau GitHub |
| Tautan "See all changes" | halaman rilis upstream | halaman rilis fork |
| Compare dan daftar commit | upstream | fork |
| Aplikasi terpaket, origin bukan GitHub | upstream | tetap upstream |

## Kredit dan kerja terkait

Tidak ada bagian dari PR lain. Tidak ada environment variable baru.

## Yang tidak tercakup

- `pnpm typecheck` dan `pnpm lint` belum dijalankan; jalurnya CI.
- Aplikasi terpaket tidak punya checkout, jadi tetap upstream.
- Origin bukan GitHub tidak dibaca.

## Tes

`npx vitest run apps/desktop/src/lib/update-notes.test.ts apps/desktop/electron/updater/repository-remote.test.ts` di sandbox: 32 lulus, 0 gagal, head `b45d5f9`.
Dibalik ke konstanta upstream, 4 tes gagal; berkas dipulihkan, 26/26 lulus lagi.

## Infografis

![Infografis PR #84](URL-LAMPIRAN-GAMBAR-BELUM-DIPASANG)
```

## Riwayat

- `assets/pr-infographic-reference.png` (render generator lama, PR #25, 1200x1052 px) adalah acuan
  pertama. Diganti oleh gambar PR #84 karena #25 masih memakai judul raksasa, skor 0-5, dan baris
  dampak yang kemudian ditolak pemilik.
