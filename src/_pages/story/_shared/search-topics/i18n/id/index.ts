import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  related: "Panduan dan perbandingan terkait",
  topics: {
    home: {
      title: "Chat AI Tanpa Sensor: Pilih Model | {{appName}}",
      description:
        "Mulai chat AI tanpa sensor di browser dengan kredit tamu gratis. Pilih sendiri modelnya. Riwayat chat incognito tersimpan di perangkat ini.",
      heading: "Bagaimana cara mulai chat tanpa sensor?",
      answer:
        "Buka chat incognito, lalu pilih model tanpa sensor. Konfirmasikan sekali bahwa usia Anda minimal 18 tahun. Kredit tamu gratis bisa dipakai sebelum membuat akun.",
      link: "Buka chat AI tanpa sensor",
    },
    guest: {
      title: "Chat AI Tanpa Sensor Tanpa Akun: Kredit Gratis",
      description:
        "Coba model AI tanpa sensor langsung di browser tanpa email atau kartu. Mulai dengan kredit tamu bulanan dan simpan riwayat incognito hanya di perangkat ini.",
      heading: "Bagaimana jika kredit tamu habis?",
      answer:
        "Kredit tamu diisi ulang setiap bulan. Anda bisa menunggu jatah berikutnya atau membuat akun gratis untuk mendapat kredit tambahan. Riwayat incognito tersimpan di browser ini.",
      link: "Mulai chat tanpa daftar",
    },
    api: {
      title: "API LLM Tanpa Sensor untuk SDK OpenAI dan Anthropic",
      description:
        "Jalankan LLM tanpa sensor dengan SDK OpenAI atau Anthropic. Lihat ID model, tarif per token, dan contoh permintaan. Satu pembelian membuka akses API.",
      heading: "Bagaimana cara mengirim permintaan API pertama?",
      answer:
        "Akses API terbuka setelah pembelian. Buat kunci, masukkan alamat di bawah ini ke pengaturan SDK, lalu pakai ID dari tabel. Konfirmasikan sekali bahwa Anda berusia minimal 18 tahun sebelum memanggil model tanpa sensor.",
      link: "Gunakan API LLM tanpa sensor",
    },
    platforms: {
      title: "Platform AI Tanpa Sensor Terbaik (2026): Harga & API",
      description:
        "Bandingkan 14 platform AI tanpa sensor berdampingan: Venice, NanoGPT, OpenRouter, Janitor AI, app lokal, dan {{appName}}. Harga asli, filter, privasi, API.",
      heading: "Layanan mana yang sebaiknya dicoba dulu?",
      answer:
        "Untuk mencoba cepat di browser, pilih layanan dengan kredit tamu gratis. Untuk membuat aplikasi, cek ID model, tarif, dan dukungan API. Untuk jalan penuh secara lokal, pakai bobot terbuka di Ollama atau LM Studio.",
      link: "Bandingkan layanan AI tanpa sensor",
    },
    gpt5: {
      title: "{{lab}} {{model}}: Spesifikasi & Chat Gratis via {{successor}}",
      description:
        "Spesifikasi asli {{lab}} {{model}} dan chat gratis dengan {{successor}}, yang kini menjawab semua permintaan {{model}} di {{appName}}. Model tanpa sensor juga tersedia.",
      heading: "Apakah GPT-5 asli masih bisa dipilih?",
      answer:
        "Tidak. GPT-5 sudah dipensiunkan di {{appName}}, jadi chat dan panggilan API yang memakainya dialihkan ke model pengganti di atas. Spesifikasi aslinya tetap ada di halaman ini sebagai rujukan. Untuk chat tanpa sensor, pilih model tanpa sensor di daftar model.",
      link: "Lihat spesifikasi GPT-5 dan penggantinya",
    },
    lustify: {
      title: "Lustify v8 Online: Gambar Tanpa Sensor di Browser",
      description:
        "Jalankan Lustify v8 online tanpa GPU: gambar tanpa sensor dari teks di browser, harga per gambar terlihat dan kredit gratis tiap bulan. Tanpa instalasi.",
      heading: "Masukan apa yang diterima Lustify v8?",
      answer:
        "Jelaskan subjek, pencahayaan, dan komposisi lewat teks. Lustify v8 menghasilkan satu gambar tiap kali diminta. Jika ingin mengubah foto yang sudah ada, pilih model khusus penyuntingan gambar.",
      link: "Lihat model Lustify v8 dan tarifnya",
    },
    venice: {
      title: "Venice Uncensored 1.2: Chat, ID API, dan Harga",
      description:
        "Coba Venice Uncensored 1.2 untuk chat. Cek harga, konteks, dan ID model di API. Cari tahu kapan versi Role Play lebih cocok.",
      heading: "Versi Venice mana yang sebaiknya dipakai?",
      answer:
        "Pakai Venice Uncensored 1.2 untuk percakapan dan draf tulisan. Untuk dialog panjang sebagai tokoh tertentu, pilih versi Role Play. Untuk memakai API, salin ID model dari tabel spesifikasi.",
      link: "Lihat spesifikasi Venice Uncensored 1.2",
    },
    deepseek: {
      title: "DeepSeek R1 atau V4 Pro? Bandingkan Harga dan Konteks",
      description:
        "Bandingkan DeepSeek R1 dan V4 Pro dari sisi harga, konteks, dan penalaran. Lihat pengganti R1 di {{appName}} dan tempat mencari DeepSeek tanpa sensor.",
      heading: "Apakah DeepSeek R1 masih bisa dipakai?",
      answer:
        "R1 sudah dipensiunkan di {{appName}}: chat dan panggilan API yang memakai R1 kini dijalankan oleh DeepSeek V4.1 Flash. Untuk tugas penalaran panjang, pilih V4 Pro dengan konteks 1 juta token, jauh di atas 164 ribu milik R1. Untuk jawaban tanpa sensor, pakai DeepSeek V4.1 Flash Uncensored.",
      link: "Bandingkan DeepSeek R1 dan V4 Pro",
    },
    wan30: {
      title: "Apakah Wan 3.0 Tanpa Sensor? Aturan dan Harga per Klip",
      description:
        "Wan 3.0 dari Alibaba mengubah teks atau gambar menjadi video dengan audio bawaan hingga 30 detik. Cek filter yang berlaku di {{appName}} dan harga satu klip.",
      heading: "Apakah Wan 3.0 tanpa sensor?",
      answer:
        "Tidak di {{appName}}. Wan 3.0 berada di tier Open: kami tidak menambah filter sendiri, tetapi host tetap menerapkan moderasinya, dan tugas yang ditolak tidak dikenai biaya. Untuk video tanpa sensor di {{appName}}, pilih Seedance 2.5 Uncensored atau Seedance 2.5 Flash Uncensored; untuk gambar, pakai Lustify v8 atau Chroma.",
      link: "Wan 3.0: filter dan harga per klip",
    },
    seedance25: {
      title: "Seedance 2.5 Flash Tanpa Sensor? Filter & Harganya",
      description:
        "Seedance 2.5 Flash membuat video beraudio hingga 30 detik. Bandingkan tier Open dengan Seedance 2.5 Uncensored dan Flash Uncensored di {{appName}}.",
      heading: "Apakah Seedance 2.5 Flash tanpa sensor?",
      answer:
        "Seedance 2.5 Flash standar berada di tier Open: moderasi penyedia tetap berlaku dan tugas yang ditolak tidak dikenai biaya. Untuk video tanpa sensor di {{appName}}, pilih Seedance 2.5 Uncensored atau Seedance 2.5 Flash Uncensored setelah konfirmasi 18+ satu kali.",
      link: "Seedance 2.5 Flash: filter dan harga",
    },
    seedream45: {
      title: "Seedream 4.5: Aturan NSFW, Harga per Gambar, Editing",
      description:
        "Seedream 4.5 dari ByteDance membuat dan menyunting gambar dari teks dan foto referensi. Lihat batas NSFW-nya, harga per gambar, dan opsi tanpa sensor.",
      heading: "Bisakah Seedream 4.5 membuat gambar NSFW?",
      answer:
        "Tidak bisa diandalkan. Seedream 4.5 ada di tier Open kami: filternya ringan, tetapi ByteDance dan host tetap punya aturan konten sendiri, jadi prompt eksplisit bisa ditolak di sisi penyedia. Kami tidak menambah filter apa pun di atasnya. Untuk gambar eksplisit, beralih ke Lustify v8 atau Chroma di tier Tanpa sensor. Seedream 5.5 adalah versi lebih baru dari model ini.",
      link: "Seedream 4.5: batas NSFW dan harga",
    },
    liberty: {
      title: "FreedomGPT Liberty: Chat Online Tanpa Aplikasi",
      description:
        "Chat dengan FreedomGPT Liberty langsung di browser, tanpa aplikasi atau akun. Bandingkan dengan model tanpa sensor lain dalam satu chat, harga per pesan jelas.",
      heading: "Apakah ini aplikasi FreedomGPT?",
      answer:
        "Bukan. {{appName}} menjalankan Liberty, model milik FreedomGPT sendiri, lewat API FreedomGPT, jadi Anda bisa chat dengannya di browser tanpa aplikasi atau akun FreedomGPT. FreedomGPT tidak menyebutkan model dasar Liberty. Model ini ada di tier Tanpa sensor kami: konfirmasikan sekali bahwa usia Anda minimal 18 tahun, lalu bandingkan jawabannya dengan model tanpa sensor lain di thread yang sama.",
      link: "FreedomGPT Liberty di browser",
    },
    arya: {
      title: "Gab AI Arya: Chat Online, ID API, dan Harga",
      description:
        "Chat dengan Gab AI Arya di browser atau panggil lewat API sebagai gab-ai-arya. Bandingkan jawabannya dengan UncensoredLM dan model mainstream di satu thread.",
      heading: "Bisakah Arya dipakai lewat API?",
      answer:
        "Bisa. API resmi Gab mensyaratkan paket Plus yang aktif. Di {{appName}}, pembelian apa pun membuka API yang kompatibel dengan OpenAI, dan Arya menjawab dengan ID model gab-ai-arya, dijalankan lewat API milik Gab sendiri. Di browser, konfirmasikan sekali bahwa usia Anda minimal 18 tahun, lalu tanyai Arya berdampingan dengan model lain dalam satu chat.",
      link: "Gab AI Arya: chat dan API",
    },
    fable52: {
      title: "Claude Fable 5.2: Spesifikasi, Harga, dan ID API",
      description:
        "Claude Fable 5.2 adalah model penalaran terdepan dari Anthropic dengan konteks 1M token. Lihat harga per pesan, jenis masukan, dan ID API, lalu chat online.",
      heading: "Apa itu Claude Fable 5.2?",
      answer:
        "Model penalaran terdepan dari Anthropic, dibuat untuk sintesis mendalam dan perencanaan jangka panjang. Di {{appName}}, model ini menggantikan Fable 5.1: chat dan panggilan API yang memakai Fable 5.1 atau Fable 5 kini berjalan di 5.2. Ia membaca teks dan gambar, memanggil tool, dan menampung konteks 1M token. ID API-nya claude-fable-5.2. Filter Anthropic tetap berlaku; pilih model tanpa sensor jika ingin jawaban yang tidak dibatasi filter itu.",
      link: "Claude Fable 5.2: spesifikasi dan harga",
    },
    deepseekR1: {
      title: "DeepSeek R1: Spesifikasi, Pengganti, dan Chat Online",
      description:
        "DeepSeek R1 adalah model penalaran terbuka dari Januari 2025. Lihat spesifikasi, pengganti R1 di {{appName}}, dan kapan memilih V4 Pro.",
      heading: "Apa itu DeepSeek R1, dan apa penggantinya?",
      answer:
        "Model penalaran open-weight dari DeepSeek yang rilis Januari 2025: 671 miliar parameter, konteks 164 ribu token, hanya teks. Di {{appName}} model ini sudah legacy: chat dan panggilan API yang memakai R1 kini dijalankan oleh DeepSeek V4.1 Flash, pilihan murah untuk sehari-hari. Untuk penalaran panjang, pilih DeepSeek V4 Pro dengan konteks 1 juta token. Untuk jawaban tanpa penolakan, pakai DeepSeek V4.1 Flash Uncensored.",
      link: "DeepSeek R1: spesifikasi dan penggantinya",
    },
    deepseekV4Pro: {
      title: "DeepSeek V4 Pro Online: Konteks 1M, API deepseek-v4-pro",
      description:
        "Chat DeepSeek V4 Pro online atau panggil lewat deepseek-v4-pro: MoE 1,6 triliun parameter, konteks 1M, memanggil tool. Model Pro DeepSeek saat ini.",
      heading: "Apakah ada DeepSeek V4.1 Pro atau V4 Pro tanpa sensor?",
      answer:
        "Keduanya tidak ada. V4 Pro adalah model Pro DeepSeek saat ini: mixture-of-experts 1,6 triliun parameter berlisensi MIT, konteks 1 juta token, bisa memanggil tool, hanya teks. Model ini ada di tier Open kami: kami tidak menambah filter, tetapi pelatihan DeepSeek masih memengaruhi sebagian jawaban. Versi V4 Pro tanpa sensor tidak ada; untuk jawaban tanpa penolakan, pakai DeepSeek V4.1 Flash Uncensored.",
      link: "DeepSeek V4 Pro: konteks 1M dan API",
    },
    deepseekFlashUncensored: {
      title: "DeepSeek V4.1 Flash Uncensored: Chat Online Tanpa Sensor",
      description:
        "Chat online dengan DeepSeek V4.1 Flash Uncensored: DeepSeek versi abliterated, konteks 1M, membaca gambar, ID API venice-deepseek-v4.1-flash-uncensored.",
      heading: "Apa itu DeepSeek V4.1 Flash Uncensored?",
      answer:
        "Versi abliterated DeepSeek V4.1 Flash dari Venice.ai: model mainstream yang sedikit diubah agar berhenti mengelak. Pelatihan dan cara pandangnya sama: sudut pandang DeepSeek masih membentuk jawaban soal politik. Model ini membaca gambar, memanggil tool, dan menampung konteks 1 juta token. ID API: venice-deepseek-v4.1-flash-uncensored. Anda cukup sekali mengonfirmasi bahwa usia Anda 18 tahun ke atas. Alternatif tanpa sensor yang lebih murah: GLM 5.3 Flash Uncensored.",
      link: "DeepSeek V4.1 Flash Uncensored di browser",
    },
    glmFlashUncensored: {
      title: "GLM 5.3 Flash Uncensored: GLM Tanpa Sensor, Chat dan API",
      description:
        "GLM 5.3 Flash Uncensored adalah GLM dari Z.AI tanpa penolakan: MoE 320 miliar, konteks 1M, membaca gambar, memanggil tool. Chat online atau lewat API.",
      heading: "Apa itu GLM 5.3 Flash Uncensored?",
      answer:
        "GLM 5.3 Flash dari Z.AI versi abliterated: penolakannya dihapus, pelatihan dan cara pandangnya tetap, termasuk soal politik. Mixture-of-experts 320 miliar parameter yang membaca gambar, memanggil tool, dan menampung konteks 1 juta token, disajikan lewat Venice.ai, NanoGPT, dan host lain. ID API: glm-5.3-flash-uncensored. Anda cukup sekali mengonfirmasi usia 18 tahun ke atas. Untuk penalaran paling berat, naik ke GLM 5.3 Uncensored.",
      link: "GLM 5.3 Flash Uncensored: chat dan API",
    },
  },
};
