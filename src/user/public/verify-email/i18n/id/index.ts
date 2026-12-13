import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  category: "Akun",
  title: "Verifikasi email Anda",
  titleShort: "Verifikasi email",
  description:
    "Konfirmasi alamat email lewat tautan yang kami kirim. Untuk meminta tautan baru, panggil endpoint tanpa token.",
  tag: "Verifikasi email",
  token: {
    label: "Token verifikasi",
    description:
      "Ambil dari tautan dalam email verifikasi. Kosongkan untuk mengirim ulang email.",
    placeholder: "Token dari email",
  },
  response: {
    verified: "Terverifikasi",
    message: "Status",
    email: "Email",
    emailChanged: "Email sudah diganti",
  },
  widget: {
    heroTitle: "Konfirmasi email Anda",
    heroDescription: "Cukup satu klik untuk memverifikasi alamat email.",
    confirmButton: "Verifikasi email saya",
    confirming: "Memverifikasi...",
    doneTitle: "Email terverifikasi",
    doneDescription: "Alamat email sudah terverifikasi. Anda bisa lanjut.",
    resend: "Kirim tautan baru",
    continue: "Lanjutkan",
    changedTitle: "Email sudah diganti",
    changedDescription:
      "Mulai sekarang, gunakan {{email}} untuk masuk. Alamat lama sudah tidak digunakan.",
  },
  accountChallenge: {
    settings: "Pengaturan akun",
    prompt:
      "Masukkan kode enam digit yang dikirim ke {{email}}. Kode berlaku selama 30 menit. Anda juga bisa membuka tautan di email untuk konfirmasi, lalu masuk kembali.",
    mail: "Konfirmasi alamat email ini lewat tautan di bawah. Saat proses masuk, Anda juga bisa menggunakan kode ini dalam waktu 30 menit.",
    notice:
      "Verifikasi alamat email {{email}}. Sementara itu, kamu tetap bisa memakai akunmu.",
    undeliverable:
      "Email ke {{email}} gagal dikirim. Jika masih masuk, periksa alamat di Pengaturan. Jika perlu, hubungi tim dukungan.",
    invalid:
      "Kode salah atau sudah kedaluwarsa. Periksa email terbaru atau minta kode baru.",
    cooldown: "Tunggu lima menit sebelum meminta email lagi.",
    dismiss: "Tutup",
  },
  creditsPrompt: {
    title: "Konfirmasi email untuk mendapat kredit gratis",
    description:
      "Klik tautan di email yang kami kirim untuk mendapat {{credits}} kredit gratis setiap bulan.",
    resend: "Kirim ulang tautan",
    sending: "Mengirim...",
    sent: "Tautan dikirim ke {{email}}. Periksa juga folder spam.",
  },
  email: {
    subject:
      "Konfirmasi email untuk mendapat {{credits}} kredit gratis di {{appName}}",
    title: "Konfirmasi email Anda",
    previewText:
      "Satu klik untuk mengonfirmasi alamat email dan mengaktifkan kredit gratis.",
    greeting: "Halo {{name}},",
    body: "Akun Anda sudah siap. Konfirmasi alamat ini untuk mendapat {{credits}} kredit gratis setiap bulan. Tidak perlu kartu.",
    newsletter:
      "Klik yang sama juga mengonfirmasi langganan buletin. Selama masih berlangganan, Anda mendapat tambahan {{credits}} kredit gratis setiap bulan.",
    button: "Konfirmasi dan ambil kredit saya",
    reminder: {
      subject: "{{credits}} kredit gratis Anda belum aktif",
      previewText: "Klik tautannya sekali untuk mengaktifkan kredit.",
      body: "Anda membuat akun {{appName}} kemarin, tetapi alamat email ini belum dikonfirmasi. Cukup satu klik untuk mengaktifkan {{credits}} kredit gratis per bulan.",
    },
    expiry:
      "Tautan ini berlaku selama {{days}} hari. Jika Anda tidak membuat akun, abaikan email ini.",
    signoff: "Tim {{appName}}",
  },
  emailTemplates: {
    name: "Verifikasi email",
    description:
      "Dikirim setelah pendaftaran dan saat diminta untuk memverifikasi email akun",
    category: "Akun",
  },
  errors: {
    emailTaken:
      "Akun lain sudah memakai alamat ini. Alamat email Anda tetap sama.",
    invalidToken:
      "Tautan verifikasi ini tidak valid atau sudah kedaluwarsa. Minta tautan baru di Pengaturan.",
    userNotFound: "Akun tidak ditemukan.",
    failed: "Email gagal diverifikasi.",
    needLogin: "Masuk untuk mengirim ulang email verifikasi.",
    validation: {
      title: "Kesalahan validasi",
      description: "Periksa isian, lalu coba lagi",
    },
    unauthorized: {
      title: "Belum masuk",
      description: "Masuk untuk mengirim ulang email verifikasi",
    },
    server: {
      title: "Kesalahan server",
      description: "Verifikasi gagal karena kesalahan server",
    },
    unknown: {
      title: "Kesalahan tidak dikenal",
      description: "Terjadi kesalahan yang tidak terduga",
    },
    network: {
      title: "Gangguan jaringan",
      description: "Koneksi jaringan gagal",
    },
    forbidden: {
      title: "Akses ditolak",
      description: "Anda tidak punya izin untuk melakukan tindakan ini",
    },
    notFound: {
      title: "Tidak ditemukan",
      description: "Akun tidak ditemukan",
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
    title: "Selesai",
    description: "Status verifikasi email diperbarui",
    verified: "Email Anda sudah terverifikasi.",
    alreadyVerified: "Email Anda sudah pernah diverifikasi.",
    emailChanged: "Selesai. Alamat email Anda sekarang {{email}}.",
    sent: "Email verifikasi sudah dikirim. Periksa kotak masuk.",
  },
};
