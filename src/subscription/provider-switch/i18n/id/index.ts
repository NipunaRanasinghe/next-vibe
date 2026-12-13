import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  category: "Pembayaran",
  tags: {
    subscription: "Langganan",
    billing: "Penagihan",
  },

  get: {
    title: "Pindahkan langganan Anda",
    titleShort: "Pindahkan langganan",
    description:
      "Lihat apakah langganan dengan pembayaran kartu bisa dipindah ke penyedia baru dan kapan penagihan dimulai.",
  },
  post: {
    title: "Mulai pindahkan langganan",
    titleShort: "Pindahkan langganan",
    description:
      "Buka halaman pembayaran untuk langganan Anda di penyedia baru. Langganan kartu lama berhenti setelah pembayaran berhasil, tanpa tagihan ganda.",
  },

  form: {
    fields: {
      provider: {
        label: "Metode pembayaran",
        description:
          "Kartu (Whop) atau kripto (NOWPayments). Metode utama terpilih secara bawaan.",
      },
    },
  },

  response: {
    offer: "Penawaran",
    targetProvider: "Penyedia baru",
    providers: "Metode pembayaran",
    nowPaymentsAcceptsCards: "Pembayaran kartu via NOWPayments",
    cardPaymentsBlocked: "Pembayaran kartu diblokir",
    cryptoMinUsd: "Minimum pembayaran kripto (USD)",
    plan: "Paket langganan",
    billingInterval: "Siklus penagihan",
    pastDue: "Lewat jatuh tempo",
    deadline: "Langganan aktif sampai",
    billingStartAt: "Penagihan baru mulai",
    firstPeriodEnd: "Periode baru pertama berakhir",
    carryOver: "Sisa masa langganan yang sudah dibayar",
    checkoutUrl: "Tautan pembayaran",
    sessionId: "Sesi pembayaran",
  },

  widget: {
    badge: "Perlu tindakan",
    title: "AI tanpa sensor tak cocok dengan penyedia kartu kami",
    description:
      "Penyedia itu memutuskan bahwa AI yang menjawab secara bebas tidak sesuai dengan aturannya. Kami tidak mengubah satu pun jawaban. Langganan dan kredit Anda tetap aman.",
    deadline:
      "Tak perlu buru-buru. Langganan Anda aktif sampai {{date}}. Pindahkan kapan saja sebelum tanggal itu.",
    carryExtend:
      "Saat pindah, Anda membayar satu bulan penuh sekarang, meski baru saja membayar. Tidak ada masa aktif yang hilang. Sebulan itu ditambahkan setelah periode berjalan berakhir, jadi langganan aktif sampai {{date}}.",
    carryExtendYear:
      "Saat pindah, Anda membayar satu tahun penuh sekarang, meski baru saja membayar. Tidak ada masa aktif yang hilang. Setahun itu ditambahkan setelah periode berjalan berakhir, jadi langganan aktif sampai {{date}}.",
    carryDeferred:
      "Tidak ada tagihan hari ini. Penyedia baru mulai menagih pada {{date}}, setelah masa langganan yang sudah dibayar habis.",
    pastDue:
      "Pembayaran perpanjangan terakhir gagal. Pindahkan sekarang agar langganan tetap aktif.",
    unsupportedPlan:
      "Penyedia kartu baru belum mendukung pembayaran bulanan untuk paket ini. Pilih pembayaran tahunan atau bayar dengan kripto.",
    cta: "Pindahkan langganan saya",
    ctaLoading: "Membuka halaman pembayaran...",
    noDoubleCharge:
      "Langganan kartu lama berhenti begitu pembayaran untuk langganan baru berhasil. Anda tidak akan ditagih dua kali.",
    checkoutReady: "Halaman pembayaran siap.",
    openCheckout: "Buka halaman pembayaran",
    notEligible: "Tidak ada langganan kartu yang bisa dipindahkan.",
  },

  manage: {
    cancelOld: "Batalkan langganan kartu lama",
    moveFirst:
      "Agar langganan tetap aktif, pindahkan lewat tombol di atas. Pembatalan di sini akan mengakhiri langganan.",
  },

  enums: {
    paymentProvider: {
      nowpayments: "NowPayments",
      stripe: "Stripe",
      whop: "Whop",
    },
    carryOver: {
      extendFirstPeriod:
        "Bayar sekarang, sisa masa aktif ditambahkan ke periode pertama",
      deferredStart:
        "Penagihan dimulai setelah masa aktif yang sudah dibayar berakhir",
    },
    status: {
      pending: "Pembayaran dimulai",
      completed: "Sudah dipindahkan",
      cancelFailed: "Sudah dipindahkan, tetapi langganan lama gagal dibatalkan",
    },
    cancelMode: {
      atPeriodEnd: "Di akhir periode",
      immediate: "Segera",
    },
    offer: {
      available: "Tersedia",
      planNotSupported: "Paket tidak didukung",
      notEligible: "Tidak memenuhi syarat",
    },
    notice: {
      sending: "Mengirim",
      sent: "Terkirim",
      failed: "Gagal",
    },
  },

  errors: {
    validation: {
      title: "Permintaan tidak valid",
      description: "Periksa permintaan, lalu coba lagi.",
    },
    unauthorized: {
      title: "Perlu masuk",
      description: "Masuk untuk memindahkan langganan.",
    },
    forbidden: {
      title: "Tindakan tidak diizinkan",
      description: "Akun ini tidak bisa memindahkan langganan.",
    },
    notFound: {
      title: "Tidak ada langganan kartu",
      description:
        "Akun ini tidak punya langganan kartu yang bisa dipindahkan.",
    },
    conflict: {
      title: "Tidak ada yang bisa dipindahkan",
      description:
        "Pemindahan sedang ditutup atau paket ini tidak bisa dipindahkan. Langganan Anda tetap aktif.",
    },
    unsupportedPlan: {
      title: "Paket tidak didukung",
      description:
        "Penyedia baru tidak mendukung siklus penagihan ini untuk paket tersebut.",
    },
    server: {
      title: "Terjadi gangguan",
      description:
        "Halaman pembayaran gagal dibuka. Coba lagi dalam satu menit.",
    },
    network: {
      title: "Gangguan jaringan",
      description: "Server tidak bisa dihubungi. Periksa koneksi Anda.",
    },
    unknown: {
      title: "Kesalahan tak terduga",
      description: "Terjadi kesalahan yang tidak terduga. Coba lagi.",
    },
    unsavedChanges: {
      title: "Perubahan belum disimpan",
      description: "Simpan atau buang perubahan terlebih dahulu.",
    },
  },

  success: {
    title: "Pembayaran siap",
    description: "Selesaikan pembayaran untuk memindahkan langganan.",
  },
};
