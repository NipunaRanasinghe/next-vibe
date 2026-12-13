import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  confirm: {
    category: "Pengguna",

    title: "Konfirmasi pengaturan ulang kata sandi",
    titleShort: "Konfirmasi pengaturan ulang",
    description:
      "Tetapkan kata sandi baru untuk mengonfirmasi pengaturan ulang",
    tag: "Pengaturan ulang kata sandi",
    email: {
      title: "Kata sandi sudah diatur ulang",
      subject: "Kata sandi berhasil diatur ulang | {{appName}}",
      previewText:
        "Kata sandi {{appName}} Anda sudah diatur ulang. Masuk untuk mengobrol dengan {{modelCount}} model AI.",
      greeting: "Halo {{name}},",
      successMessage:
        "Kata sandi Anda sudah diatur ulang. Masuk untuk melanjutkan obrolan dari terakhir kali.",
      loginButton: "Masuk ke {{appName}}",
      promoText: "{{modelCount}} model AI. Tanpa sensor. Tanpa ceramah.",
      securityWarning:
        "Jika Anda tidak mengatur ulang kata sandi, segera hubungi tim dukungan. Akun Anda mungkin terancam.",
    },
    groups: {
      verification: {
        title: "Verifikasi",
        description: "Verifikasi permintaan pengaturan ulang kata sandi",
      },
      newPassword: {
        title: "Kata sandi baru",
        description: "Tetapkan kata sandi baru Anda",
      },
    },
    fields: {
      token: {
        label: "Token pengaturan ulang",
        description: "Token pengaturan ulang kata sandi dari email Anda",
        placeholder: "Masukkan token pengaturan ulang",
        help: "Cari token pengaturan ulang kata sandi di email, lalu masukkan di sini",
        validation: {
          required: "Token pengaturan ulang wajib diisi",
        },
      },
      email: {
        label: "Alamat email",
        description: "Alamat email Anda",
        placeholder: "Masukkan alamat email Anda",
        validation: {
          invalid: "Masukkan alamat email yang valid",
        },
      },
      password: {
        label: "Kata sandi baru",
        description: "Kata sandi baru Anda",
        placeholder: "Masukkan kata sandi baru",
        help: "Gunakan minimal 8 karakter yang mencakup huruf, angka, dan simbol",
        validation: {
          minLength: "Kata sandi harus memiliki minimal 8 karakter",
        },
      },
      confirmPassword: {
        label: "Konfirmasi kata sandi",
        description: "Konfirmasi kata sandi baru Anda",
        placeholder: "Masukkan ulang kata sandi baru",
        validation: {
          minLength: "Kata sandi harus memiliki minimal 8 karakter",
        },
      },
    },
    validation: {
      passwords: {
        mismatch: "Kata sandi tidak cocok",
      },
    },
    response: {
      title: "Hasil pengaturan ulang kata sandi",
      description: "Hasil konfirmasi pengaturan ulang kata sandi",
      message: {
        label: "Pesan",
        description: "Pesan respons",
      },
      securityTip: "Aktifkan autentikasi dua faktor agar akun lebih aman",
      nextSteps: [
        "Masuk dengan kata sandi baru",
        "Perbarui kata sandi yang disimpan di browser",
        "Jika ingin lebih aman, aktifkan 2FA",
      ],
    },
    errors: {
      title: "Pengaturan ulang kata sandi gagal",
      no_email: "Tidak ada akun dengan alamat email itu",
      validation: {
        title: "Kesalahan validasi",
        description: "Periksa isian Anda, lalu coba lagi",
        passwordsDoNotMatch: "Kata sandi tidak cocok",
      },
      unauthorized: {
        title: "Perlu masuk",
        description: "Token pengaturan ulang tidak valid atau kedaluwarsa",
      },
      internal: {
        title: "Gangguan server",
        description: "Terjadi kesalahan internal di server",
      },
      unknown: {
        title: "Kesalahan tak dikenal",
        description: "Terjadi kesalahan tak dikenal",
      },
      network: {
        title: "Gangguan jaringan",
        description: "Koneksi jaringan bermasalah",
      },
      forbidden: {
        title: "Akses ditolak",
        description: "Anda tidak memiliki izin untuk melakukan tindakan ini",
      },
      notFound: {
        title: "Tidak ditemukan",
        description: "Token pengaturan ulang tidak ditemukan atau kedaluwarsa",
      },
      unsaved: {
        title: "Perubahan belum disimpan",
        description: "Ada perubahan yang belum disimpan",
      },
      conflict: {
        title: "Konflik",
        description: "Terjadi konflik saat memproses permintaan Anda",
      },
    },
    success: {
      title: "Kata sandi sudah diatur ulang",
      description: "Kata sandi Anda berhasil diatur ulang",
      message: "Kata sandi berhasil diatur ulang",
      password_reset: "Kata sandi Anda berhasil diatur ulang",
    },
    actions: {
      requestNewLink: "Minta tautan pengaturan ulang baru",
    },
    emailTemplates: {
      confirm: {
        name: "Email konfirmasi pengaturan ulang kata sandi",
        description:
          "Email yang dikirim setelah pengguna berhasil mengatur ulang kata sandi",
        category: "Autentikasi",
        preview: {
          publicName: {
            label: "Nama publik",
            description: "Nama pengguna yang tampil untuk umum",
          },
          userId: {
            label: "ID pengguna",
            description: "ID unik pengguna",
          },
        },
      },
    },
  },
  request: {
    category: "Pengguna",
    title: "Permintaan pengaturan ulang kata sandi",
    titleShort: "Atur ulang kata sandi",
    description: "Minta pengaturan ulang kata sandi",
    tag: "Pengaturan ulang kata sandi",
    ui: {
      title: "Atur ulang kata sandi Anda",
      subtitle:
        "Masukkan alamat email. Kami akan mengirim tautan untuk mengatur ulang kata sandi.",
      sendResetLink: "Kirim tautan pengaturan ulang",
      microsoftDelivery:
        "Email untuk mengatur ulang kata sandi mungkin sedang tidak bisa masuk ke Outlook atau Hotmail. Jika tautannya tidak sampai, hubungi {{email}}.",
      alreadyHaveAccount: "Sudah punya akun? Masuk",
    },
    actions: {
      submitting: "Mengirim...",
    },
    email: {
      title: "Atur ulang kata sandi {{appName}} Anda",
      subject: "Permintaan pengaturan ulang kata sandi | {{appName}}",
      previewText:
        "Atur ulang kata sandi {{appName}} Anda. Tautan berlaku selama {{hours}} jam.",
      greeting: "Halo {{name}},",
      requestInfo:
        "Seseorang meminta pengaturan ulang kata sandi akun {{appName}} Anda. Jika itu Anda, klik tombol di bawah.",
      buttonText: "Atur ulang kata sandi saya",
      expirationInfo:
        "Tautan kedaluwarsa dalam {{hours}} jam. Jika Anda tidak memintanya, abaikan email ini. Kata sandi Anda tetap sama.",
      signoff: "Tim {{appName}}",
      promoText: "{{modelCount}} model AI. Tanpa sensor. Tanpa ceramah.",
    },
    groups: {
      emailInput: {
        title: "Isian email",
        description:
          "Masukkan alamat email untuk menerima petunjuk pengaturan ulang",
      },
    },
    fields: {
      email: {
        label: "Email",
        description: "Masukkan alamat email Anda",
        placeholder: "you@example.com",
        help: "Masukkan alamat email yang terhubung ke akun Anda",
        validation: {
          invalid: "Masukkan alamat email yang valid",
        },
      },
    },
    response: {
      title: "Hasil permintaan pengaturan ulang",
      description: "Hasil permintaan pengaturan ulang kata sandi",
      success: {
        message: "Tautan pengaturan ulang kata sandi berhasil dikirim",
      },
      deliveryInfo: {
        estimatedTime: "dalam 5 menit",
        expiresAt: "4 jam dari sekarang",
      },
      nextSteps: {
        checkEmail: "Periksa kotak masuk dan folder spam",
        clickLink: "Klik tautan pengaturan ulang di email",
        createPassword: "Buat kata sandi baru yang aman",
      },
    },
    errors: {
      title: "Kesalahan",
      validation: {
        title: "Kesalahan validasi",
        description: "Isian tidak valid",
      },
      unauthorized: {
        title: "Perlu masuk",
        description: "Permintaan tidak diizinkan",
      },
      internal: {
        title: "Kesalahan internal",
        description: "Kesalahan internal di server",
      },
      unknown: {
        title: "Kesalahan tak dikenal",
        description: "Terjadi kesalahan tak dikenal",
      },
      network: {
        title: "Gangguan jaringan",
        description: "Koneksi jaringan bermasalah",
      },
      forbidden: {
        title: "Akses ditolak",
        description: "Akses ditolak",
      },
      notFound: {
        title: "Tidak ditemukan",
        description: "Sumber daya tidak ditemukan",
      },
      unsaved: {
        title: "Perubahan belum disimpan",
        description: "Perubahan tidak tersimpan",
      },
      conflict: {
        title: "Konflik",
        description: "Terjadi konflik data",
      },
      no_email: "Tidak ada akun dengan alamat email itu",
      email_generation_failed: "Gagal membuat email",
    },
    success: {
      title: "Permintaan terkirim",
      description: "Permintaan pengaturan ulang kata sandi berhasil dikirim",
    },
    post: {
      title: "Permintaan",
      description: "Endpoint permintaan",
      form: {
        title: "Pengaturan permintaan",
        description: "Atur parameter permintaan",
      },
      response: {
        title: "Respons",
        description: "Data respons permintaan",
      },
      errors: {
        unauthorized: {
          title: "Perlu masuk",
          description: "Autentikasi diperlukan",
        },
        validation: {
          title: "Kesalahan validasi",
          description: "Parameter permintaan tidak valid",
        },
        server: {
          title: "Gangguan server",
          description: "Terjadi kesalahan internal di server",
        },
        unknown: {
          title: "Kesalahan tak dikenal",
          description: "Terjadi kesalahan tak dikenal",
        },
        network: {
          title: "Gangguan jaringan",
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
        description: "Operasi selesai",
      },
    },
    emailTemplates: {
      request: {
        name: "Email permintaan pengaturan ulang kata sandi",
        description:
          "Email berisi tautan untuk mengatur ulang kata sandi pengguna",
        category: "Autentikasi",
        preview: {
          publicName: {
            label: "Nama publik",
            description: "Nama pengguna yang tampil untuk umum",
          },
          userId: {
            label: "ID pengguna",
            description: "ID unik pengguna",
          },
          passwordResetUrl: {
            label: "URL pengaturan ulang kata sandi",
            description: "URL untuk mengatur ulang kata sandi",
          },
        },
      },
    },
  },
  validate: {
    category: "Pengguna",

    title: "Validasi token pengaturan ulang kata sandi",
    titleShort: "Validasi token",
    description: "Endpoint untuk memvalidasi token pengaturan ulang kata sandi",
    tag: "Validasi pengaturan ulang kata sandi",
    groups: {
      tokenInput: {
        title: "Validasi token",
        description:
          "Masukkan token pengaturan ulang kata sandi untuk divalidasi",
      },
    },
    fields: {
      token: {
        label: "Token pengaturan ulang",
        description: "Token pengaturan ulang kata sandi dari email",
        placeholder: "Masukkan token pengaturan ulang",
        help: "Masukkan token yang Anda terima lewat email",
        validation: {
          required: "Token pengaturan ulang wajib diisi",
        },
      },
    },
    response: {
      title: "Hasil validasi",
      description: "Respons validasi token",
      valid: "Token valid",
      message: "Pesan validasi",
      validationMessage: "Validasi token pengaturan ulang selesai",
      userId: "ID pengguna",
      expiresAt: "Waktu kedaluwarsa token",
      nextSteps: {
        item: "Langkah setelah validasi",
        setPassword: "Lanjutkan untuk menetapkan kata sandi baru",
        choosePassword: "Gunakan kata sandi yang kuat dan unik",
      },
    },
    errors: {
      title: "Kesalahan",
      validation: {
        title: "Kesalahan validasi",
        description: "Validasi token gagal",
      },
      unauthorized: {
        title: "Perlu masuk",
        description: "Token tidak valid atau kedaluwarsa",
      },
      internal: {
        title: "Kesalahan internal",
        description: "Terjadi kesalahan internal di server",
      },
      unknown: {
        title: "Kesalahan tak dikenal",
        description: "Terjadi kesalahan tak dikenal",
      },
      network: {
        title: "Gangguan jaringan",
        description: "Terjadi gangguan jaringan",
      },
      forbidden: {
        title: "Akses ditolak",
        description: "Akses ditolak",
      },
      notFound: {
        title: "Tidak ditemukan",
        description: "Token tidak ditemukan",
      },
      unsaved: {
        title: "Perubahan belum disimpan",
        description: "Ada perubahan yang belum disimpan",
      },
      conflict: {
        title: "Konflik",
        description: "Terjadi konflik data",
      },
    },
    success: {
      title: "Token valid",
      description: "Token pengaturan ulang kata sandi valid",
    },
    post: {
      title: "Validasi",
      description: "Endpoint validasi",
      form: {
        title: "Pengaturan validasi",
        description: "Atur parameter validasi",
      },
      response: {
        title: "Respons",
        description: "Data respons validasi",
      },
      errors: {
        unauthorized: {
          title: "Perlu masuk",
          description: "Autentikasi diperlukan",
        },
        validation: {
          title: "Kesalahan validasi",
          description: "Parameter permintaan tidak valid",
        },
        server: {
          title: "Gangguan server",
          description: "Terjadi kesalahan internal di server",
        },
        unknown: {
          title: "Kesalahan tak dikenal",
          description: "Terjadi kesalahan tak dikenal",
        },
        network: {
          title: "Gangguan jaringan",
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
        description: "Operasi selesai",
      },
    },
  },
  actions: {
    back: "Kembali",
    submit: "Kirim",
    submitting: "Mengirim...",
  },
  success: {
    password_reset: "Kata sandi Anda berhasil diatur ulang.",
  },
  errors: {
    tokenValidationFailed: "Validasi token gagal",
    userLookupFailed: "Gagal mencari pengguna",
    tokenDeletionFailed: "Gagal menghapus token",
    userDeletionFailed: "Gagal menghapus pengguna",
    resetFailed: "Gagal mengatur ulang kata sandi",
    tokenCreationFailed: "Gagal membuat token pengaturan ulang",
    noDataReturned: "Basis data tidak mengembalikan data",
    tokenInvalid: "Token pengaturan ulang tidak valid",
    tokenExpired: "Token pengaturan ulang telah kedaluwarsa",
    tokenVerificationFailed: "Verifikasi token gagal",
    userNotFound: "Pengguna tidak ditemukan",
    passwordUpdateFailed: "Gagal memperbarui kata sandi",
    passwordResetFailed: "Gagal mengatur ulang kata sandi",
    requestFailed: "Permintaan pengaturan ulang gagal",
    emailMismatch: "Alamat email tidak cocok",
    confirmationFailed: "Konfirmasi pengaturan ulang kata sandi gagal",
  },
};
