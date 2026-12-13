import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  buyHeading: "Langganan dan paket kredit",
  subscription: {
    title: "Kredit & langganan",
    description: "Kelola kredit dan langganan bulanan Anda",
    backToChat: "Kembali ke chat",
    billingInterval: "Periode tagihan",
    currentPeriodStart: "Awal periode saat ini",
    nextBillingDate: "Tagihan berikutnya",
    endsOn: "Langganan berakhir pada",
    canceledOn: "Dibatalkan pada",
    endedOn: "Berakhir pada",
    cancellation: {
      title: "Langganan dijadwalkan berhenti",
      description:
        "Langganan Anda berakhir pada {{date}}. Akses tetap aktif sampai tanggal itu.",
    },
    canceled: {
      title: "Langganan dibatalkan",
      description:
        "Langganan Anda sudah dibatalkan. Berlangganan lagi kapan saja untuk kembali mendapat kredit bulanan.",
    },
    manage: {
      stripe: {
        button: "Kelola langganan",
      },
      nowpayments: {
        button: "Lihat detail langganan",
        info: "Langganan Anda dikelola lewat email. Cek kotak masuk Anda untuk link pembayaran dan detail langganan dari NOWPayments.",
      },
      portal: {
        error: "Portal tagihan gagal dibuka. Coba lagi.",
      },
    },
    balance: {
      title: "Saldo kredit",
      description:
        "Kredit yang tersedia untuk chat AI dengan {{modelCount}} model",
      credit: "{{count}} kredit",
      credits: "{{count}} kredit",
      nextExpiration: "Kedaluwarsa berikutnya",
      expiring: {
        title: "Kredit langganan",
        description: "Dari langganan bulanan Anda",
      },
      permanent: {
        title: "Kredit permanen",
        description: "Kredit dari paket kredit tidak pernah kedaluwarsa",
      },
      free: {
        title: "Kredit bulanan gratis",
        description:
          "Tanpa akun: {{guest}} kredit gratis/bulan. Akun gratis: {{signedIn}}/bulan. Akun + newsletter: {{max}}/bulan.",
      },
      earned: {
        title: "Kredit hasil referral",
        description: "Dapatkan dengan mengundang teman →",
      },
    },
    overview: {
      howItWorks: {
        title: "Cara kerja kredit",
        description:
          "Satu mata uang untuk semua model. Pilih langganan, isi ulang, atau mulai gratis.",
        expiring: {
          title: "Langganan bulanan",
          description:
            "Langganan mulai {{minPrice}} sampai {{maxPrice}} per bulan, hingga {{maxCredits}} kredit. Berlaku untuk semua {{modelCount}} model.",
        },
        permanent: {
          title: "Paket kredit",
          description:
            "Tambahan untuk langganan apa pun: {{packPrice}} untuk {{packCredits}} kredit. Beli sebanyak yang Anda perlu. Tidak pernah kedaluwarsa.",
        },
        free: {
          title: "Kredit gratis",
          description:
            "Tanpa akun: {{guest}}/bulan. Akun gratis: {{signedIn}}/bulan. Akun + newsletter: {{max}}/bulan. Tanpa kartu.",
        },
      },
      plans: {
        title: "Paket langganan",
        chooseLink: "Bandingkan dan pilih paket",
        perMonth: "{{price}} / bulan",
        creditsPerMonth: "{{credits}} kredit / bulan",
        perYear: "atau {{price}} / tahun",
      },
      costs: {
        title: "Berapa biayanya",
        description:
          "Tarif per model langsung dari katalog (sudah termasuk margin kami sebesar {{markupRange}}% atas biaya penyedia yang didanai sesuai rute). Model OpenRouter menagih biaya asli penyedia plus margin rute. Klik model mana saja untuk tarif per token lengkap.",
        models: {
          title: "Model AI (per pesan)",
          gpt4: "GPT-4",
          claude: "Claude Sonnet",
          gpt35: "GPT-3.5",
          llama: "Llama 3",
          cost: "{{count}} kredit",
          showLegacy: "Tampilkan model lama",
          hideLegacy: "Sembunyikan model lama",
          free: "Gratis",
          approxCost: "~kredit",
          legacyBadge: "Lama",
          types: {
            text: "Chat",
            tts: "Teks ke suara",
            stt: "Suara ke teks",
            image: "Pembuatan gambar",
            audio: "Pembuatan musik",
            video: "Pembuatan video",
          },
        },
        features: {
          title: "Fitur",
          braveSearchLabel: "Brave Search (per pencarian)",
          mojeekSearchLabel: "Mojeek Search (per pencarian)",
          yepSearchLabel: "Yep Search (per pencarian)",
          kagiSearchLabel: "Kagi Search (per pencarian)",
          fetchUrlLabel: "Ambil situs sebagai teks (per pengambilan)",
          costFormat: "{{value}} {{unit}}",
          creditsUnit: "kredit",
        },
      },
      cta: {
        title: "Semua model, satu langganan.",
        description:
          "Kredit bulanan untuk semua {{modelCount}} model. Isi ulang dengan paket kredit kapan saja.",
        button: "Berlangganan",
      },
    },
    buy: {
      signInRequired: {
        title: "Perlu masuk",
        description:
          "Masuk atau buat akun untuk membeli kredit atau berlangganan.",
      },
      provider: {
        stripe: {
          description: "Kartu kredit/debit",
        },
        nowpayments: {
          description: "Kripto",
        },
        cryptoMinimumPacks:
          "Pembayaran kripto minimal {{minPacks}} paket kredit ({{minValue}}) karena batas nilai transaksi minimum.",
      },
      subscription: {
        badge: "Paling hemat",
        title: "Langganan bulanan",
        description:
          "{{subPrice}}/bulan: {{subCredits}} kredit per bulan untuk semua {{modelCount}} model AI",
        perMonth: "/bulan",
        perYear: "/tahun",
        yearlyEquivalent: "Hanya {{monthlyPrice}}/bulan jika bayar tahunan",
        features: {
          credits: "{{count}} kredit per bulan",
          expiry: "Akses semua {{modelCount}} model AI",
          bestFor: "Pas untuk pengguna AI rutin",
        },
        button: "Berlangganan sekarang",
        buttonAlreadySubscribed: "Sudah berlangganan",
      },
      pack: {
        title: "Paket kredit tambahan",
        description:
          "Tambah kredit ke langganan Anda. Kredit tidak pernah kedaluwarsa.",
        badge: "Isi ulang",
        perPack: "/paket",
        quantity: "Jumlah",
        total: "{{count}} kredit",
        features: {
          credits: "{{count}} kredit per paket",
          permanent: "Tidak pernah kedaluwarsa",
          expiry: "Tidak pernah kedaluwarsa",
          bestFor: "Pas untuk pengguna berat yang butuh lebih",
        },
        button: {
          submit: "Beli paket kredit",
        },
        totalPrice: "Total: {{price}}",
        pack: "Paket",
        packs: "Paket",
      },
    },
    history: {
      title: "Riwayat transaksi",
      description: "Transaksi kredit terbaru Anda",
      empty: {
        title: "Belum ada transaksi",
        description: "Riwayat transaksi kredit Anda akan muncul di sini",
      },
      balance: "Saldo: {{count}}",
      loadMore: "Muat lebih banyak",
      types: {
        purchase: "Pembelian",
        subscription: "Langganan",
        usage: "Pemakaian",
        expiry: "Kedaluwarsa",
        free_tier: "Paket gratis",
        monthly_reset: "Reset bulanan",
        free_grant: "Kredit gratis",
        free_reset: "Reset gratis",
        refund: "Pengembalian dana",
        transfer: "Transfer",
        other_devices: "Pemakaian dari perangkat lain",
        referral_earning: "Pendapatan referral",
        referral_payout: "Pencairan referral",
      },
    },
    tabs: {
      overview: "Ringkasan",
      buy: "Beli kredit",
      adminBuy: "Kelola kredit",
      billing: "Tagihan",
      history: "Riwayat",
      plans: "Langganan",
      remote: "Sinkronisasi cloud",
    },
    admin: {
      title: "Kredit & batas",
      description:
        "Kelola alokasi kredit dan batas pemakaian untuk instance ini",
      allocate: {
        title: "Alokasikan kredit",
        description:
          "Tambahkan kredit ke akun pengguna mana pun. Kredit berfungsi sebagai batas belanja yang mengatur seberapa banyak AI boleh dipakai. Untuk instance self-hosted, isi dengan anggaran yang ingin Anda izinkan.",
        howItWorks: {
          title: "Cara kerja batas kredit",
          freePool: {
            title: "Pool gratis (bersama)",
            description:
              "Semua pengguna berbagi pool kredit gratis yang direset setiap bulan. Atur ukuran pool di pengaturan environment.",
          },
          bonus: {
            title: "Kredit bonus (per pengguna)",
            description:
              "Kredit bonus bersifat permanen. Tidak pernah kedaluwarsa dan ditambahkan di atas kredit pool gratis. Pakai untuk memberi kapasitas ekstra ke pengguna tertentu.",
          },
          apiKeys: {
            title: "Hapus semua batas",
            description:
              "Atur API key LLM Anda sendiri di pengaturan untuk melewati kredit sepenuhnya. Setiap pengguna juga bisa memakai API key sendiri.",
          },
        },
      },
    },
    payment: {
      success: {
        title: "Pembayaran berhasil",
        subscription:
          "Langganan Anda sudah aktif! Kredit akan segera tersedia.",
        credits:
          "Pembelian paket kredit berhasil! Kredit akan segera tersedia.",
      },
      canceled: {
        title: "Pembayaran dibatalkan",
        subscription: "Pembayaran langganan dibatalkan. Coba lagi kapan saja.",
        credits: "Pembelian paket kredit dibatalkan. Coba lagi kapan saja.",
      },
    },
  },
  meta: {
    category: "Harga",
    imageAlt: "Harga {{appName}}: kredit untuk setiap model AI",
    keywords:
      "harga chat AI, harga AI tanpa sensor, AI bayar per pesan, kredit AI, {{appName}}",
    overview: {
      title: "Harga AI tanpa sensor: kredit gratis & paket | {{appName}}",
      description:
        "Hingga {{freeCredits}} kredit gratis per bulan, tanpa kartu. Langganan mulai {{subPrice}} ({{subCredits}} sampai {{maxCredits}} kredit) untuk {{modelCount}} model AI teratas dan tanpa sensor.",
    },
    buyCredits: {
      title: "Langganan dan paket kredit | {{appName}}",
      description:
        "Langganan mulai {{subPrice}} untuk {{subCredits}} kredit per bulan, hingga {{maxCredits}}. Paket kredit menambah langganan apa pun, tanpa kedaluwarsa. Kartu atau kripto. {{modelCount}} model AI.",
    },
    history: {
      title: "Riwayat kredit | {{appName}}",
      description:
        "Setiap kredit yang masuk dan keluar: pembelian, kredit bulanan, pendapatan referral, dan biaya setiap chat. Semuanya tercatat di satu tempat.",
    },
  },
  payment: {
    success: {
      title: "Pembayaran berhasil",
      subscription:
        "Langganan bulanan Anda sudah aktif! Kini Anda mendapat {{subCredits}} kredit per bulan untuk semua {{modelCount}} model.",
      credits:
        "Pembelian paket kredit berhasil! Kredit tidak pernah kedaluwarsa.",
    },
    canceled: {
      title: "Pembayaran dibatalkan",
      subscription: "Pembayaran langganan dibatalkan. Coba lagi kapan saja.",
      credits: "Pembelian paket kredit dibatalkan. Coba lagi kapan saja.",
    },
  },
};
