import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  meta: {
    title: "Dokumentasi API {{appName}}: kompatibel OpenAI & Anthropic",
    description:
      "Satu base URL, {{modelCount}} model chat. Kompatibel OpenAI dan Anthropic, dengan streaming dan tool calling. Plus gambar, suara, video, dan musik. Bayar pakai kredit.",
    category: "API",
    imageAlt: "Dokumentasi API {{appName}} yang kompatibel dengan OpenAI",
    keywords:
      "api, kompatibel openai, kompatibel anthropic, chat completions, responses api, messages api, codex cli, claude code, streaming, function calling, api pembuatan gambar, api text to speech, whisper api, api pembuatan video, api pembuatan musik, {{appName}}",
  },
  toc: {
    title: "Di halaman ini",
    mobileTitle: "Lompat ke",
    groups: {
      start: "Mulai",
      chat: "Chat",
      media: "Media",
      reference: "Referensi",
      search: "Pencarian dan RAG",
      integrations: "Integrasi",
    },
  },
  nav: {
    quickstart: "Mulai cepat",
    auth: "Autentikasi",
    access: "Akses dan harga",
    models: "Model",
    chat: "Chat completions",
    tools: "Tool calling",
    responses: "Responses API",
    messages: "Messages API",
    billing: "Kredit dan tagihan",
    errors: "Error dan batas laju",
    codingTools: "Alat coding",
    sdks: "Contoh SDK",
    guides: "Panduan",
    images: "Gambar",
    speech: "Teks ke suara",
    transcriptions: "Transkripsi",
    videos: "Video",
    music: "Musik",
    embeddings: "Embedding",
    mediaFiles: "File media",
  },
  hero: {
    badge: "Referensi API",
    title: "Satu base URL.",
    titleHighlight: "Semua model.",
    subtitle:
      "Arahkan SDK OpenAI atau Anthropic mana pun ke {{appName}}. Codex CLI dan Claude Code juga bisa. Gambar, suara, video, dan musik dengan key yang sama. Tidak perlu belajar klien baru.",
    ctaKey: "Dapatkan API key",
    ctaPricing: "Lihat langganan",
    quickstartLink: "Mulai cepat dalam 3 langkah",
    facts: {
      models: "{{modelCount}} model chat",
      formats: "Format OpenAI + Anthropic",
      streaming: "Streaming dan tool call",
      rate: "Tanpa batas laju tetap",
    },
  },
  code: {
    copy: "Salin",
    wrap: "Bungkus baris",
    copied: "Tersalin",
    request: "Request",
    response: "Response",
    stream: "Stream",
    showResponse: "Contoh response",
    showStream: "Contoh stream",
    showObject: "Objek job yang selesai",
  },
  quickstart: {
    title: "Mulai cepat",
    intro:
      "API ini memakai format wire OpenAI dan Anthropic. Kode yang berjalan di salah satunya akan berjalan di sini setelah dua perubahan: base URL dan key.",
    baseUrlLabel: "Base URL OpenAI",
    anthropicBaseUrlLabel: "Base URL Anthropic",
    anthropicBaseUrlNote:
      "Untuk Claude Code dan SDK Anthropic. Tanpa `/v1` di akhir: klien menambahkan `/v1/messages` sendiri.",
    baseUrlNote:
      "Locale apa pun bisa dipakai di path (en-US, de-DE, pl-PL). Ini hanya mengubah bahasa pesan error.",
    envLabel: "Atau atur sekali untuk semua SDK OpenAI",
    step1: {
      title: "Buat key",
      description:
        "Buka API keys di akun Anda, beri nama key, lalu salin. Key hanya ditampilkan sekali.",
      cta: "Buka API keys",
    },
    step2: {
      title: "Atur base URL",
      description:
        "Ganti base URL di klien Anda. Klien Anthropic memakai yang kedua.",
    },
    step3: {
      title: "Kirim request",
      description:
        "Tempel di terminal, masukkan key Anda, lalu jalankan. Panggilan yang sama di Python dan JavaScript.",
    },
  },
  access: {
    title: "Akses dan harga",
    intro:
      "API memakai kredit yang sama dengan aplikasi chat. Tanpa paket API terpisah, tanpa biaya per pengguna.",
    unlockTitle: "Cara membukanya",
    plan: "Langganan apa pun, mulai {{subPrice}} per bulan. Setiap langganan memberi kredit bulanan.",
    grant: "Kredit yang diberikan tim kami, misalnya kredit penguji.",
    never:
      "Kredit gratis tidak pernah membukanya: jatah bulanan, bonus pendaftaran dan newsletter, pendapatan referral.",
    withoutTitle: "Tanpa akses API",
    locked:
      "Akun harus punya akses API untuk membuat key. Jika key valid tetapi akun belum punya akses, `/v1` mengembalikan HTTP 402 `paid_plan_required`.",
    topup:
      "Butuh lebih? Pelanggan bisa isi ulang dengan paket kredit mulai {{packPrice}}. Kredit paket tidak pernah kedaluwarsa.",
    ctaUnlock: "Lihat langganan",
    ctaKeys: "Buka API keys",
  },
  auth: {
    title: "Autentikasi",
    intro:
      "Kirim key Anda sebagai Bearer token di setiap request. Key diawali `sk-unb-`. Klien Anthropic mengirimnya sebagai `x-api-key`, dan itu juga berfungsi.",
    header: "Authorization: Bearer sk-unb-YOUR_KEY",
    headerAnthropic: "x-api-key: sk-unb-YOUR_KEY",
    headerTab: "Format OpenAI",
    headerAnthropicTab: "Format Anthropic",
    points: {
      hash: "Kami menyimpan hash, bukan key-nya. Jika hilang, buat key baru.",
      scope:
        "Key hanya berfungsi di API: `/v1/models`, chat (`/v1/chat/completions`, `/v1/responses`, `/v1/messages`) dan media (`/v1/images`, `/v1/audio`, `/v1/videos`, `/v1/music`, `/v1/media`), `/v1/embeddings`. Key tidak bisa menyentuh akun, pembayaran, atau pengaturan Anda.",
      limit:
        "Hingga {{maxKeys}} key aktif per akun. Cabut key kapan saja: key langsung berhenti bekerja.",
      missing:
        "Jika key tidak ada atau sudah dicabut, responsnya 401. Jika key valid tetapi akun tidak punya akses API, responsnya 402.",
    },
  },
  models: {
    title: "Model",
    intro:
      "`GET /v1/models` menampilkan model yang bisa dipanggil key Anda saat ini, lengkap dengan ukuran konteks, dukungan tool, dan harga kredit per juta token. Pakai id-nya sebagai field model di request.",
    note: "Daftarnya tergantung akun Anda. Id yang tidak dikenal atau tidak tersedia menghasilkan 404 `model_not_found`. Satu-satunya pemetaan: di `/v1/messages`, id Claude yang dikirim Claude Code secara default diarahkan ke Claude terbaru kami dari keluarga yang sama.",
    browse: "Jelajahi semua model dengan harga dan filter",
    rates: {
      tiers:
        "Jika pricing.tiers ada, pakai field kredit yang sama di tier yang cocok. min_prompt_tokens sudah termasuk ambang batasnya. utc_start dan utc_end adalah waktu UTC dalam format HHMM, awal termasuk dan akhir tidak termasuk.",
      title: "Harga token chat",
      unit: "Ekstensi pricing menampilkan kredit pelanggan per juta token pada tier konteks dasar, termasuk markup. Tidak ada field di objek ini yang dinyatakan dalam USD. Nilai null berarti tidak ada tarif terpisah.",
      input: "Input tanpa cache.",
      output: "Output teks yang dihasilkan.",
      read: "Input yang dibaca dari prompt cache.",
      write: "Input yang ditulis ke prompt cache dengan masa berlaku default.",
      hour: "Input yang ditulis dengan masa berlaku cache satu jam.",
    },
    media: {
      title: "Model media di daftar yang sama",
      body: "Model gambar, video, musik, suara, dan transkripsi ada di daftar yang sama. Setiap entri menjelaskan fungsinya dan di mana memanggilnya.",
      filename: "entri media",
      points: {
        modality:
          "modality berisi chat, image, video, music, speech, atau transcription. endpoints menampilkan path yang menerima model tersebut.",
        pricing:
          "Harga media dihitung per unit: `credits_per_image`, `credits_per_second` (video), `credits_per_clip` (musik), `credits_per_1k_characters` (suara), `credits_per_minute` (transkripsi).",
        anthropic:
          "Klien Anthropic (header `anthropic-version`) hanya mendapat model chat. Model yang penyedianya belum disiapkan di sisi kami tidak tercantum dan menjawab 404 `model_not_found`.",
      },
    },
  },
  chat: {
    title: "Chat completions",
    intro:
      "Chat completions OpenAI standar. Pesan masuk, satu pesan assistant keluar. Input teks dan gambar (`image_url` sebagai URL https atau data URL base64).",
    nonStream: {
      title: "Tanpa streaming",
      body: "Default. Anda menerima satu body JSON setelah model selesai. `usage.credits_charged` adalah biaya panggilan ini.",
    },
    stream: {
      title: "Streaming",
      body: "Atur `stream: true` untuk server-sent events dalam format chunk OpenAI, diakhiri dengan `data: [DONE]`. Tambahkan `stream_options.include_usage` untuk mendapat chunk terakhir berisi jumlah token dan `credits_charged`. Menutup koneksi menghentikan pembuatan. Anda hanya membayar yang sudah berjalan.",
    },
    paramsTitle: "Field request",
    paramsColumns: { field: "Field", description: "Fungsinya" },
    params: {
      model: "Wajib. Id model dari `GET /v1/models`.",
      messages:
        "Wajib. Pesan system, developer, user, assistant, dan tool. Konten user bisa berupa string atau bagian teks dan `image_url`.",
      stream: "true untuk server-sent events. Default false.",
      streamOptions:
        "`{ include_usage: true }` menambahkan chunk usage terakhir.",
      maxTokens:
        "Batas atas token yang dihasilkan. `max_completion_tokens` diutamakan. Tanpa nilai, berlaku batas output penuh model; nilai yang lebih tinggi diturunkan ke batas itu.",
      temperature: "0 sampai 2. Diabaikan oleh model yang tidak mendukungnya.",
      topP: "0 sampai 1.",
      stop: "Satu string stop atau daftarnya.",
      n: "Hanya 1 yang didukung. Nilai lain menghasilkan 400.",
      tools: "Function tool yang boleh dipanggil model. Lihat tool calling.",
      toolChoice: "none, auto, required, atau satu function dengan nama.",
    },
  },
  tools: {
    title: "Tool calling",
    intro:
      "Function calling bekerja seperti OpenAI. Anda mendeskripsikan function, model memutuskan untuk memanggil salah satunya, Anda menjalankannya lalu mengirim hasilnya kembali. Kami tidak pernah menjalankan tool Anda.",
    flow: {
      title: "Alurnya",
      step1: "Kirim tools bersama pesan Anda.",
      step2:
        "Model menjawab dengan `tool_calls` dan `finish_reason: tool_calls`. Setiap panggilan punya id, nama function, dan argumen berupa string JSON.",
      step3:
        "Jalankan function-nya sendiri. Tambahkan pesan assistant, lalu satu pesan tool per panggilan dengan `tool_call_id`-nya.",
      step4: "Panggil lagi. Model memakai hasilnya lalu menjawab.",
    },
    requestTitle: "1. Request dengan tools",
    responseTitle: "2. Model meminta panggilan",
    followUpTitle: "3. Kirim hasilnya",
    sdkTitle: "Alur yang sama dengan SDK Python",
    streamingTitle: "Streaming tool call",
    streamingBody:
      "Dengan `stream: true`, panggilan datang sebagai chunk `delta.tool_calls`, dialamatkan berdasarkan index. Chunk pertama untuk sebuah index membawa id dan `function.name`. Chunk berikutnya menambah `function.arguments`. Gabungkan semuanya, lalu parse JSON saat `finish_reason` bernilai `tool_calls`. Semua SDK OpenAI sudah melakukannya untuk Anda.",
    rules: {
      title: "Aturan",
      support:
        "Model harus mendukung tools: cek `supports_tools` di `GET /v1/models`. Model lain menghasilkan 400 `tools_not_supported`.",
      choice:
        "`tool_choice` none, auto, dan required bekerja seperti di OpenAI. Menyebut function yang tidak ada di tools menghasilkan 400.",
      names:
        "Nama function: huruf, angka, garis bawah, tanda hubung, maksimal 64 karakter.",
      billing:
        "Definisi tool dan hasil tool dihitung sebagai token input. Panggilan dihitung sebagai token output. Semuanya ditagih seperti token lain.",
    },
  },
  billing: {
    title: "Kredit dan tagihan",
    intro:
      "API memakai kredit yang sama dengan aplikasi chat, ditagih dengan aturan yang sama. Satu saldo, satu tagihan.",
    points: {
      price:
        "Untuk estimasi harga daftar, kalikan setiap jumlah token dengan tarif kreditnya per juta. Hitung setiap token input sekali saja: tanpa cache, dibaca, atau ditulis.",
      usage:
        "Setiap response melaporkan `usage.credits_charged`. Saldo Anda ada di aplikasi, di menu Kredit.",
      preflight:
        "Sebelum panggilan berjalan, kami mengecek saldo Anda terhadap estimasi terburuk. Jika kurang: HTTP 402 `insufficient_credits`, tidak ada yang berjalan, tidak ada yang ditagih.",
      real: "Jika penyedia melaporkan biaya, tagihan memakai biaya itu ditambah markup. Jika tidak, tagihan memakai tarif token yang berlaku. Biaya akhir yang dibulatkan ada di usage.credits_charged.",
      media:
        "Panggilan media ditagih dengan cara yang sama: biaya nyata penyedia ditambah markup kami jika penyedia melaporkannya, atau harga per model yang tercantum. Gambar ditagih per gambar, suara per karakter, transkripsi per detik audio, video saat klip siap, musik per klip.",
      keyCap:
        "Beri setiap key batas belanja bulanan di halaman API keys. Saat batas tercapai, key menjawab HTTP 402 `key_spend_limit_reached` sampai tanggal 1 bulan berikutnya (UTC). Batas ini juga membatasi panjang output, jadi satu balasan panjang tidak bisa jauh melewatinya. Key Anda yang lain tetap bekerja.",
      topup:
        "Kredit habis? Isi ulang dengan paket kredit, perpanjang, atau upgrade paket langganan Anda. Panggilan berikutnya langsung berfungsi.",
    },
  },
  limits: {
    title: "Batas laju",
    body: "Tidak ada batas laju tetap untuk akun berbayar. Penggunaan ditagih per request dari kredit Anda, dan panggilan berhenti dengan HTTP 402 saat kredit habis. Perlindungan penyalahgunaan yang longgar tetap berlaku (batas lonjakan yang tinggi dan batas stream bersamaan) agar loop yang lepas kendali tidak membebani layanan. Error 429 dari penyedia upstream diteruskan beserta header `Retry-After`. Jika Anda mendapat HTTP 429, tunggu selama `Retry-After` detik lalu coba lagi.",
  },
  errors: {
    title: "Error dan batas laju",
    intro:
      "Error memakai envelope OpenAI, jadi SDK memunculkan exception seperti biasa. Bercabanglah berdasarkan `error.code`, bukan pesannya.",
    shapeTitle: "Body error",
    shapeOpenAi: "Format OpenAI",
    shapeAnthropic: "Format Anthropic",
    codesTitle: "Kode error",
    columns: { status: "HTTP", code: "code", meaning: "Arti" },
    rows: {
      missingKey:
        "Tidak ada key yang dikirim. Kirim `Authorization: Bearer sk-unb-...` atau `x-api-key`.",
      invalidKey: "Key salah atau sudah dicabut.",
      paid: "Pembelian atau kredit dari tim kami membuka akses API.",
      credits: "Saldo tidak cukup untuk panggilan ini. Isi ulang.",
      cap: "Saldo berbayar kosong dan batas kredit gratis hari ini sudah tercapai. Isi ulang.",
      keyCap:
        "Key ini sudah mencapai batas bulanannya. Naikkan batasnya di halaman API keys atau tunggu tanggal 1 (UTC).",
      notFound: "Model tidak ada atau tidak tersedia untuk Anda.",
      invalid:
        "Request tidak valid: parameter tidak didukung, `tool_choice` salah, URL gambar salah.",
      contentPolicy:
        "Penyedia media menolak prompt ini. Tidak ada yang ditagih. Ubah kalimatnya atau pilih model lain.",
      consent:
        "Model tanpa sensor butuh konfirmasi 18+ satu kali di akun Anda. Konfirmasi sekali di halaman API keys, lalu coba lagi.",
      rate: "Perlindungan penyalahgunaan aktif (lonjakan atau stream bersamaan) atau 429 dari penyedia upstream. Baca `Retry-After` lalu coba lagi.",
      upstream:
        "Penyedia model gagal. Aman untuk dicoba lagi. Stream diakhiri dengan event error.",
      balance:
        "Kami tidak bisa membaca saldo Anda, jadi tidak ada yang berjalan. Coba lagi.",
    },
    streamNote:
      "Error yang terjadi di tengah stream datang sebagai event `data:` dengan objek error yang sama, diikuti `data: [DONE]`.",
  },
  responses: {
    title: "Responses API",
    intro:
      "Responses API OpenAI, format yang dipakai Codex CLI. Model, key, kredit, dan batas laju sama dengan chat completions.",
    request: {
      title: "Request",
      body: "input berupa string atau daftar item input. instructions adalah system prompt. Jawaban datang sebagai item output. Semua SDK OpenAI juga memberi Anda `output_text`.",
    },
    stream: {
      title: "Streaming",
      body: "Atur `stream: true` untuk event stream Responses: `response.created`, delta teks, lalu `response.completed` beserta usage.",
    },
    points: {
      tools:
        "Tools: function, custom, dan `local_shell`. Panggilan model kembali sebagai item output. Kirim setiap hasil kembali sebagai item `function_call_output` dengan `call_id` yang sama.",
      reasoning:
        "Model reasoning mengembalikan item reasoning di samping jawaban.",
      billing:
        "Tagihan, id model, error, dan batas laju bekerja persis seperti chat completions.",
    },
  },
  messages: {
    title: "Messages API",
    intro:
      "Messages API Anthropic, format yang dipakai Claude Code dan SDK Anthropic. Pakai base URL tanpa `/v1`: klien menambahkan `/v1/messages` sendiri.",
    request: {
      title: "Request",
      body: "Request Messages standar: model, `max_tokens`, system, messages. Blok teks dan gambar masuk, blok teks dan `tool_use` keluar.",
    },
    stream: {
      title: "Streaming",
      body: "Atur `stream: true` untuk server-sent events Anthropic, dari `message_start` sampai `message_stop`.",
    },
    points: {
      auth: "Autentikasi: `x-api-key` atau `Authorization: Bearer`. Keduanya menerima key sk-unb Anda.",
      models:
        "Model: id apa pun dari `GET /v1/models`. Id Anthropic yang dikirim Claude Code secara default, seperti `claude-sonnet-4-5-20250929`, dipetakan ke model Claude kami yang sesuai.",
      tools:
        "Tools: blok `tool_use` keluar, blok `tool_result` kembali, seperti di API Anthropic.",
      billing:
        "Kredit sama, harga sama, batas laju sama dengan semua endpoint lain.",
    },
    countTokens: {
      title: "Hitung token",
      body: "`POST /v1/messages/count_tokens` menghitung token input dari request Messages tanpa menjalankan model. Claude Code memanggilnya untuk mengelola konteksnya.",
    },
  },
  images: {
    title: "Gambar",
    intro:
      "Format gambar OpenAI. Model apa pun dengan modality image dari `GET /v1/models`. Bekerja dengan klien images di setiap SDK OpenAI.",
    generate: {
      title: "Buat gambar",
      body: "Kirim JSON dengan field berikut. Jawabannya berisi satu url per gambar.",
    },
    params: {
      model: "Wajib. Id apa pun dengan modality `image` dari `GET /v1/models`.",
      prompt: "Wajib. Apa yang ingin digambar, maksimal 2000 karakter.",
      n: "Gambar per panggilan, 1 sampai {{maxImages}}. Setiap gambar ditagih.",
      size: "`WIDTHxHEIGHT` seperti `1024x1024`, atau `auto`. Kami memilih ukuran terdekat yang bisa dirender model.",
      aspectRatio:
        "Ekstensi kami: `1:1 | 16:9 | 9:16 | 4:3 | 3:4 | 3:2 | 2:3 | 21:9`. Diutamakan dibanding size.",
      quality:
        "`standard | hd | low | medium | high | auto`. `hd` dan `high` meminta tier detail jika modelnya punya.",
      responseFormat:
        "`url` (default, tautan bertanda tangan yang berlaku 7 hari) atau `b64_json`.",
    },
    edit: {
      title: "Edit gambar",
      body: "Satu gambar input plus prompt. Unggah sebagai field multipart image, atau kirim `image_url` (https atau data URL base64) dalam JSON. Model harus menerima input gambar: `input_modalities` berisi image. Mask tidak didukung; jelaskan perubahannya di prompt.",
    },
    points: {
      size: "Kami memilih ukuran dan rasio terdekat yang bisa dirender model.",
      format:
        "url adalah tautan bertanda tangan ke file yang disimpan, berlaku 7 hari tanpa key. `b64_json` mengembalikan byte-nya langsung.",
      billing:
        "Ditagih per gambar. `credits_charged` di response menunjukkan biaya panggilan.",
    },
  },
  speech: {
    title: "Teks ke suara",
    intro:
      "Teks masuk, byte audio keluar. model adalah id suara dari `GET /v1/models` (modality speech), seperti `openai-nova`. Gaya OpenAI juga bisa: model `tts-1` dengan voice nova.",
    points: {
      voices:
        "input maksimal {{maxChars}} karakter. speed 0.25 sampai 4 untuk suara OpenAI, NanoGPT, dan ElevenLabs.",
      formats:
        "`response_format` mp3 (default), opus, aac, flac, wav, atau pcm. Format yang tersedia tergantung penyedia suaranya; format lain menjawab 400 beserta daftarnya.",
      billing:
        "Ditagih per karakter. Header `X-Credits-Charged` menunjukkan biaya panggilan.",
    },
  },
  transcriptions: {
    title: "Transkripsi",
    intro:
      "Suara ke teks, format OpenAI Whisper. Unggahan multipart, panggilan SDK yang sama dengan yang sudah Anda pakai.",
    transcribe: {
      title: "Transkripsikan",
      body: "file maksimal {{maxMb}} MB (mp3, mp4, m4a, wav, webm, ogg, flac), model seperti `whisper-1`, language opsional. `response_format` json, text, srt, `verbose_json`, atau vtt.",
    },
    translate: {
      title: "Terjemahkan ke bahasa Inggris",
      body: "`POST /v1/audio/translations`: bahasa lisan apa pun masuk, teks bahasa Inggris keluar. Berjalan di `whisper-1`. Format sama dengan transkripsi.",
    },
    points: {
      billing: "Ditagih per detik audio.",
    },
  },
  videos: {
    title: "Video",
    intro:
      "Asinkron, mengikuti bentuk API video OpenAI. Panggilan langsung menjawab dengan sebuah job. Poll job-nya, lalu unduh MP4-nya.",
    create: {
      title: "Mulai job",
      body: "model, prompt, seconds, size atau `aspect_ratio`, resolution, `negative_prompt`. Jawabannya berupa objek video dengan status queued.",
    },
    poll: {
      title: "Poll dan unduh",
      body: "`GET /v1/videos/{id}` mengembalikan status (queued, `in_progress`, completed, failed), progress, dan url bertanda tangan setelah selesai. Polling gratis dan tidak terkena batas penyalahgunaan. `GET /v1/videos/{id}/content` men-stream MP4-nya.",
    },
    points: {
      image:
        "Gambar ke video: kirim `image_url` dalam JSON atau `input_reference` sebagai unggahan multipart. Gambar itu menjadi frame pertama.",
      billing:
        "Ditagih saat video siap, per detik video. `credits_charged` menunjukkan biayanya.",
      failed: "Job yang gagal tidak dikenai biaya. error menjelaskan sebabnya.",
    },
  },
  music: {
    title: "Musik",
    intro:
      "Asinkron seperti video. Mulai job, poll `GET /v1/music/{id}`, unduh `GET /v1/music/{id}/content`.",
    startTitle: "Mulai job",
    pollTitle: "Poll dan unduh",
    points: {
      seconds:
        "seconds: sekitar 8, 20, atau 30. Model bisa membulatkannya. Jelaskan gaya, suasana, instrumen, dan tempo di prompt.",
      billing:
        "Ditagih per klip setelah siap. Job yang gagal tidak dikenai biaya.",
    },
  },
  embeddings: {
    title: "Embedding",
    intro:
      "Teks masuk, vektor keluar. Bangun pencarian, RAG, dan deduplikasi dengan key yang sama untuk chat tanpa sensor. SDK OpenAI bawaan langsung berfungsi: `client.embeddings.create`.",
    points: {
      models:
        "model adalah id embedding dari `GET /v1/models` (modality embedding): OpenAI text-embedding-3 small dan large, BGE-M3, Qwen3 Embedding, Gemini, Mistral, Voyage, dan lainnya. Nama OpenAI polos seperti `text-embedding-3-small` juga bisa.",
      batch:
        "input berupa satu string atau array berisi hingga {{maxInputs}} string. Satu vektor per input, dengan urutan yang sama.",
      options:
        "`dimensions` memperpendek vektor pada model yang mendukungnya. `encoding_format` base64 mengembalikan byte float32 little-endian.",
      billing:
        "Ditagih per token input sesuai biaya nyata penyedia ditambah markup, tidak pernah untuk panggilan yang gagal. `credits_charged` dan header `X-Credits-Charged` menunjukkan biaya panggilan.",
    },
  },
  mediaFiles: {
    title: "File media",
    intro:
      "Setiap url di response media mengarah ke sini. Tautan bertanda tangan berfungsi tanpa key selama 7 hari, jadi Anda bisa memberikannya ke browser atau pengguna. Dengan API key Anda, path yang sama bisa dipakai kapan saja.",
  },
  codingTools: {
    title: "Alat coding",
    intro:
      "Satu base URL, satu key. Codex CLI dan Claude Code terhubung secara native. OpenCode, Continue, Aider, dan Cline memakai chat completions. Pilih alat Anda, salin bloknya, jalankan.",
    keyPage:
      "Halaman API keys menampilkan blok yang sama dengan key Anda sudah terisi.",
    keyPageCta: "Ambil dengan key Anda",
    guide: "Baca panduan alat coding",
  },
  sdks: {
    title: "Contoh SDK",
    intro:
      "SDK resmi OpenAI dan Anthropic bekerja tanpa perubahan. Atur base URL dan key, sisa kode Anda tetap sama.",
    chat: "Chat",
    stream: "Streaming",
    responses: "Responses API",
    anthropic: "SDK Anthropic",
    images: "Gambar",
    speech: "Suara",
    transcription: "Transkripsi",
  },
  guides: {
    title: "Panduan",
    intro:
      "Panduan lebih lengkap: pindah dari OpenAI atau OpenRouter, model tanpa sensor lewat API, dan memasang key Anda di alat coding.",
  },
  cta: {
    title: "Bangun dengan semua model.",
    subtitle: "Buat key, arahkan SDK Anda ke sini, lalu rilis.",
    button: "Buat API key",
    secondary: "Bandingkan langganan",
  },
};
