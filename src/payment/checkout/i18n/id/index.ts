import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  guardianConsent:
    "Jika berusia di bawah 18 tahun, Anda perlu persetujuan orang tua atau wali sah untuk melakukan pembelian dan berlangganan.",
  // Main checkout titles and descriptions
  title: "Mulai pembayaran langganan",
  titleShort: "Pembayaran",
  description: "Buat sesi pembayaran Stripe untuk langganan",
  category: "Langganan",

  // Tags
  tags: {
    subscription: "langganan",
    checkout: "pembayaran",
    stripe: "stripe",
  },

  // Form configuration
  form: {
    title: "Pengaturan pembayaran",
    description: "Atur parameter sesi pembayaran",
    fields: {
      planId: {
        label: "Paket langganan",
        description: "Pilih paket langganan",
        placeholder: "Pilih paket",
      },
      billingInterval: {
        label: "Periode penagihan",
        description: "Pilih seberapa sering tagihan dikirim",
        placeholder: "Pilih periode penagihan",
      },
      provider: {
        label: "Penyedia pembayaran",
        description: "Pilih cara bayar",
        placeholder: "Pilih penyedia pembayaran",
      },
      metadata: {
        label: "Metadata",
        description: "Metadata tambahan untuk sesi pembayaran",
        placeholder: "Masukkan metadata dalam format JSON",
      },
    },
  },

  // Response fields
  response: {
    success: "Sesi pembayaran berhasil dibuat",
    sessionId: "ID sesi Stripe",
    checkoutUrl: "URL pembayaran",
    message: "Pesan status",
  },

  // Error types
  errors: {
    validation: {
      title: "Kesalahan validasi",
      description: "Parameter permintaan tidak valid",
    },
    network: {
      title: "Gangguan jaringan",
      description: "Koneksi jaringan bermasalah",
    },
    unauthorized: {
      title: "Autentikasi diperlukan",
      description: "Autentikasi diperlukan",
    },
    forbidden: {
      title: "Akses ditolak",
      description: "Akses ditolak",
    },
    notFound: {
      title: "Tidak ditemukan",
      description: "Sumber daya tidak ditemukan",
    },
    serverError: {
      title: "Kesalahan server",
      description: "Terjadi kesalahan internal pada server",
    },
    unknown: {
      title: "Kesalahan tak dikenal",
      description: "Terjadi kesalahan tak dikenal",
    },
    unsavedChanges: {
      title: "Perubahan belum disimpan",
      description: "Ada perubahan yang belum disimpan",
    },
    conflict: {
      title: "Konflik",
      description: "Terjadi konflik data",
    },
  },

  // Success types
  success: {
    title: "Berhasil",
    description: "Sesi pembayaran berhasil dibuat",
  },

  // POST endpoint specific translations
  post: {
    title: "Buat sesi pembayaran",
    description: "Buat sesi pembayaran baru untuk langganan",
    form: {
      title: "Pengaturan sesi pembayaran",
      description: "Atur parameter sesi pembayaran",
    },
    response: {
      title: "Respons pembayaran",
      description: "Data respons sesi pembayaran",
    },
    errors: {
      alreadySubscribed: {
        detail: "Anda sudah memiliki langganan aktif (pengguna {{userId}})",
        title: "Sudah berlangganan",
        description: "Anda sudah memiliki langganan aktif",
      },
      validation: {
        title: "Kesalahan validasi",
        description: "Parameter pembayaran tidak valid",
        reason: {
          yearlyNotAvailable:
            "Penagihan tahunan hanya tersedia untuk paket {{plan}}. Pilih penagihan bulanan.",
        },
      },
      network: {
        title: "Gangguan jaringan",
        description: "Koneksi jaringan bermasalah",
      },
      unauthorized: {
        title: "Autentikasi diperlukan",
        description: "Autentikasi diperlukan",
      },
      forbidden: {
        title: "Akses ditolak",
        description: "Akses ditolak",
      },
      notFound: {
        detail: "Akun untuk pengguna {{userId}} tidak ditemukan",
        title: "Tidak ditemukan",
        description: "Sesi pembayaran tidak ditemukan",
      },
      server: {
        detail: "Gagal memulai pembayaran: {{error}}",
        title: "Kesalahan server",
        description: "Terjadi kesalahan internal pada server",
      },
      unknown: {
        title: "Kesalahan tak dikenal",
        description: "Terjadi kesalahan tak dikenal",
      },
      unsavedChanges: {
        title: "Perubahan belum disimpan",
        description: "Ada perubahan yang belum disimpan",
      },
      conflict: {
        title: "Konflik",
        description: "Terjadi konflik data",
      },
    },
    success: {
      title: "Berhasil",
      description: "Sesi pembayaran berhasil dibuat",
    },
  },

  // General error message
  error: "Terjadi kesalahan saat pembayaran",
  errorDetail: "Pembayaran gagal: {{error}}",

  // Subscription plan labels
  plans: {
    starter: {
      title: "Starter",
    },
    plus: {
      title: "Plus",
    },
    pro: {
      title: "Pro",
    },
    ultra: {
      title: "Ultra",
    },
  },

  enums: {
    paymentProvider: {
      stripe: "Stripe",
      nowpayments: "NowPayments",
      whop: "Whop",
    },
  },

  // Billing interval labels
  billing: {
    monthly: "Bulanan",
    yearly: "Tahunan",
  },
  availability: {
    whopCardLabel: "Kartu",
    whopCardDescription:
      "Visa, Mastercard, dan kartu lainnya. Pembayaran aman melalui Whop.",
    cardPaused:
      "Pembayaran dengan kartu sedang dijeda. Anda bisa langsung membayar dengan kripto.",
    cardPausedError:
      "Pembayaran dengan kartu sedang dijeda. Pilih kripto untuk menyelesaikan pembayaran.",
    cardBlocked:
      "Pembayaran dengan kartu dinonaktifkan pada akun ini untuk melindungi dari penipuan kartu curian. Anda tetap bisa membayar dengan kripto.",
    cardBlockedNoCrypto:
      "Pembayaran dengan kartu dinonaktifkan pada akun ini untuk melindungi dari penipuan kartu curian.",
    cardBlockedAppeal: "Ajukan banding atas keputusan ini",
    nowpaymentsCardLabel: "Kartu atau kripto (NOWPayments)",
    nowpaymentsCardDescription:
      "Visa, Mastercard, Apple Pay, Google Pay, atau Bitcoin, Ethereum, dan lainnya",
    cryptoAmountBelowMinimum:
      "Jumlah ini di bawah batas minimum pembayaran kripto. Tambahkan paket kredit atau pilih paket langganan yang lebih besar.",
    providerFailedError:
      "Pembayaran dengan kartu sedang tidak merespons. Coba lagi dalam satu menit atau bayar dengan kripto.",
  },
  retry: {
    failedTitle: "Pembayaran gagal",
    pendingTitle: "Pembayaran belum selesai",
    nothingCharged: "Anda belum dikenai biaya.",
    pendingBody: "Lanjutkan pembayaran atau pilih cara bayar lain.",
    reason: {
      funds: "Menurut bank, dana pada kartu Anda tidak mencukupi.",
      bankDeclined: "Bank Anda menolak pembayaran.",
      notAllowed:
        "Kartu Anda memblokir jenis pembelian ini. Cek di aplikasi bank apakah pembayaran online atau internasional diaktifkan.",
      security:
        "Bank menahan pembayaran untuk pemeriksaan keamanan. Setujui melalui aplikasi bank atau gunakan kartu lain.",
      cardDetails:
        "Detail kartu tidak diterima. Periksa nomor kartu, tanggal kedaluwarsa, dan CVC.",
      other: "Pembayaran ditolak.",
    },
    retryCard: "Coba lagi dengan kartu",
    retryCardHint: "Anda bisa memakai kartu lain di halaman yang sama.",
    payCrypto: "Bayar dengan kripto",
    payCryptoHint:
      "Bitcoin, USDT, Ethereum, dan 100+ koin. Pembayaran langsung tanpa perantara bank.",
    localMethods:
      "Pembayaran kartu terus gagal? Jika tersedia di Whop, halaman yang sama menawarkan cara bayar lokal untuk paket kredit, seperti M-Pesa, UPI, PIX, atau GCash.",
    planMethods:
      "Langganan diperpanjang setiap periode, jadi pembayarannya memerlukan kartu atau kripto.",
    seePlans: "Lihat paket langganan",
    seePacks: "Beli kredit",
    dismiss: "Nanti saja",
    opening: "Membuka halaman pembayaran",
  },
};
