import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  bounceSync: {
    alertSubject: "{{provider}} menolak email kami",
    alertBody:
      "{{provider}} menolak email ke {{count}} penerima berbeda di grup ini. Alasan SMTP: {{reason}}.",
    alertBlocklisted:
      "{{code}} (IP atau jaringan pengirim masuk daftar blokir)",
    alertPolicy: "{{code}} (kebijakan penyedia email penerima)",
    title: "Sinkronkan kegagalan kirim email pendaftaran",
    description:
      "Periksa kotak masuk sistem untuk email konfirmasi pendaftaran yang gagal terkirim.",
    marked: "Pendaftaran diperbarui",
    result: "Pendaftaran diperbarui: {{count}}",
    productionOnly:
      "Sinkronisasi pengiriman pendaftaran hanya berjalan di produksi.",
    mailboxUnavailable:
      "Tidak dapat memeriksa kotak masuk sistem untuk email pendaftaran yang gagal.",
  },
  events: {
    started: "Pendaftaran dimulai",
    emailSent: "Email konfirmasi terkirim",
    sendFailed: "Email konfirmasi gagal dikirim",
    bounced: "Email konfirmasi mental",
    expired: "Konfirmasi kedaluwarsa",
    confirmed: "Email terkonfirmasi",
    reminderSent: "Pengingat terkirim",
  },
  reminder: {
    subject: "Akun {{appName}} Anda tinggal satu klik lagi",
    hint: "Anda sempat memulai pendaftaran, tetapi belum mengonfirmasi email. Konfirmasi sekarang dan dapatkan {{credits}} kredit gratis setiap bulan. Kode dan tombol di bawah ini berlaku 24 jam dan menggantikan email sebelumnya.",
    button: "Konfirmasi dan masuk",
    ignore:
      "Merasa tidak mendaftar? Abaikan email ini. Tanpa diklik, akun tidak akan dibuat.",
  },
  confirmation: {
    linkSent:
      "Email konfirmasi baru sudah dikirim. Buka emailnya dan ikuti tautan untuk masuk.",
    bouncedTitle: "Email konfirmasi gagal terkirim",
    changeAddress: "Ganti alamat email",
    description:
      "Selesaikan pendaftaran dengan kode atau tautan dari email Anda.",
    title: "Cek kotak masuk Anda",
    sent: "Masukkan kode yang kami kirim ke {{email}}. Berlaku 30 menit.",
    code: "Kode 6 digit",
    confirm: "Konfirmasi dan masuk",
    change: "Salah alamat? Ubah di sini",
    resend: "Kirim ulang kode",
    countdown: "Kirim ulang dalam {{seconds}} dtk",
    microsoftDelay:
      "Outlook dan Hotmail sedang telat mengirimkan email kami. Kode Anda bisa datang terlambat. Cek folder spam atau pakai alamat lain. Kode baru membatalkan kode sebelumnya.",
    save: "Kirim ke alamat ini",
    cancel: "Batal",
    email: "Alamat email",
    hint: "Masukkan kode ini untuk menyelesaikan pembuatan akun, atau pakai tautan di bawah dalam 30 menit.",
    bounce:
      "Email konfirmasi ke {{email}} tidak bisa dikirim. Periksa lagi alamatnya atau pakai alamat lain.",
    bouncePolicy:
      "Penyedia email kamu menolak pesan kami. Coba pakai alamat lain.",
    bounceMailboxMissing:
      "Penyedia email melaporkan bahwa {{email}} tidak ditemukan. Periksa ejaannya atau pakai alamat lain.",
    bounceMailboxFull:
      "Kotak masuk {{email}} penuh. Kosongkan ruang lalu kirim ulang kode, atau pakai alamat lain.",
    invalid:
      "Kode atau tautan ini tidak valid atau sudah kedaluwarsa. Minta kode baru.",
    cooldown:
      "Terlalu banyak permintaan. Tunggu sebentar sebelum meminta kode lagi.",
    domain: "Domain ini tidak bisa menerima email. Periksa alamatnya.",
    sendFailed:
      "Kami belum berhasil mengirim email ke {{email}}. Periksa alamatnya atau coba kirim lagi.",
    doneDeferred: "Kamu sudah masuk. Alamat email bisa diverifikasi nanti.",
    done: "Email terkonfirmasi. Anda sudah masuk.",
    newsletter:
      "Konfirmasi ini juga mendaftarkan Anda ke buletin yang Anda pilih.",
    link: "Konfirmasi email saya",
    pendingId: "Referensi pendaftaran",
    token: "Token tautan konfirmasi email",
    callback: "Jalur kembali",
    suggestion: "Maksud Anda {{email}}?",
    expired:
      "Sesi pendaftaran ini sudah kedaluwarsa. Mulai ulang untuk mendapatkan kode baru.",
    retry: "Mulai daftar lagi",
    subject: "{{code}} adalah kode {{appName}} Anda",
    wrongCode: "Kode salah. Gunakan kode dari email terbaru lalu coba lagi.",
    staleLink:
      "Tautan ini berasal dari email lama. Buka email terbaru atau masukkan kodenya.",
    alreadyConfirmed: "Email ini sudah terkonfirmasi. Masuk untuk melanjutkan.",
    login: "Masuk",
  },
  category: "Pengguna",

  _components: {
    passwordStrength: {
      label: "Kekuatan kata sandi",
      weak: "Lemah",
      fair: "Cukup",
      good: "Baik",
      strong: "Kuat",
      requirement: {
        minLength: {
          icon: "✗",
          text: "Minimal 8 karakter",
        },
        uppercase: {
          icon: "✗",
          text: "Minimal satu huruf besar",
        },
        lowercase: {
          icon: "✗",
          text: "Minimal satu huruf kecil",
        },
        number: {
          icon: "✗",
          text: "Minimal satu angka",
        },
        special: {
          icon: "!",
          text: "Karakter khusus (opsional, bikin sandi lebih kuat)",
        },
      },
    },
    post: {
      title: "_components",
      description: "Endpoint _components",
      form: {
        title: "Konfigurasi _components",
        description: "Atur parameter _components",
      },
      response: {
        title: "Respons",
        description: "Data respons _components",
      },
      errors: {
        unauthorized: {
          title: "Tidak diizinkan",
          description: "Autentikasi diperlukan",
        },
        validation: {
          title: "Galat validasi",
          description: "Parameter permintaan tidak valid",
        },
        server: {
          title: "Galat server",
          description: "Terjadi kesalahan internal pada server",
        },
        unknown: {
          title: "Galat tidak diketahui",
          description: "Terjadi kesalahan yang tidak diketahui",
        },
        network: {
          title: "Galat jaringan",
          description: "Terjadi gangguan jaringan",
        },
        forbidden: {
          title: "Akses ditolak",
          description: "Akses ditolak",
        },
        notFound: {
          title: "Tidak ditemukan",
          description: "Sumber daya tidak ditemukan",
        },
        conflict: {
          title: "Konflik",
          description: "Terjadi konflik data",
        },
      },
      success: {
        title: "Berhasil",
        description: "Operasi berhasil diselesaikan",
      },
    },
  },
  title: "Pendaftaran pengguna",
  titleShort: "Buat akun",
  description: "Endpoint pendaftaran pengguna",
  tag: "Autentikasi",
  form: {
    title: "Buat akun Anda",
    description: "Semua model. Aturan Anda. Mulai gratis.",
    privacy:
      "Email hanya untuk masuk. Tanpa nomor HP, tanpa kartu kredit, tanpa pelacak pihak ketiga.",
  },
  actions: {
    submit: "Kirim kode konfirmasi",
    submitting: "Mengirim kode…",
  },
  fields: {
    privateName: {
      label: "Nama panggilan pribadi",
      description:
        "Nama yang dipakai AI untuk menyapa Anda. Tidak pernah tampil ke orang lain.",
      placeholder: "mis. Dimas",
      validation: {
        required: "Nama panggilan pribadi wajib diisi",
        minLength: "Nama minimal 2 karakter",
        maxLength: "Nama maksimal 100 karakter",
      },
    },
    publicName: {
      label: "Nama publik",
      description: "Ditampilkan di obrolan bersama dan forum.",
      placeholder: "mis. dimas_dev",
      validation: {
        required: "Nama tampilan wajib diisi",
        minLength: "Nama tampilan minimal 2 karakter",
        maxLength: "Nama tampilan maksimal 100 karakter",
      },
    },
    email: {
      label: "Email",
      description: "Hanya untuk masuk. Tidak pernah dibagikan.",
      placeholder: "you@example.com",
      help: "Alamat ini akan menjadi email masuk dan kontak utama Anda",
      validation: {
        required: "Email wajib diisi",
        invalid: "Masukkan alamat email yang valid",
      },
    },
    password: {
      label: "Kata sandi",
      description:
        "Minimal 8 karakter dengan huruf besar, huruf kecil, dan angka. Simpan baik-baik: enkripsi ujung-ke-ujung segera hadir, dan setelah itu reset sandi akan menghapus riwayat obrolan Anda.",
      placeholder: "Buat kata sandi",
      validation: {
        required: "Kata sandi wajib diisi",
        minLength: "Kata sandi minimal 8 karakter",
        complexity:
          "Kata sandi harus memuat huruf besar, huruf kecil, dan angka",
      },
    },
    confirmPassword: {
      label: "Konfirmasi kata sandi",
      validation: {
        required: "Konfirmasi kata sandi Anda",
        minLength: "Kata sandi minimal 8 karakter",
        mismatch: "Kata sandi tidak cocok",
      },
    },
    subscribeToNewsletter: {
      label: "Gabung buletin untuk bonus kredit gratis setiap bulan",
      description:
        "Konfirmasi alamat email untuk mengaktifkan bonus buletin bulanan.",
      checkboxLabel: "Gabung buletin: +{{credits}} kredit gratis setiap bulan",
      hint: "Model baru dan kabar produk setiap beberapa minggu. Bisa berhenti kapan saja.",
      tooltip:
        "Klik tautan di email sambutan buletin untuk mendapatkan tambahan {{credits}} kredit tiap bulan, total {{total}}, selama Anda tetap berlangganan.",
    },
    acceptTerms: {
      label:
        "Saya menyetujui Ketentuan Layanan dan menyatakan berusia minimal 13 tahun.",
      description:
        "Saya menyetujui Ketentuan Layanan dan menyatakan berusia minimal 13 tahun.",
      termsLink: "Ketentuan Layanan",
      conditionsLink: "Kebijakan Privasi",
      descriptionPrefix: "Baca",
      descriptionAnd: "dan",
      descriptionSuffix: ".",
      validation: {
        required:
          "Setujui Ketentuan Layanan dan pastikan Anda berusia minimal 13 tahun untuk melanjutkan.",
      },
    },
    referralCode: {
      label: "Kode referral (opsional)",
      description:
        "Punya kode dari teman? Mereka dapat imbalan saat Anda berlangganan.",
      placeholder: "Masukkan kode",
      labelPrefilled: "Kode referral",
      subscriptionBonus:
        "+{{credits}} kredit bonus pada langganan pertama Anda.",
      descriptionPrefilled:
        "Teman Anda mendapat imbalan saat Anda membuat akun.",
      validation: {
        invalid:
          "Kode referral itu tidak ditemukan atau sudah tidak aktif. Perbaiki atau kosongkan kolom ini.",
      },
    },
    supportedSkillId: {
      label: "Dukung kreator",
      description:
        "Pendaftaran Anda mendukung kreator skill ini dengan bonus +5% dari langganan Anda.",
      selectorTitle: "Dukung kreator",
      selectorDescription:
        "Anda menambahkan skill dari kreator independen ke favorit. Pilih satu untuk didukung: mereka mendapat +5% dari langganan Anda. Bisa diubah kapan saja.",
      selectorNone: "Tidak ada (lewati)",
    },
    localFavorites: {
      label: "Favorit lokal",
    },
  },

  footer: {
    alreadyHaveAccount: "Sudah punya akun? Masuk",
  },
  errors: {
    title: "Pendaftaran gagal",
    validation: {
      title: "Galat validasi",
      description: "Periksa kembali data Anda lalu coba lagi",
    },
    unauthorized: {
      title: "Tidak diizinkan",
      description: "Autentikasi diperlukan",
    },
    server: {
      title: "Galat server",
      description: "Terjadi kesalahan internal pada server",
    },
    unknown: {
      title: "Galat tidak diketahui",
      description: "Terjadi kesalahan tak terduga",
    },
    conflict: {
      title: "Akun sudah terdaftar",
      description: "Akun dengan email ini sudah ada",
      detail: "Akun dengan email ini sudah terdaftar. Langsung masuk saja.",
    },
    disposableEmail: {
      title: "Perlu email permanen",
      detail:
        "Email sekali pakai tidak bisa digunakan untuk mendaftar. Pakai alamat email permanen.",
    },
    userNotFound: "Akun untuk {{email}} tidak ditemukan",
    forbidden: {
      title: "Akses ditolak",
      description: "Akses ditolak",
    },
    network: {
      title: "Galat jaringan",
      description: "Terjadi gangguan jaringan",
    },
    notFound: {
      title: "Tidak ditemukan",
      description: "Sumber daya tidak ditemukan",
    },
    unsaved: {
      title: "Perubahan belum disimpan",
      description: "Ada perubahan yang belum Anda simpan",
    },
    autoLoginFailed:
      "Akun sudah dibuat, tetapi gagal masuk otomatis. Masuk dengan kata sandi baru Anda.",
    internal: {
      title: "Pendaftaran gagal untuk {{email}}: {{error}}",
      description: "Terjadi kesalahan internal",
    },
  },
  emailCheck: {
    title: "Cek ketersediaan email",
    description: "Periksa apakah email tersedia untuk pendaftaran",
    tag: "Cek email",
    fields: {
      email: {
        label: "Alamat email",
        description: "Email yang akan diperiksa",
        placeholder: "Masukkan alamat email",
        validation: {
          invalid: "Format email tidak valid",
        },
      },
    },
    response: {
      title: "Hasil cek email",
      description: "Hasil pemeriksaan ketersediaan email",
      available: "Email tersedia",
      message: "Pesan ketersediaan",
    },
    errors: {
      validation: {
        title: "Email tidak valid",
        description: "Masukkan alamat email yang valid",
      },
      internal: {
        title: "Gagal memeriksa {{email}}: {{error}}",
        description: "Terjadi kesalahan saat memeriksa ketersediaan email",
      },
      unknown: {
        title: "Galat tidak diketahui",
        description: "Terjadi kesalahan tak terduga",
      },
      conflict: {
        title: "Email sudah digunakan",
        description: "Email ini sudah terdaftar",
      },
      forbidden: {
        title: "Akses ditolak",
        description: "Anda tidak memiliki izin untuk memeriksa email ini",
      },
      network: {
        title: "Galat jaringan",
        description: "Terjadi gangguan jaringan saat memeriksa email",
      },
      notFound: {
        title: "Layanan tidak ditemukan",
        description: "Layanan cek email sedang tidak tersedia",
      },
      unauthorized: {
        title: "Tidak diizinkan",
        description: "Autentikasi diperlukan untuk memeriksa email",
      },
      unsaved: {
        title: "Perubahan belum disimpan",
        description: "Ada perubahan yang belum Anda simpan",
      },
    },
    success: {
      title: "Cek email selesai",
      description: "Ketersediaan email berhasil diperiksa",
    },
  },
  post: {
    title: "Buat akun",
    description: "Endpoint pendaftaran",
    form: {
      title: "Konfigurasi pendaftaran",
      description: "Atur parameter pendaftaran",
    },
    response: {
      title: "Respons",
      description: "Data respons pendaftaran",
      success: "Pendaftaran berhasil",
      message: "Pesan status",
      userId: "ID pengguna",
      nextSteps: "Langkah berikutnya",
    },
    errors: {
      unauthorized: {
        title: "Tidak diizinkan",
        description: "Autentikasi diperlukan",
      },
      validation: {
        title: "Galat validasi",
        description: "Parameter permintaan tidak valid",
      },
      server: {
        title: "Galat server",
        description: "Terjadi kesalahan internal pada server",
      },
      unknown: {
        title: "Galat tidak diketahui",
        description: "Terjadi kesalahan yang tidak diketahui",
      },
      network: {
        title: "Galat jaringan",
        description: "Terjadi gangguan jaringan",
      },
      forbidden: {
        title: "Akses ditolak",
        description: "Akses ditolak",
      },
      notFound: {
        title: "Tidak ditemukan",
        description: "Sumber daya tidak ditemukan",
      },
      conflict: {
        title: "Konflik",
        description: "Terjadi konflik data",
      },
      unsaved: {
        title: "Perubahan belum disimpan",
        description: "Ada perubahan yang belum Anda simpan",
      },
    },
    success: {
      title: "Berhasil",
      description: "Operasi berhasil diselesaikan",
      processing: "Pendaftaran berhasil diproses",
    },
  },
  response: {
    title: "Respons",
    description: "Data respons pendaftaran",
    success: "Pendaftaran berhasil",
    message: "Pesan status",
    user: {
      id: "ID pengguna",
      email: "Alamat email",
      firstName: "Nama depan",
      lastName: "Nama belakang",
      privateName: "Nama pribadi",
      publicName: "Nama publik",
      imageUrl: "URL foto profil",
      verificationRequired: "Verifikasi diperlukan",
    },
    verificationInfo: {
      title: "Verifikasi email",
      description: "Detail proses verifikasi email",
      emailSent: "Email terkirim",
      expiresAt: "Verifikasi berakhir pada",
      checkSpamFolder: "Periksa folder spam",
    },
    nextSteps: "Langkah berikutnya",
  },
  success: {
    title: "Cek kotak masuk Anda",
    description: "Masukkan kode dari email Anda.",
  },
  email: {
    subject: "Akun siap. Selamat datang di {{appName}}",
    previewText:
      "Halo {{privateName}}, akun Anda sudah siap. Ngobrol dengan Claude, GPT, Gemini, DeepSeek, dan {{modelCount}} model lainnya. Gratis, tanpa kartu.",
    headline: "Akun Anda sudah siap.",
    greeting: "Halo {{privateName}},",
    intro:
      "Selamat datang di {{appName}}. Claude, GPT, Gemini, dan DeepSeek, lengkap dengan model open-source dan tanpa sensor, semua dalam satu akun dengan satu saldo kredit.",
    models: {
      title: "{{modelCount}} model dalam 3 kategori",
      mainstream: "Utama",
      open: "Open source",
      uncensored: "Tanpa sensor",
    },
    free: {
      title: "Yang Anda dapat gratis, selamanya:",
      credits:
        "{{freeCreditsSignedIn}} kredit gratis setiap bulan, +{{freeCreditsNewsletterBonus}} lewat buletin. Tanpa kartu",
      allModels: "Akses ke semua {{modelCount}} model AI",
      uncensored: "Model tanpa sensor yang langsung menjawab pertanyaan Anda",
      chatModes: "Mode obrolan Pribadi, Penyamaran, Bersama, dan Publik",
      noCard: "Tanpa kartu kredit. Selamanya.",
    },
    verify: {
      note: "Kredit gratis Anda aktif begitu alamat email ini dikonfirmasi.",
      cta: "Konfirmasi email, ambil {{freeCreditsSignedIn}} kredit",
    },
    ctaButton: "Mulai ngobrol sekarang",
    upgrade: {
      title: "Butuh lebih banyak?",
      desc: "Langganan mulai {{subscriptionPrice}}/bulan untuk {{subscriptionCredits}} kredit, hingga {{ultraCredits}} kredit seharga {{ultraPrice}}. Pelanggan juga bisa menambah paket kredit yang tidak pernah kedaluwarsa.",
      cta: "Lihat paket langganan",
    },
    signoff: "Selamat mencoba,\nTim {{appName}}",
    ps: "Catatan: Gunakan mode Penyamaran agar percakapan hanya tersimpan di perangkat Anda. Kami tidak pernah menyimpannya di server kami (media yang dibuat disimpan sementara karena alasan teknis).",
  },
  emailTemplates: {
    welcome: {
      name: "Email sambutan pendaftaran",
      description:
        "Email sambutan yang dikirim ke pengguna setelah berhasil membuat akun",
      category: "Autentikasi",
      preview: {
        privateName: {
          label: "Nama pribadi",
          description: "Nama panggilan pribadi pengguna",
        },
        userId: {
          label: "ID pengguna",
          description: "Pengenal unik pengguna",
        },
        leadId: {
          label: "ID prospek",
          description: "Pengenal prospek pengguna",
        },
      },
    },
  },
};
