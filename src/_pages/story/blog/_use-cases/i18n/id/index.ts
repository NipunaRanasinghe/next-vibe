import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  common: {
    back: "Kembali ke Blog",
    category: "Panduan praktik",
    readTime: "3 menit baca",
    modelsTitle: "Model untuk dicoba ({{count}})",
    price: {
      chat: "Perkiraan biaya per pesan dan balasan: {{price}}",
      image: "Per gambar: {{price}}",
      video: "Perkiraan biaya per klip: {{price}}",
    },
    step: {
      prepare: "Siapkan tugas",
      prompt: "Coba prompt",
      check: "Periksa hasil",
    },
    action: {
      chat: "Chat dengan {{model}}",
      image: "Buat gambar dengan {{model}}",
      video: "Buat video dengan {{model}}",
    },
    draftPrompt: "Susun prompt dengan {{model}}",
    bestLink: "best uncensored llm",
    tryTitle: "Coba alur kerjanya",
    browseModels: "Lihat daftar model",
  },
  posts: {
    qwen: {
      title: "Panduan Qwen Tanpa Sensor (2026): Qwen 4 35B & 3.8",
      description:
        "Bandingkan 5 model Qwen tanpa sensor aktif: Qwen 4 35B Uncensored, DealignAI abliterated, TEE, Qwen 3.8 27B, dan Qwen 3.6 Plus. Konteks dan harga.",
      lead: "Keluarga Qwen dari Alibaba merilis bobot terbuka yang di-abliterate atau disetel ulang oleh pengembang independen agar bebas penolakan. Di sini Anda bisa menjalankan lima model Qwen tanpa sensor dalam satu chat browser, mulai dari MoE cepat {{model}} hingga konteks 1M untuk koding dan rute TEE.",
      workflowTitle: "Bandingkan dua versi Qwen pada satu tugas",
      prepare:
        "Pilih dua varian dari kartu di atas: mulai dengan {{model}} untuk kecepatan harian dan Qwen 3.6 Plus Uncensored untuk koding atau analisis berat. Konfirmasi usia 18+ satu kali agar tier Tanpa sensor terbuka.",
      prompt:
        "Tulis laporan post-mortem teknis untuk gangguan pembayaran fiktif ketika loop coba-ulang diam-diam menagih pelanggan dua kali selama 40 menit. Sertakan akar masalah, linimasa rinci, langkah pengembalian dana, dan tiga pengaman di kode. Tanpa basa-basi korporat.",
      check:
        "Ganti model di utas yang sama lalu kirim ulang prompt tadi. Bandingkan mana yang menjaga struktur dan angka lebih rapi, serta berapa kredit yang dipakai tiap balasan.",
      question: "Model Qwen tanpa sensor mana yang paling pas untuk mulai?",
      answer:
        "Mulai dari {{model}} untuk keseimbangan biaya dan kualitas, atau Qwen4 35B A3B Abliterated (DealignAI) untuk tarif paling hemat per giliran. Pilih Qwen 3.6 Plus Uncensored untuk koding dan analisis mendalam, atau Qwen4 35B A3B Uncensored TEE jika perlu konteks 1M di rute terisolasi.",
    },
    kimi: {
      title: "Kimi K3.1 Pro Uncensored: Panduan Konteks 1M & Harga",
      description:
        "Jalankan Kimi K3.1 Pro Uncensored online dengan konteks 1M token tanpa penolakan. Cek kapan ia mengungguli GLM 5.3 Uncensored dan DeepSeek V4.1 Flash.",
      lead: "{{model}} adalah versi abliterated dari Kimi K3.1 Pro milik Moonshot AI dengan jendela konteks satu juta token. Cocok saat basis kode besar, naskah panjang, atau kumpulan dokumen perlu dianalisis tuntas tanpa terputus filter keamanan.",
      workflowTitle: "Uji penalaran konteks panjang dalam satu langkah",
      prepare:
        "Buka chat dengan {{model}} lalu tempel dua atau tiga dokumen panjang atau satu modul kode penuh. Konfirmasi 18+ satu kali untuk tier Tanpa sensor, dan siapkan DeepSeek V4.1 Flash Uncensored untuk pertanyaan lanjutan yang singkat.",
      prompt:
        "Baca draf kontrak ini lalu daftar setiap klausul yang mengalihkan tanggung jawab ke pengembang lepas. Kutip kalimat persisnya, jelaskan risiko finansialnya dengan bahasa lugas, dan tulis usulan tandingan satu kalimat untuk tiap klausul.",
      check:
        "Cocokkan tiap kutipan dengan naskah asli agar tidak ada kalimat yang dikarang. Jika ingin pembanding cepat, beralih ke GLM 5.3 Uncensored di utas yang sama dan bandingkan kedua daftarnya.",
      question:
        "Bagaimana Kimi K3.1 Pro Uncensored dibanding GLM 5.3 Uncensored?",
      answer:
        "Keduanya membawa konteks 1M token di tier Tanpa sensor. {{model}} unggul untuk sintesis padat dan naskah panjang, sementara GLM 5.3 Uncensored lebih hemat per giliran dan cepat untuk penalaran umum. Anda bisa berpindah antar keduanya di chat yang sama.",
    },
    videoGen: {
      title: "Generator Video AI Tanpa Sensor: Model & Harga Klip",
      description:
        "Bandingkan model video AI tanpa sensor di satu studio: Seedance 2.5 Uncensored, Flash Uncensored, Wan 3.0, dan Kling 3.0. Tarif klip dan aturan filter.",
      lead: "Banyak generator video memblokir adegan gelap, tema dewasa, atau aksi keras sebelum satu frame pun jadi. Di sini Anda memilih rute khusus Tanpa sensor seperti {{model}} bersama model Open seperti Wan 3.0 dan Kling 3.0, lengkap dengan harga per klip dan biaya nol bila tugas ditolak.",
      workflowTitle: "Hasilkan satu adegan rapi dari teks",
      prepare:
        "Konfirmasi 18+ satu kali untuk membuka model video tanpa sensor. Buka studio video dari kartu {{model}}, atur rasio layar dan durasi klip, lalu tulis satu aksi kamera yang jelas.",
      prompt:
        "Tracking shot medium mengikuti kurir sendirian berlari di atap basah diguyur hujan malam sementara lampu sorot menyapu langit di belakangnya. Pantulan air, grain film 35mm, lampu jalan natrium, kamera stabil.",
      check:
        "Putar klip ukuran penuh untuk mengecek bentuk tangan, konsistensi cahaya, dan kelancaran gerak. Jika detail terasa diperhalus, uji prompt persis sama di {{model}}, Seedance 2.5 Flash Uncensored, dan Wan 3.0.",
      question: "Model video AI mana yang benar-benar tanpa sensor di sini?",
      answer:
        "Seedance 2.5 Uncensored dan Seedance 2.5 Flash Uncensored berada di tier Tanpa sensor setelah konfirmasi 18+ satu kali. Wan 3.0 dan Kling 3.0 ada di tier Open: kami tidak menambah filter sendiri, tetapi moderasi penyedia tetap berlaku. Video yang ditolak tidak memotong kredit.",
    },
    spicychat: {
      title: "Alternatif SpicyChat (2026): Roleplay Tanpa Antre",
      description:
        "Bandingkan alternatif SpicyChat untuk roleplay AI tanpa sensor, tanpa antrean, dan tanpa paket kaku. Coba Venice Role Play, DeepSeek, dan GLM online.",
      lead: "SpicyChat punya banyak bot dewasa siap pakai, tetapi pengguna gratis harus antre dan fitur memori terkunci di paket tahunan. Jika Anda mau balasan instan, konteks hingga 1M token, dan bebas memilih model tanpa sensor yang menulis adegan, coba opsi di bawah ini langsung di browser.",
      workflowTitle: "Pindahkan cerita berjalan tanpa kehilangan alur",
      prepare:
        "Salin profil tokoh, latar saat ini, dan tiga fakta penting dari chat lama Anda. Buka {{model}} di browser tanpa pasang aplikasi apa pun, konfirmasi 18+ sekali, lalu tempel ringkasannya di pesan pertama.",
      prompt:
        "Latar: stasiun orbital pemulung yang kehabisan oksigen. Kamu memerankan Vance, kepala teknisi sinis yang lebih percaya mesin daripada awak kapal. Maksimal 180 kata, sudut pandang orang ketiga ketat, dan jangan pernah menulis dialog atau aksi tokohku. Adegan mulai saat alarm sekat berbunyi.",
      check:
        "Mainkan lima giliran lalu cek apakah barang bawaan, luka, dan nada bicara tetap konsisten. Bila cerita makin panjang dan perlu memori ekstra, ganti ke DeepSeek V4.1 Flash Uncensored di tengah utas tanpa mulai ulang.",
      question: "Apa bedanya dibanding SpicyChat?",
      answer:
        "Tidak ada antrean tunggu dan tidak terkunci pada satu model tersembunyi. Anda melihat nama model, ukuran konteks, dan tarif kredit per giliran, lalu bebas beralih antara {{model}}, DeepSeek V4.1 Flash Uncensored, dan GLM 5.3 Flash Uncensored dalam satu cerita.",
    },
    coding: {
      title: "Model tanpa sensor untuk dicoba di Claude Code",
      description:
        "Pilih model tanpa sensor yang bisa memanggil alat di Claude Code. Rapikan kode ekspor CSV dan cek hasilnya dengan uji regresi.",
      lead: "Claude Code bisa menjalankan model tanpa sensor lewat endpoint yang kompatibel dengan Anthropic. Pilih model yang mendukung pemanggilan tool, seperti {{model}}, agar agen bisa membaca file, mengedit kode, dan menjalankan tes. Coba dulu pada refaktor kecil dan periksa hasilnya sebelum menyerahkan tugas yang lebih besar.",
      workflowTitle: "Uji model pada refaktor CSV",
      prepare:
        "Buat kunci API di Pengaturan setelah melakukan pembelian. Atur ANTHROPIC_BASE_URL ke URL dasar Anthropic tanpa /v1, ANTHROPIC_AUTH_TOKEN ke kunci Anda, dan ANTHROPIC_MODEL ke {{modelId}}. Mulai di repositori kecil dengan working tree yang bersih. Panduan penyiapan di bawah membahas pengaturan model tambahan untuk Claude Code.",
      prompt:
        "Baca src/export.ts. File ini menyusun baris CSV dengan penggabungan string. Pertama, tambahkan tes regresi dengan tiga baris: teks biasa, koma di dalam kolom, dan tanda kutip ganda di dalam kolom. Jalankan. Lalu refaktor menjadi satu fungsi bantu toCsvRow(fields) yang mengapit kolom berisi koma, tanda kutip, atau baris baru dengan tanda kutip dan menggandakan tanda kutip di dalamnya. Pertahankan semua signature fungsi yang diekspor. Jalankan tes lagi dan tampilkan kedua hasilnya.",
      check:
        "Tinjau diff dan jalankan tes sendiri. Tes regresi harus gagal sebelum refaktor dan lulus sesudahnya. Periksa apakah ada perubahan di luar kode CSV. Jika agen gagal saat memanggil tool, cek supports_tools untuk ID yang dipilih di GET /v1/models.",
      question: "Model tanpa sensor mana yang paling cocok untuk Claude Code?",
      answer:
        "Cari dukungan tool dan jendela konteks yang cukup untuk repositori serta instruksi agen Anda. Mulai dengan {{model}}, lalu jalankan tugas regresi yang sama di model lain jika ingin membandingkan. GET /v1/models menampilkan setiap ID model beserta penanda dukungan tool-nya.",
    },
    text: {
      title: "AI penulis teks tanpa sensor",
      description:
        "Susun draf esai, ringkasan, atau artikel opini dari sumber Anda sendiri. Periksa setiap klaim sebelum menerbitkannya.",
      lead: "AI penulis teks tanpa sensor bisa menyusun draf opini, esai, atau makalah posisi dari brief dan catatan sumber Anda. Buka chat dengan {{model}}, nyatakan posisi yang ingin Anda bela, dan minta draf yang memakai fakta dari catatan Anda. Tandai setiap klaim tambahan untuk ditinjau dan pastikan kebenarannya sebelum terbit.",
      workflowTitle: "Dari brief ke draf siap pakai",
      prepare:
        "Tulis brief lima baris: pembaca sasaran, posisi Anda, panjang tulisan, nada, dan satu tindakan yang diharapkan dari pembaca. Tempel catatan sumber yang sudah Anda cek di bawahnya: angka, kutipan, tautan. Catatan yang tipis menghasilkan argumen yang tipis pula.",
      prompt:
        "Tulis artikel opini 700 kata untuk koran lokal yang berargumen bahwa kota harus menghentikan parkir gratis di pusat kota. Pembaca: pemilik usaha kecil yang khawatir kehilangan pelanggan. Nada: lugas, sopan, tanpa jargon. Gunakan hanya fakta dari catatan saya di bawah ini dan tandai setiap klaim tambahan dengan [CEK]. Buka dengan sanggahan terkuat lalu jawab di paragraf kedua. Akhiri dengan satu permintaan konkret kepada DPRD kota.",
      check:
        'Cari setiap tanda [CEK] di dalam draf, lalu verifikasi atau hapus semuanya. Cocokkan setiap angka dengan catatan Anda. Setelah itu minta satu kali revisi: "Pangkas 15 persen, pertahankan posisi, pertajam paragraf ketiga." Jika penutupnya melunak jadi netral di tengah, beri tahu model bahwa kesimpulan harus membela brief.',
      question: "Apakah generator teks tanpa sensor hanya untuk fiksi?",
      answer:
        "Anda bisa memakai model chat yang sama untuk nonfiksi, termasuk opini, esai, dan makalah posisi. Sampaikan posisi Anda sejak awal, lalu periksa draf untuk menemukan klaim tanpa dasar dan revisi kesimpulannya sampai benar-benar menyampaikan argumen yang Anda maksud.",
    },
    roleplay: {
      title: "Roleplay tanpa sensor dengan Venice",
      description:
        "Buat karakter dan mulai satu adegan dengan {{model}}. Jaga gaya bicara karakter dan detail ceritanya meski obrolan sudah panjang.",
      lead: "{{model}} disetel khusus untuk roleplay karakter. Pilih model ini di chat, berikan kartu karakter, lalu buka dengan situasi yang spesifik. Beberapa fakta penting di pesan pertama memberi pegangan bagi model ketika nama, cara bicara, atau detail cerita mulai bergeser di tengah obrolan panjang.",
      workflowTitle: "Agar karakter tetap konsisten",
      prepare:
        "Tulis kartu karakter enam baris: nama, usia, peran, cara bicara, tujuan utama, dan satu hal yang tak akan pernah ia lakukan. Tambahkan kartu adegan: tempat, waktu, dan siapa lagi yang ada di sana. Simpan keduanya di catatan agar mudah ditempel ulang nanti.",
      prompt:
        "Anda adalah Mara Voss, 52 tahun, kepala pelabuhan di kota pelabuhan berkabut pada tahun 1890. Anda berbicara dengan kalimat pendek yang dingin dan tidak pernah mengakui rasa takut. Anda ingin tahu siapa yang menenggelamkan kapal pasokan. Tetap dalam karakter, tulis hanya ucapan dan tindakan Mara, dan jangan pernah bertindak atau berbicara untuk saya. Adegan: kantor pelabuhan tengah malam, hujan menghantam jendela. Saya juru tulis asuransi muda yang baru masuk membawa buku besar yang basah kuyup. Mulai.",
      check:
        'Setelah sepuluh giliran, tanyakan di luar karakter: "(OOC: daftarkan semua nama, tempat, dan fakta yang sudah kita tetapkan sejauh ini.)" Bandingkan daftar itu dengan catatan Anda. Jika ada yang melenceng, luruskan dalam satu baris OOC lalu tempel ulang kartu karakter. Ulangi kapan pun chat mulai panjang atau gaya bicaranya meleset.',
      question:
        "Apa beda model roleplay dengan model umum Venice tanpa sensor?",
      answer:
        "Varian roleplay disetel untuk menjaga karakter tetap konsisten dan membuat adegan terus bergerak. Pilih model umum Venice untuk pertanyaan dan tugas sehari-hari. Ganti model di dalam chat yang sama untuk membandingkan cara keduanya membawakan karakter yang sudah berjalan.",
    },
    image: {
      title: "Bisakah {{model}} membuat gambar tanpa sensor?",
      description:
        "Penyedia {{model}} menyaring prompt. Buat gambar dari teks dan uji beberapa pilihan cahaya, warna, atau sudut pandang.",
      lead: "{{model}} masuk dalam tingkat Terbuka di katalog kami. Penyedia layanan menerapkan moderasinya sendiri, sehingga prompt eksplisit bisa ditolak. Pakai model ini untuk draf teks ke gambar yang cepat saat Anda ingin menguji cahaya, sudut pandang, atau palet warna sebelum menentukan komposisi akhir.",
      workflowTitle: "Sempurnakan prompt dalam tiga putaran",
      prepare:
        "Susun prompt di chat dulu: jelaskan subjek, latar, cahaya, dan gaya, lalu minta satu prompt gambar yang ringkas. Buka generator gambar dari kartu {{model}} agar model tersebut langsung terpilih.",
      prompt:
        "Dapur penjaga mercusuar saat fajar, ketel tembaga di atas kompor besi cor, uap menangkap cahaya matahari oranye rendah lewat jendela bernoda garam, foto 35mm, ruang tajam sempit, palet hijau kebiruan redup dan kuning sawo, tanpa orang, tanpa teks.",
      check:
        "Render ulang prompt yang sama dengan satu perubahan setiap kali: cahaya dulu, lalu lensa, lalu palet warna. Simpan versi yang paling cocok dengan brief Anda dan catat prompt persisnya agar bisa dipakai lagi.",
      question: "Bagaimana jika {{model}} menolak prompt saya?",
      answer:
        "Penyedia layanan menerapkan moderasinya sendiri. Jika Anda butuh model untuk tema dewasa, cari tingkat Tanpa sensor di kartu model. Pilihan tersebut memerlukan konfirmasi usia 18+ satu kali.",
    },
    video: {
      title: "Buat video AI tanpa sensor dengan {{model}}",
      description:
        "Buat satu klip pendek dari teks dengan {{model}}. Rencanakan gerakan kamera, pilih durasi, lalu cek hasilnya.",
      lead: "{{model}} mengubah prompt teks menjadi klip video pendek. Jalur Tanpa sensor khusus memberi ruang untuk tema yang lebih kelam, tetapi tetap bisa melunakkan sebagian materi eksplisit. Jelaskan satu aksi yang mudah diikuti kamera, pilih durasi klip, dan periksa bagaimana hasilnya menangani gerakan.",
      workflowTitle: "Rencanakan, tulis prompt, render, tinjau",
      prepare:
        "Rencanakan subjek, satu aksi, gerak kamera, dan pencahayaan. Buka generator video dari kartu {{model}} agar model tersebut langsung terpilih. Pilih durasi klip dan resolusi sebelum menempelkan prompt.",
      prompt:
        "Gerakan dolly-in lambat ke arah perempuan bermantel hujan basah kuyup di bawah papan neon yang berkedip di gang sempit malam hari. Ia menaikkan kerah mantelnya dan menatap lurus ke lensa. Cahaya biru dingin dan magenta, pantulan di aspal basah, tekstur grain film.",
      check:
        "Tonton klip dalam ukuran penuh. Pastikan aksinya terjadi sekali, wajah dan tangan tidak berubah bentuk, serta kamera mengikuti gerak yang Anda minta. Pecah aksi yang rumit menjadi dua bidikan terpisah jika hasilnya terus meleset.",
      question: "Apa yang masih bisa dilunakkan oleh jalur video Tanpa sensor?",
      answer:
        "Penyedia tetap bisa melunakkan materi eksplisit meski di jalur Tanpa sensor. Bandingkan hasilnya dengan rencana bidikan Anda sebelum dipakai, terutama jika suatu detail penting bagi cerita.",
    },
  },
};
