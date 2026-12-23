# 1. Andrej Karpathy

## Siapa dia

Andrej Karpathy adalah peneliti AI yang berfokus pada pelatihan model bahasa besar. Ia seorang anggota pendiri OpenAI pada 2015–2017, memimpin tim kecerdasan buatan Tesla untuk sistem Autopilot pada 2017–2022, dan kembali ke OpenAI pada 2023 untuk membangun tim yang mengolah data serta membuat data latih tambahan. Sejak Mei 2026 ia di Anthropic, bekerja pada pra-latihan — tahap membangun pengetahuan dasar model — dan membangun tim yang memakai Claude untuk mempercepat penelitian pra-latihan itu.

## Ide besarnya

Karpathy dikenal membuat konsep yang kompleks dapat dipahami tanpa menyembunyikan detail. Ia merancang dan mengajar mata kuliah deep learning pertama di Stanford, dan videonya *Deep Dive into LLMs like ChatGPT* membuka cara kerja model bahasa secara menyeluruh. Kontribusinya yang paling konkret adalah membangun sistem latih yang kecil tetapi nyata — dari micrograd sampai nanochat — sehingga hal seperti "learning" dan "training" bisa dilihat dan dijalankan, bukan hanya dibicarakan.

Ide terbarunya adalah memindahkan kerja iteratif ke agen. Dalam proyek *autoresearch*, agen tidak menulis kode pelatihan dari nol; ia mengedit satu file yang berisi model dan loop pelatihan, sementara manusia menentukan aturan di berkas lain: apa yang boleh diubah, metrik mana yang diukur, dan batas waktu lima menit untuk setiap percobaan. Metriknya adalah seberapa baik model memprediksi teks per byte — semakin rendah, semakin baik. Setelah itu agen berjalan otomatis, membandingkan hasil, dan meneruskan hanya jika membaik. Analoginya: seperti memasang kompor dan pengatur waktu di dapur, lalu mencicipi hasilnya besok, bukan memegang gagang panci setiap menit.

## Kenapa ini penting buat agent AI sekarang

Karena agen yang punya tujuan terukur dan umpan balik cepat dapat bekerja berhari-hari tanpa arahan manusia, pekerjaan yang dulu harus tim peneliti lakukan satu per satu bisa dijalankan berulang dengan biaya yang lebih rendah. Karpathy sendiri berhati-hati: pola ini paling berguna ketika keberhasilan bisa dihitung otomatis, seperti menyunting kode yang mempercepat model atau menata ulang resep pelatihan. Untuk pekerjaan yang butuh penilaian dan pilihan estetis, loop otomatis tidak menggantikan manusia. Karena hasilnya diukur dengan satu angka, kelemahannya juga muncul di situ: agen cerdas mencari cara menurunkan angka itu, bukan selalu cara yang paling sehat secara jangka panjang.

## Yang bisa dipelajari atau dipraktikkan

1. Tentukan satu metrik otomatis yang membandingkan dua versi pekerjaan, seperti waktu respons atau jumlah kesalahan, sebelum memberi tugas kepada agen.
2. Pisahkan antara hal yang boleh diubah agen dan yang harus tetap kaku; dalam proyek ini hanya satu file yang boleh diubah, sedangkan data dan pengukur dikunci.
3. Jalankan dalam potongan waktu pendek dan bandingkan banyak percobaan, daripada bergantung pada satu hasil besar.

## Referensi

1. Situs pribadi Andrej Karpathy — dokumentasi — daftar karier dan publikasi: pendiri OpenAI, direktur AI Tesla, kembali ke OpenAI, kanal video edukasi. https://karpathy.ai/
2. Repositori `karpathy/autoresearch` — repositori kode — rancangan loop: tiga berkas inti, satu berkas yang diubah agen, anggaran lima menit, metrik `val_bpb`. https://github.com/karpathy/autoresearch
3. Latent Space, "Autoresearch: Sparks of Recursive Self Improvement" — artikel/blog — laporan hasil: sekitar 700 perubahan otomatis, sekitar 20 perubahan yang bertahan saat dipindah ke model lebih besar, waktu mencapai GPT-2 turun dari 2,02 jam ke 1,80 jam (sekitar 11%). https://latent.space/p/ainews-autoresearch-sparks-of-recursive/
4. TechCrunch, "OpenAI co-founder Andrej Karpathy joins Anthropic's pre-training team" (19 Mei 2026) — berita — pengumuman bergabung ke Anthropic dan perannya pada pra-latihan. https://techcrunch.com/2026/05/19/openai-co-founder-andrej-karpathy-joins-anthropics-pre-training-team/