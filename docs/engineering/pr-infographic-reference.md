# Rujukan gambar infografis PR

Gambar di body PR menyalin satu rujukan, bukan didesain ulang. Dokumen ini memuat angka hasil ukur
rujukan itu, gambar rujukannya, dan padanan tiap bagian body rujukan dengan template kita.

- Gambar rujukan: [`assets/pr-infographic-reference.png`](assets/pr-infographic-reference.png) — render
  generator lama untuk PR #25, 1200x1052 px.
- Body rujukan: `NousResearch/hermes-agent#180716` (teknium1), markdown mentahnya diambil utuh.

## Angka hasil ukur

Diukur dari piksel gambar rujukan, bukan dari ingatan.

| Ukuran | Nilai |
|---|---|
| kanvas | 1200 px lebar, 1052 px tinggi |
| margin kiri dan kanan | 76 px |
| lebar kolom isi | 1048 px |
| panel sebelum/sesudah | 464 x 214 px, dua panel |
| jarak antar panel | 120 px |
| garis pemisah bagian | 1 px, `#D9D9D9` |
| latar | `#FFFFFF` |
| teks utama | `#111111` |
| teks meta dan kaki | `#767676` |
| satu warna aksen | `#0B57D0`, hanya untuk badge verdict |
| teks meta (repo, nomor PR) | 20 px |
| badge verdict | 22 px tebal, putih di atas aksen, tinggi 40 px, sudut 9 px |
| baris apa yang berubah | 34 px tebal |
| label panel | 20 px tebal |
| baris dampak | 28 px |
| baris bukti | 22 px |
| kaki commit | 19 px |
| tanda silang (kiri) | 20 px, `#767676`, tebal 4 px |
| tanda centang (kanan) | 20 px, `#111111`, tebal 5 px |
| panah antar panel | garis 3 px, kepala segitiga 16x16 px |
| font | Virgil (Excalidraw), satu berkas, dibundel di `scripts/ci/assets/` |

## Urutan dari atas ke bawah

1. `repo · PR #nomor` — 20 px, abu-abu.
2. Badge verdict dan skor — `MERGE · 4/5` atau `JANGAN MERGE · 2/5`.
3. Satu baris apa yang berubah — 34 px tebal.
4. Panel sebelum/sesudah: label pendek bertanda silang di kiri, bertanda centang di kanan, dua
   kotak bersebelahan, panah di antaranya. Isinya potongan layar nyata untuk PR yang punya
   permukaan, atau nilai yang benar-benar berubah untuk PR yang tidak punya layar.
5. Satu baris dampak — 28 px.
6. Satu baris bukti — 22 px.
7. Kaki: `repo · commit <sha>` — 19 px, abu-abu.

## Yang dibuang dari rujukan, atas permintaan pemilik

| Ada di rujukan | Sekarang |
|---|---|
| judul raksasa `BUTUH SIAP REVIEW` setinggi 90 px | badge kecil `MERGE · 4/5` |
| label huruf besar semua: `APA YANG BERUBAH`, `KENA KE SIAPA`, `RISIKO`, `BUKTI` | dihapus; isinya jadi kalimat biasa |
| meter risiko tiga kotak (rendah/sedang/tinggi) | dihapus |
| kotak kosong bertanda silang sebagai pengganti gambar | panel berisi potongan nyata, atau nilai yang benar-benar berubah kalau PR tidak punya layar |

Yang tetap dipertahankan dari rujukan: urutan bagian, margin 76 px, dua panel bersebelahan dengan
tanda silang dan centang, panah di antaranya, satu warna aksen, kaki commit, dan font Virgil.

## Padanan bagian body rujukan dan template kita

| Body rujukan (`#180716`) | Template kita (`.github/PULL_REQUEST_TEMPLATE.md`) | Catatan |
|---|---|---|
| `**In plain words:**` | `**Singkatnya:**` | satu paragraf, bahasa biasa |
| `## What changed` | `## Yang berubah` | kalimat penuh, path di dalam kalimat |
| `## Before and after` | `## Sebelum dan sesudah` | tabel keadaan + paragraf cara verifikasi |
| `## Credit and related work` | `## Kredit dan kerja terkait` | penulis sebelumnya, PR bertumpuk |
| `## Not covered` | `## Yang tidak tercakup` | batas jujur |
| `## Tests` | `## Tes` | perintah, jumlah lulus/gagal, head commit |
| `## Infographic` | `## Infografis` | gambar di akhir body, sama seperti rujukan |

Tidak ada bagian tambahan di kedua sisi. Rujukan tidak punya `Files`, `How to Test`, atau
`Checklist`, jadi template kita juga tidak.

## Bentrok dengan elemen Greptile, dan mana yang menang

Komentar review Greptile di PR-PR rujukan memuat: skor keyakinan 0-5, baris dampak, daftar temuan
berchip P1/P2/P3, ringkasan, dan diagram mermaid. Aturan pemilik menang di tiga tempat:

| Elemen Greptile | Di gambar kita |
|---|---|
| skor keyakinan 0-5 | dipakai, di badge yang sama dengan verdict |
| baris dampak | dipakai, satu baris |
| daftar temuan P1/P2/P3 | tidak masuk gambar; temuan adalah isi body dan komentar review |
| diagram mermaid (alur kerja) | diganti panel sebelum/sesudah dari potongan nyata |

Greptile tidak pernah mengunggah berkas gambar: yang terlihat di PR adalah badge SVG dan blok mermaid
yang dirender GitHub. Karena itu gambar yang disalin adalah render kita sendiri untuk PR #25, yang
menurut pemilik sudah bentuk yang benar kecuali tiga hal di tabel atas.
