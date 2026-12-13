import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  category: "Akun",
  tags: {
    remoteConnection: "Koneksi jarak jauh",
  },
  widget: {
    inferenceAccess: {
      title: "Akses terprogram di instans jarak jauh",
      unlocked: "Akun ini bebas dari batas masa tunggu.",
      unavailable: "Kuota akun di instans jarak jauh gagal dimuat.",
      idCheckRequired: "Verifikasi identitas wajib",
      rejected: "Verifikasi identitas ditolak",
      awaitingPayment: "Menunggu pembayaran kartu baru",
      capReached: "Kuota habis",
      waitingPeriod: "Dalam masa tunggu",
      remaining: "Sisa kredit",
      unlockDate: "Pembukaan akses otomatis",
      noUnlockDate: "Belum ada tanggal",
      fraud:
        "Penyedia membatasi pengeluaran terprogram karena kartu curian pernah dipakai untuk membeli kredit.",
      appeal: "Ajukan banding di instans jarak jauh",
      openStatus: "Lihat status verifikasi di instans jarak jauh",
    },
    loading: "Memuat koneksi…",
    title: "Koneksi jarak jauh",
    signInDescription: "Masuk untuk mengatur koneksi jarak jauh",
    back: "Kembali",
    // ── Status section ─────────────────────────────────────────────────────
    statusSection: "Status",
    connected: {
      title: "Terhubung",
      badge: "Aktif",
      connectedTo: "URL instans jarak jauh",
      transport: "Transport keluar",
      remoteTransport: "Transport pihak lain",
      remoteInstance: "Instans jarak jauh",
      capabilities: "Versi kapabilitas",
      lastSynced: "Pertukaran data terakhir",
      wsConnected: "Terhubung sejak",
      refresh: "Muat ulang",
      transportReverseWs: "WebSocket balik (terowongan)",
      transportDirectHttp: "HTTP langsung",
    },
    notConnected: {
      title: "Belum terhubung",
      description:
        "Hubungkan akun cloud (misalnya unbottled.ai) untuk menyinkronkan memori dan menjalankan alat AI dari terminal di mana saja.",
      benefit1:
        "Memori tersinkron otomatis antara perangkat ini dan akun cloud Anda",
      benefit2: "Jalankan alat AI dari baris perintah dengan",
      benefit2Code: "vibe --remote",
      benefit3: "Data lokal dan cloud tetap sinkron",
    },
    // ── Behavior section ───────────────────────────────────────────────────
    behaviorSection: "Perilaku",
    // ── Sync section ───────────────────────────────────────────────────────
    syncSection: "Sinkronisasi dan akses",
    syncScope: {
      memories: "Memori",
      documents: "Dokumen",
      skills: "Skill",
      favorites: "Favorit",
      threads: "Utas",
    },
    // ── Cross-references ───────────────────────────────────────────────────
    cortexSection: "Cortex",
    cortexDescription: "Jelajahi sistem file yang dibagikan lewat koneksi ini.",
    cortexLink: "Buka Cortex",
    sshSection: "SSH dan terminal",
    sshDescription: "Konfigurasi SSH dan sesi terminal lewat koneksi ini.",
    sshLink: "Buka koneksi SSH",
    // ── Connection state banner ────────────────────────────────────────────
    state: {
      noSyncRecorded: "Belum ada catatan sinkronisasi",
      syncRecorded: "Sinkronisasi tercatat",
      tunnelActive: "WebSocket terbuka",
      bridgeActive: "Terhubung",
      degraded: "Kualitas koneksi menurun",
      connectionLost: "Koneksi terputus",
      inactive: "Nonaktif",
      connectedSince: "Sejak",
      initialSync: "Tersinkron",
    },
    // ── Actions ────────────────────────────────────────────────────────────
    reauthButton: "Autentikasi ulang",
    renameButton: "Ganti nama",
    editButton: "Edit",
    reconnectButton: "Sambungkan ulang",
    disconnectButton: "Putuskan koneksi",
    disconnectConfirmTitle: "Putuskan koneksi ke instans ini?",
    disconnectConfirmDescription:
      "Koneksi ini akan dihapus. Anda bisa menyambungkannya kembali kapan saja.",
    disconnectConfirmCancel: "Batal",
    disconnectConfirmProceed: "Putuskan koneksi",
    disconnectedDone:
      "Koneksi terputus. Anda bisa menyambungkannya kembali kapan saja.",
    // ── Edit section titles ────────────────────────────────────────────────
    edit: {
      identitySection: "Nama",
      reauthSection: "Autentikasi ulang",
      transportSection: "Transport",
      behaviorSection: "Perilaku",
    },
  },
  get: {
    title: "Status koneksi jarak jauh",
    titleShort: "Koneksi",
    description: "Lihat status dan pengaturan untuk satu koneksi jarak jauh",
    instanceId: {
      label: "Koneksi",
      description: "Instans yang koneksinya ingin dilihat",
    },
    errors: {
      validation: {
        title: "Kesalahan validasi",
        description: "Parameter permintaan tidak valid",
      },
      network: {
        title: "Kesalahan jaringan",
        description: "Gagal terhubung ke server",
      },
      unauthorized: {
        title: "Belum masuk",
        description: "Masuk untuk melihat koneksi jarak jauh Anda",
      },
      forbidden: {
        title: "Akses ditolak",
        description: "Anda tidak memiliki izin untuk melihatnya",
      },
      notFound: {
        title: "Tidak terhubung",
        description: "Koneksi jarak jauh untuk instans ini tidak ditemukan",
      },
      server: {
        title: "Kesalahan server",
        description: "Terjadi kesalahan saat mengambil data koneksi Anda",
      },
      unknown: {
        title: "Kesalahan tak dikenal",
        description: "Terjadi kesalahan tak terduga",
      },
      unsavedChanges: {
        title: "Perubahan belum disimpan",
        description: "Ada perubahan yang belum disimpan",
      },
      conflict: {
        title: "Konflik",
        description: "Terjadi konflik",
      },
    },
    success: {
      title: "Data koneksi dimuat",
      description: "Status koneksi jarak jauh berhasil dimuat",
    },
  },
  patch: {
    title: "Perbarui koneksi jarak jauh",
    titleShort: "Perbarui koneksi",
    description:
      "Ganti nama, autentikasi ulang, atau atur cara koneksi dan sinkronisasi",
    // ── Rename ──────────────────────────────────────────────────────────────
    newInstanceId: {
      label: "Nama baru",
      description:
        "Ganti nama koneksi ini. Nama lokal diperbarui dan disinkronkan ke instans jarak jauh.",
    },
    // ── Reauth ──────────────────────────────────────────────────────────────
    email: {
      label: "Email",
      description: "Email akun Anda di instans jarak jauh",
    },
    password: {
      label: "Kata sandi",
      description: "Kata sandi akun Anda di instans jarak jauh",
    },
    // ── Transport ────────────────────────────────────────────────────────────
    transportMode: {
      label: "Mode transport",
      description:
        "Cara koneksi ini berkomunikasi. reverse-ws membuka WebSocket keluar yang tetap aktif begitu pengaturan disimpan. direct-http mengirim permintaan HTTP secara langsung.",
      options: {
        reverseWs: "WebSocket balik",
        directHttp: "HTTP langsung",
      },
    },
    remoteTransportMode: {
      label: "Mode transport pihak lain",
      description:
        "Cara instans lain menjangkau instans ini. Dengan reverse-ws, instans ini mempertahankan koneksi keluar untuk menerima kiriman dari instans lain. Dengan direct-http, instans lain mengirim permintaan POST ke bridge instans ini.",
    },
    // ── Behavior ────────────────────────────────────────────────────────────
    isInferenceProvider: {
      label: "Penyedia inferensi",
      description:
        "Izinkan koneksi ini menangani inferensi AI. Instans jarak jauh menjalankan loop LLM lewat reverse-WS.",
    },
    forceSystemProvider: {
      label: "Tetapkan sebagai penyedia sistem",
      description:
        "Khusus admin. Arahkan SEMUA stream AI lewat koneksi ini tanpa mengikuti aturan biaya dan perutean per pengguna. Hanya satu koneksi yang bisa dipilih.",
    },
    threadMirrorMode: {
      label: "Pencerminan utas",
      description:
        "Atur sinkronisasi utas antara kedua instans. 'both' menyalin utas dua arah. 'off' menyimpan tiap utas di instans tempatnya dibuat.",
      options: {
        both: "Cerminkan dua arah",
        off: "Tanpa pencerminan",
      },
    },
    loopLocation: {
      label: "Lokasi loop",
      description:
        "Pilih tempat loop AI untuk utas jarak jauh berjalan. 'target' menjalankannya di instans yang terhubung (bawaan). 'caller' menjalankan loop di sini dan tetap memakai alat di instans jarak jauh.",
      options: {
        target: "Di instans yang terhubung",
        caller: "Di instans ini",
      },
    },
    // ── Sync scope ──────────────────────────────────────────────────────────
    syncScope: {
      label: "Cakupan sinkronisasi",
      description:
        "Pilih sumber data yang disinkronkan lewat koneksi ini: memori, dokumen, skill, favorit, dan utas.",
      memories: "Memori",
      documents: "Dokumen",
      skills: "Skill",
      favorites: "Favorit",
      threads: "Utas",
    },
    reconnectNow: {
      label: "Sambungkan ulang sekarang",
      description:
        "Tutup dan buka kembali koneksi untuk menarik data sinkronisasi saat tersambung.",
    },
    errors: {
      validation: {
        title: "Kesalahan validasi",
        description: "Permintaan tidak valid",
      },
      network: { title: "Kesalahan jaringan", description: "Gagal terhubung" },
      unauthorized: {
        title: "Belum masuk",
        description: "Perlu autentikasi",
      },
      forbidden: {
        title: "Akses ditolak",
        description: "Hanya admin yang dapat mengubah kolom ini",
      },
      notFound: {
        title: "Tidak ditemukan",
        description: "Koneksi tidak ditemukan",
      },
      server: {
        title: "Kesalahan server",
        description: "Koneksi gagal diperbarui",
      },
      unknown: {
        title: "Kesalahan tak dikenal",
        description: "Terjadi kesalahan tak terduga",
      },
      unsavedChanges: {
        title: "Perubahan belum disimpan",
        description: "Ada perubahan yang belum disimpan",
      },
      conflict: { title: "Konflik", description: "Terjadi konflik" },
    },
    success: {
      title: "Koneksi diperbarui",
      description: "Pengaturan berhasil disimpan",
    },
  },
  delete: {
    title: "Putuskan koneksi",
    titleShort: "Putuskan koneksi",
    description: "Hapus koneksi jarak jauh ini dan tutup saluran WebSocket",
    errors: {
      validation: {
        title: "Kesalahan validasi",
        description: "Permintaan tidak valid",
      },
      network: { title: "Kesalahan jaringan", description: "Gagal terhubung" },
      unauthorized: {
        title: "Belum masuk",
        description: "Perlu autentikasi",
      },
      forbidden: {
        title: "Akses ditolak",
        description: "Anda tidak memiliki izin",
      },
      notFound: {
        title: "Tidak ditemukan",
        description: "Koneksi tidak ditemukan",
      },
      server: {
        title: "Kesalahan server",
        description: "Koneksi gagal diputus",
      },
      unknown: {
        title: "Kesalahan tak dikenal",
        description: "Terjadi kesalahan tak terduga",
      },
      unsavedChanges: {
        title: "Perubahan belum disimpan",
        description: "Ada perubahan yang belum disimpan",
      },
      conflict: { title: "Konflik", description: "Terjadi konflik" },
    },
    success: {
      title: "Terputus",
      description: "Koneksi jarak jauh berhasil dihapus",
    },
  },
};
