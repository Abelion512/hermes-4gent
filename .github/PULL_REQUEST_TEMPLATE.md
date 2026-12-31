<!-- Setiap body PR memuat tiga bagian, di body dan bukan di komentar: pembaca memutuskan dari
     gambar, bukan dari prosa. Aturan dan generatornya: docs/engineering/pr-body-standard.md -->

## Infografis

<!-- Wajib di setiap PR. Hasil generator: badge verdict dengan skor 0-5, baris dampak, temuan berchip
     P1/P2/P3 kalau ada, tiga poin ringkas, dan diagram yang cocok dengan perubahannya (panel
     sebelum/sesudah untuk yang punya layar, alur untuk perubahan logika, "diagram": "none" untuk
     perubahan sepele).

     python scripts/ci/pr_infographic.py --schema > facts.json
     python scripts/ci/pr_infographic.py --facts facts.json --out pr-<number>.png

     Isi `flow` dari alur yang benar-benar berubah di PR ini; kalau diff tidak menunjukkan alurnya,
     node teratas ditulis apa adanya, jangan dikarang. Unggah PNG-nya ke bagian ini. -->

## Tangkapan layar

<!-- Hanya untuk PR yang mengubah sesuatu yang bisa dilihat: tangkapan layar penuh aplikasi yang
     benar-benar jalan dengan perubahan PR ini terbuka. PR tanpa permukaan (skrip, CI, data,
     konfigurasi) menggantinya dengan log tes dan satu baris alasan kenapa tidak ada tangkapan layar. -->

## Bukti

<!-- Wajib di setiap PR. Setiap tes dan check yang jalan di head commit PR ini: namanya, lulus atau
     gagal. Yang gagal ditulis gagal, dengan potongan log yang menunjukkan. -->

## Apa yang PR ini lakukan?

<!-- Jelaskan perubahannya dengan jelas. Masalah apa yang diselesaikan, dan kenapa pendekatan ini yang benar. -->



## Issue terkait

<!-- Tautkan issue yang ditangani PR ini. Kalau belum ada, pertimbangkan membuatnya lebih dulu. -->

Fixes #

## Jenis perubahan

<!-- Centang satu yang berlaku. -->

- [ ] 🐛 Perbaikan bug (perubahan yang memperbaiki masalah tanpa memutus perilaku)
- [ ] ✨ Fitur baru (perubahan yang menambah kemampuan)
- [ ] 🔒 Perbaikan keamanan (kerentanan dalam lingkup [SECURITY.md](https://github.com/NousResearch/hermes-agent/blob/main/SECURITY.md) §3.1 masuk ke [Security Advisories](https://github.com/NousResearch/hermes-agent/security/advisories/new) lebih dulu, bukan PR publik)
- [ ] 📝 Perubahan dokumentasi
- [ ] ✅ Tes (menambah atau memperbaiki cakupan tes)
- [ ] ♻️ Refactor (tanpa perubahan perilaku)
- [ ] 🎯 Skill baru (bawaan atau hub)

## Perubahan yang dibuat

<!-- Daftar perubahan spesifiknya. Sertakan path berkas untuk perubahan kode. -->

- 

## Cara menguji

<!-- Langkah untuk memastikan perubahan ini bekerja. Untuk bug: langkah reproduksi + bukti perbaikannya. -->

1. 
2. 
3. 

## Daftar periksa

<!-- Lengkapi sebelum meminta review. -->

### Kode

- [ ] Saya sudah membaca [Panduan Kontribusi](https://github.com/NousResearch/hermes-agent/blob/main/CONTRIBUTING.md)
- [ ] Pesan commit saya mengikuti [Conventional Commits](https://www.conventionalcommits.org/) (`fix(scope):`, `feat(scope):`, dan seterusnya)
- [ ] Saya mencari [PR yang sudah ada](https://github.com/NousResearch/hermes-agent/pulls) untuk memastikan ini bukan duplikat
- [ ] PR ini **hanya** memuat perubahan untuk perbaikan/fitur ini (tanpa commit yang tidak terkait)
- [ ] Saya menjalankan `just test` pada tes untuk kode yang saya ubah, dan lulus
- [ ] `just check` lulus (lint dan pemeriksaan kode yang memblokir di CI)
- [ ] Saya menambahkan tes untuk perubahan saya (wajib untuk perbaikan bug, sangat dianjurkan untuk fitur)
- [ ] Saya menguji di platform saya: <!-- misalnya Ubuntu 24.04, macOS 15.2, Windows 11 -->

### Dokumentasi dan kerapian

<!-- Centang yang berlaku. Boleh centang "N/A" kalau kategorinya tidak berlaku. -->

- [ ] Saya memperbarui dokumentasi terkait (README, `docs/`, docstring) — atau N/A
- [ ] Saya memperbarui `cli-config.yaml.example` kalau saya menambah atau mengubah kunci konfigurasi — atau N/A
- [ ] Saya memperbarui `CONTRIBUTING.md` atau `AGENTS.md` kalau saya mengubah arsitektur atau alur kerja — atau N/A
- [ ] Saya mempertimbangkan dampak lintas platform (Windows, macOS) sesuai [panduan kompatibilitas](https://github.com/NousResearch/hermes-agent/blob/main/CONTRIBUTING.md#cross-platform-compatibility) — atau N/A
- [ ] Saya memperbarui deskripsi atau skema tool kalau saya mengubah perilaku tool — atau N/A

## Untuk Skill baru

<!-- Isi hanya kalau kamu menambah skill. Hapus bagian ini kalau tidak. -->

- [ ] Skill ini **berguna secara luas** untuk sebagian besar pengguna (kalau dibundel) — lihat [Panduan Kontribusi](https://github.com/NousResearch/hermes-agent/blob/main/CONTRIBUTING.md#should-the-skill-be-bundled)
- [ ] `SKILL.md` mengikuti [format standar](https://github.com/NousResearch/hermes-agent/blob/main/CONTRIBUTING.md#skillmd-format) (frontmatter, kondisi pemicu, langkah, jebakan)
- [ ] Tidak ada dependensi eksternal yang belum tersedia (utamakan stdlib, curl, tool Hermes yang sudah ada)
- [ ] Saya menguji skill ini end-to-end: `hermes --toolsets skills -q "Use the X skill to do Y"`

## Tangkapan layar atau log

<!-- Kalau relevan, tambahkan tangkapan layar atau keluaran log yang menunjukkan perbaikan/fitur ini bekerja. -->



