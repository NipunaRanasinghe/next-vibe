import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Akses API",
  enums: {
    unlockSource: {
      noCardPayment: "Tanpa pembayaran kartu",
      waitingPeriod: "Masa tunggu selesai",
      verified: "Identitas terverifikasi",
      admin: "Akun admin",
      locked: "Dibatasi",
    },
    verificationStatus: {
      pending: "Menunggu pemeriksaan",
      approved: "Disetujui",
      rejected: "Ditolak",
    },
    verificationKind: {
      idCheck: "Verifikasi identitas",
      appeal: "Permintaan peninjauan",
    },
    unlockHold: {
      paymentRisk: "Pembayaran kartu memerlukan verifikasi identitas",
      rejectedCheck: "Verifikasi ditolak",
      awaitingCardPayment: "Setelah refund: menunggu pembayaran kartu baru",
    },
    documentType: {
      passport: "Paspor",
      idCard: "KTP / kartu identitas",
      drivingLicence: "SIM",
    },
    rejectReason: {
      nameMismatch: "nama tidak sama dengan nama pada pembayaran kartu",
      unreadable: "foto buram atau terpotong sehingga tidak terbaca",
      notAnId: "file bukan paspor, kartu identitas, atau SIM",
      expired: "masa berlaku dokumen sudah habis",
      other: "kami tidak bisa memastikannya dari foto ini",
    },
    decision: {
      approve: "Setujui",
      reject: "Tolak",
    },
  },
  errors: {
    validation: {
      title: "Periksa isian Anda",
      description: "Ada kolom yang kosong atau tidak valid.",
    },
    unauthorized: {
      title: "Masuk dulu",
      description: "Masuk untuk melihat atau membuka akses API Anda.",
    },
    server: {
      title: "Ada masalah di sistem kami",
      description: "Proses ini gagal diselesaikan. Coba lagi sebentar lagi.",
    },
    unknown: {
      title: "Kesalahan tak terduga",
      description: "Terjadi kesalahan. Coba lagi.",
    },
    network: {
      title: "Tidak ada koneksi",
      description: "Periksa koneksi Anda, lalu coba lagi.",
    },
    forbidden: {
      title: "Tidak diizinkan",
      description: "Akun Anda tidak bisa melakukan ini.",
    },
    notFound: {
      title: "Tidak ditemukan",
      description: "Akun atau verifikasi identitas ini tidak ditemukan.",
    },
    conflict: {
      title: "Belum bisa sekarang",
      description:
        "Ini bentrok dengan kondisi saat ini. Muat ulang, lalu coba lagi.",
    },
    unsaved: {
      title: "Perubahan belum disimpan",
      description: "Kirim atau buang perubahan Anda dulu.",
    },
  },
  status: {
    title: "Buka akses API",
    titleShort: "Buka API",
    description:
      "Alasan pemakaian API Anda dibatasi, kapan batasnya dibuka, dan cara membukanya sekarang juga lewat verifikasi identitas.",
    response: {
      status: "Status akses",
    },
    success: {
      title: "Status dimuat",
      description: "Status akses API Anda sudah terbaru.",
    },
    widget: {
      paymentRiskTitle: "Verifikasi identitas untuk memakai API",
      paymentRiskWhy:
        "Kartu curian pernah digunakan untuk membeli kredit, jadi akses API memerlukan verifikasi identitas atau banding yang disetujui. Anda tetap bisa menggunakan chat di sini.",
      paymentRiskError:
        "Untuk mencegah pembelian kredit dengan kartu curian, verifikasi identitas Anda di {{url}}.",
      paymentRiskVerify: "Mulai verifikasi identitas",
      paymentRiskSupport: "Hubungi tim dukungan soal verifikasi",
      lockedTitle: "Pemakaian API Anda dibatasi untuk sementara",
      why: "Kartu curian pernah digunakan untuk membeli kredit, jadi akses penuh ke API terbuka {{days}} hari setelah pembayaran kartu pertama. Anda bisa membuka akses lebih awal jika verifikasi identitas disetujui.",
      meanwhile:
        "Selama masa tunggu, API dan instans terhubung berbagi satu kuota sebesar {{cap}} kredit. Anda tetap bisa menggunakan kredit untuk chat di sini.",
      usedInWindow:
        "{{spent}} dari {{cap}} kredit dipakai oleh API dan instans terhubung",
      trusted:
        "Ditambah {{credits}} kredit dari pembayaran kripto atau hadiah yang bisa dipakai penuh di API.",
      unlocksAt: "Terbuka otomatis dalam {{remaining}}, pada {{date}}.",
      remainingDays: "{{count}} hari",
      remainingHours: "{{count}} jam",
      whyNoId:
        "Kartu curian pernah digunakan untuk membeli kredit, jadi akses penuh ke API terbuka {{days}} hari setelah pembayaran kartu pertama.",
      afterRefund:
        "Ada pembayaran di akun ini yang di-refund atau disengketakan. API penuh terbuka {{days}} hari setelah pembayaran kartu berikutnya. Pembayaran kripto langsung berlaku di API.",
      rejectedHold:
        "Karena verifikasimu ditolak, akun ini tidak terbuka dengan sendirinya. Kamu bisa minta kami meninjau ulang keputusan itu.",
      appealPending:
        "Anda mengajukan banding pada {{date}}. Anggota tim kami akan membaca permintaan Anda dan mengirim hasilnya lewat email.",
      appealRejected:
        "Kami sudah meninjau permintaanmu dan tidak bisa membuka API.",
      appealRejectedReason:
        "Kami sudah meninjau permintaanmu dan tidak bisa membuka API: {{reason}}.",
      appealHint:
        "Ada yang kami lewatkan? Beri tahu kami dan anggota tim kami akan memeriksa kembali keputusan itu.",
      appealCta: "Minta peninjauan",
      appealLater: "Kamu bisa minta peninjauan lagi mulai {{date}}.",
      idCheckSoon: "Verifikasi identitas segera hadir.",
      code: "Kode untuk selfie-mu:",
      codeHow:
        "Tulis kode ini dengan tangan di secarik kertas. Lalu ambil selfie sambil memegang dokumen identitas dan kertas itu, dengan wajah, dokumen, dan kode terbaca jelas. Contoh: kertas bertuliskan {{example}} di samping paspor.",
      codeExpires:
        "Berlaku sampai {{date}}. Setelah itu kamu mendapat kode baru.",
      pending:
        "Permintaan verifikasi Anda masuk pada {{date}}. Asisten AI kami, Thea, akan memeriksanya dan kami akan mengirim hasilnya lewat email.",
      rejected: "Verifikasi identitasmu ditolak: {{reason}}.",
      verifyCta: "Buka sekarang dengan verifikasi identitas",
      unlockedTitle: "Akses API penuh",
      source: {
        noCardPayment:
          "Akun ini tidak punya pembayaran kartu, jadi tidak ada yang perlu dibuka.",
        waitingPeriod:
          "Terbuka: pembayaran kartu pertama Anda sudah lebih dari {{days}} hari.",
        verified: "Terbuka berkat verifikasi identitas yang disetujui.",
        appeal: "Terbuka setelah kami meninjau permintaanmu.",
        admin: "Akun admin: tidak pernah dibatasi.",
      },
      loading: "Memuat status API Anda...",
      remoteRiskError:
        "Untuk mencegah pembelian kredit dengan kartu curian, penyedia terhubung meminta Anda memverifikasi identitas di {{url}}.",
      remoteAllowanceError:
        "Penyedia terhubung membatasi pemakaian kredit untuk mencegah pembelian dengan kartu curian, dan sisa {{remaining}} kredit dalam batas tersebut belum cukup untuk permintaan ini ({{url}}).",
      remoteVerify: "Buka verifikasi identitas",
      remoteReviewPrivacy:
        "Asisten AI Thea memeriksa identitas dan swafoto Anda dengan data pembayaran kartu dan kode sekali pakai, lalu keputusan itu memicu penghapusan foto dari kotak masuk verifikasi.",
      remoteErrorWithPrivacy: "{{reason}} {{privacy}}",
      reviewPrivacy:
        "Asisten AI kami, Thea, memeriksa dokumen dan swafoto Anda dengan data pembayaran kartu dan kode sekali pakai. Setelah keputusan diambil, penghapusan foto dari kotak masuk verifikasi dimulai, dan Anda dapat meminta peninjauan oleh tim kami.",
    },
  },
  submit: {
    title: "Buka akses API dengan verifikasi identitas",
    titleShort: "Verifikasi identitas",
    description:
      "Kami memeriksa identitas karena kartu curian pernah digunakan untuk membeli kredit. Asisten AI kami, Thea, memeriksa dokumen dan swafoto dengan data pembayaran kartu dan kode, lalu keputusannya memicu penghapusan foto dari kotak masuk verifikasi.",
    intro:
      "Kami memeriksa identitas karena kartu curian pernah digunakan untuk membeli kredit. Kirim foto paspor, kartu identitas, atau SIM serta swafoto sambil memegang dokumen dan kode.",
    privacy: {
      title: "Apa yang terjadi dengan foto Anda",
      aiReview:
        "Asisten AI kami, Thea, mencocokkan nama pada dokumen dengan nama pada pembayaran kartu, membandingkan wajah Anda dengan foto pada dokumen, dan memeriksa kode tulisan tangan. Lalu Thea memutuskan apakah verifikasi disetujui.",
      provider:
        "Anthropic (AS) memproses foto dan data verifikasi untuk pemeriksaan oleh AI, secara langsung atau melalui OpenRouter.",
      human:
        "Jika Thea menolak verifikasi, Anda bisa meminta anggota tim kami meninjau keputusan dari halaman ini.",
      noStorage:
        "Foto Anda masuk ke kotak email verifikasi. Catatan verifikasi kami simpan di basis data.",
      deletion:
        "Keputusan memicu penghapusan email berisi foto dari kotak masuk verifikasi. Kami menyimpan catatan pemeriksaan dan sidik digital file untuk mendeteksi berkas yang sama pada beberapa akun.",
      redact:
        "Anda boleh menutupi nomor dokumen. Biarkan nama, foto, jenis dokumen, dan tanggal kedaluwarsanya tetap terlihat.",
      linkPrefix: "Detail lengkap:",
      link: "Kebijakan privasi, verifikasi identitas untuk API",
    },
    fields: {
      documentType: {
        label: "Dokumen",
        description: "Dokumen apa yang ada di foto.",
      },
      document: {
        label: "Foto dokumen",
        description:
          "JPG, PNG, WebP, HEIC, atau PDF, maksimal 8 MB. Sisi yang memuat nama dan foto Anda.",
        validation: {
          required: "Tambahkan foto dokumen Anda.",
          tooLarge: "Ukuran file lebih dari 8 MB.",
        },
      },
      selfie: {
        label: "Selfie dengan dokumen dan kode",
        description:
          "Kamu, memegang dokumen di samping kertas berisi kode sekali pakai dari halaman kunci API yang ditulis tangan. JPG, PNG, WebP, atau HEIC, maksimal 8 MB.",
        validation: {
          required: "Tambahkan selfie dengan dokumen dan kode.",
        },
      },
      consent: {
        label:
          "Saya setuju asisten AI Thea memeriksa foto dokumen dan data pembayaran kartu saya serta memutuskan apakah akses API saya dapat dibuka. Anthropic (AS) memproses foto dan data verifikasi, dan saya dapat meminta anggota tim meninjau keputusan itu.",
        description:
          "Persetujuan wajib (Pasal 6(1)(a) dan 22(2)(c) GDPR). Anda bisa menariknya kapan saja.",
        validation: {
          required: "Centang kotak ini agar Thea boleh memeriksa dokumen Anda.",
        },
      },
      biometricConsent: {
        label:
          "Saya setuju Thea membandingkan wajah saya pada swafoto dengan foto pada dokumen identitas. Pemeriksaan ini dapat melibatkan data biometrik.",
        description:
          "Persetujuan terpisah wajib (Pasal 9(2)(a) GDPR). Keputusan memicu penghapusan swafoto dari kotak masuk verifikasi.",
        validation: {
          required:
            "Centang kotak ini agar Thea boleh mencocokkan swafoto Anda dengan dokumen.",
        },
      },
    },
    response: {
      verificationId: "Verifikasi identitas",
      status: "Status",
    },
    backButton: "Kembali",
    submitButton: {
      label: "Kirim untuk diperiksa",
      loading: "Mengirim...",
    },
    success: {
      title: "Verifikasi terkirim",
      description:
        "Asisten AI kami, Thea, akan memeriksa foto dengan data pembayaran kartu dan kode. Kami akan mengirim hasilnya lewat email.",
    },
    done: "Terima kasih sudah mengirim foto. Asisten AI kami, Thea, akan memeriksanya dengan data pembayaran kartu dan kode, lalu kami akan mengirim hasilnya lewat email.",
    errors: {
      alreadyUnlocked:
        "Akses API Anda sudah terbuka. Verifikasi identitas tidak diperlukan.",
      alreadyPending:
        "Anda sudah mengirim verifikasi. Tunggu hasilnya sebelum mengirim lagi.",
      badDocument:
        "File ini tidak bisa dibaca. Kirim JPG, PNG, WebP, HEIC, atau PDF maksimal 8 MB.",
      badSelfie:
        "Selfie tidak bisa dibaca. Kirim JPG, PNG, WebP, atau HEIC maksimal 8 MB.",
      mailFailed:
        "Kami tidak bisa mengirim foto ke kotak masuk verifikasi. Coba lagi dalam beberapa menit.",
      disabled:
        "Unggah dokumen identitas belum tersedia. Buka halaman Kunci API untuk melihat langkah selanjutnya.",
      useAppeal:
        "Verifikasimu ditolak. Minta peninjauan, jangan kirim verifikasi baru.",
      selfieRequired:
        "Tambahkan selfie dengan dokumen dan kode tulisan tangan. Kami butuh kedua foto.",
      codeExpired:
        "Kodemu sudah kedaluwarsa. Muat ulang halaman untuk kode baru, lalu ambil selfie lagi.",
    },
  },
  appeal: {
    title: "Minta peninjauan verifikasi identitasmu",
    titleShort: "Minta peninjauan",
    description:
      "Kami memeriksa identitas karena kartu curian pernah digunakan untuk membeli kredit. Jika verifikasi ditolak, Anda bisa meminta anggota tim kami meninjau keputusannya.",
    intro:
      "Kami memeriksa identitas karena kartu curian pernah digunakan untuk membeli kredit. Ceritakan apa yang perlu kami ketahui, dan anggota tim kami akan meninjau banding Anda.",
    privacy: {
      decision:
        "Anggota tim kami yang memutuskan hasil banding. Jika Anda mengirim foto baru, foto itu dipakai untuk memeriksa pembayaran kartu dan asisten AI kami, Thea, dapat membantu mencocokkan datanya.",
      deletion:
        "Keputusan memicu penghapusan foto baru dari kotak masuk verifikasi. Kami menyimpan pesan dan catatan peninjauan, termasuk sidik digital file jika Anda mengirim dokumen baru.",
    },
    fields: {
      message: {
        label: "Pesanmu",
        description: "10 sampai 1.000 karakter. Apa yang perlu kami tahu?",
        placeholder:
          "Kartunya milik istri saya, kami memakai akun ini bersama.",
        validation: {
          tooShort: "Tulis minimal 10 karakter.",
          tooLong: "Maksimal 1.000 karakter.",
        },
      },
      documentType: {
        label: "Dokumen (opsional)",
        description: "Dokumen apa yang ada di foto baru.",
      },
      document: {
        label: "Foto dokumen baru (opsional)",
        description:
          "JPG, PNG, WebP, HEIC, atau PDF, maksimal 8 MB. Hanya kalau foto baru membantu.",
      },
      consent: {
        label:
          "Saya setuju unbottled.ai memeriksa foto baru serta data pembayaran kartu untuk banding saya. Anggota tim mengambil keputusan, dan asisten AI Thea dapat membantu mencocokkan data melalui Anthropic (AS).",
        description: "Wajib hanya kalau kamu menambahkan foto.",
      },
    },
    response: {
      verificationId: "Permintaan peninjauan",
      status: "Status",
    },
    backButton: "Kembali",
    submitButton: {
      label: "Kirim permintaan",
      loading: "Mengirim...",
    },
    success: {
      title: "Permintaan terkirim",
      description:
        "Anggota tim kami akan membaca permintaan Anda dan mengirim hasilnya lewat email.",
    },
    done: "Terima kasih sudah menjelaskan situasinya. Anggota tim kami akan meninjau banding dan mengirim hasilnya lewat email.",
    errors: {
      notRejected: "Peninjauan hanya bisa diminta setelah verifikasi ditolak.",
      alreadyPending:
        "Kamu masih punya permintaan yang menunggu. Tunggu hasilnya sebelum mengirim lagi.",
      cooldown: "Kamu bisa minta peninjauan lagi mulai {{date}}.",
      documentDisabled: "Unggah foto belum tersedia. Kirim pesanmu tanpa foto.",
      documentTypeRequired: "Pilih dokumen apa yang ada di foto.",
      mailFailed:
        "Kami tidak bisa mengirim permintaan Anda ke kotak masuk verifikasi. Coba lagi dalam beberapa menit.",
    },
  },
  review: {
    list: {
      title: "Verifikasi identitas untuk diperiksa",
      titleShort: "Verifikasi",
      description:
        "Verifikasi identitas dan banding membantu mencegah pembelian dengan kartu curian. Foto dokumen dan swafoto ada di kotak masuk verifikasi.",
      response: {
        pending: "Menunggu keputusan",
      },
      success: {
        title: "Daftar dimuat",
        description: "Verifikasi ini menunggu keputusan.",
      },
      widget: {
        empty: "Tidak ada verifikasi yang menunggu.",
        submitted: "Dikirim {{date}}",
        selfie: "dengan selfie",
        sameDocument: "{{count}} akun lain mengirim file yang persis sama",
        approve: "Setujui",
        reject: "Tolak",
        noDocument: "tanpa dokumen",
        message: "Pesan: {{message}}",
        code: "kode {{code}}",
      },
    },
    decide: {
      title: "Putuskan verifikasi",
      titleShort: "Putuskan",
      description:
        "Setujui atau tolak verifikasi identitas atau banding. Saat keputusan disimpan, sistem mencoba menghapus email beserta lampirannya dari kotak masuk verifikasi.",
      fields: {
        verificationId: {
          label: "Verifikasi identitas",
          description: "ID dari subjek email pemeriksaan.",
        },
        decision: {
          label: "Keputusan",
          description: "Menyetujui langsung membuka akses API.",
        },
        rejectReason: {
          label: "Alasan (jika ditolak)",
          description:
            "Wajib untuk verifikasi identitas, opsional untuk permintaan peninjauan. Ditampilkan ke pengguna di email hasil.",
        },
      },
      response: {
        status: "Status",
        decidedAt: "Diputuskan pada",
        documentDeleted: "Email pemeriksaan dihapus",
      },
      backButton: "Kembali",
      submitButton: {
        label: "Simpan keputusan",
        loading: "Menyimpan...",
      },
      success: {
        title: "Keputusan disimpan",
        description: "Pengguna menerima email berisi hasilnya.",
      },
      widget: {
        deleted:
          "Email verifikasi beserta lampirannya sudah dihapus dari kotak masuk verifikasi.",
        notDeleted:
          "Penghapusan email dari kotak masuk verifikasi belum terkonfirmasi. Hapus email itu secara manual di kotak masuk tersebut.",
      },
      errors: {
        reasonRequired: "Pilih alasan penolakan.",
        notPending: "Verifikasi ini tidak ada atau sudah diputuskan.",
      },
    },
  },
  mail: {
    approved: {
      subject: "Akses API Anda sudah terbuka",
      greeting: "Halo {{name}},",
      body: "Verifikasi identitas Anda disetujui. Sekarang Anda bisa memakai seluruh kredit melalui API.",
    },
    rejected: {
      subject: "Verifikasi identitas Anda belum lolos",
      greeting: "Halo {{name}},",
      body: "Verifikasi identitas Anda belum bisa kami setujui karena {{reason}}.",
      next: "Anda bisa meminta peninjauan keputusan ini dari halaman kunci API. Kredit tetap bisa dipakai di chat.",
    },
    appealApproved: {
      subject: "Akses API-mu sudah terbuka",
      greeting: "Halo {{name}},",
      body: "Banding Anda disetujui. Sekarang Anda bisa memakai seluruh kredit melalui API.",
    },
    appealRejected: {
      subject: "Permintaan peninjauanmu tidak disetujui",
      greeting: "Halo {{name}},",
      body: "Kami sudah meninjau banding Anda dan belum bisa membuka akses API.",
      reason: "Alasan: {{reason}}.",
      next: "Anda bisa mengajukan permintaan baru dari halaman kunci API mulai {{date}}. Kredit tetap bisa dipakai di chat.",
    },
    deleted:
      "Setelah keputusan diambil, kami menghapus foto dokumen dan swafoto Anda dari kotak masuk verifikasi.",
    link: "Kunci API Anda: {{url}}",
    idReview:
      "Kami meminta verifikasi identitas karena kartu curian pernah digunakan untuk membeli kredit. Asisten AI kami, Thea, telah memeriksa dokumen dan swafoto Anda dengan data pembayaran kartu dan kode sekali pakai.",
    appealReview:
      "Kami memeriksa identitas karena kartu curian pernah digunakan untuk membeli kredit. Banding Anda sudah ditinjau oleh anggota tim kami.",
    appealPhotoReview:
      "Foto baru yang Anda kirim kami pakai untuk memeriksa pembayaran kartu.",
    deletionUnconfirmed:
      "Kami belum bisa memastikan foto dokumen dan swafoto Anda sudah terhapus dari kotak masuk verifikasi.",
  },
};
