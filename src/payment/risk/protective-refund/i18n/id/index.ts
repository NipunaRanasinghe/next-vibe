import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Pengembalian dana untuk perlindungan kartu",
  description:
    "Kembalikan pembayaran untuk satu akun atau pembayaran yang dipilih. Akhiri langganan terkait dan tarik sisa kredit dari pembelian tersebut.",
  account: "ID akun",
  payments: "ID pembayaran",
  resume: "ID kasus yang akan dilanjutkan",
  validation:
    "Masukkan satu akun, daftar pembayaran, atau kasus yang akan dilanjutkan.",
  confirm: "Konfirmasi pengembalian dana",
  case: "Kasus pengembalian dana",
  complete: "Pengembalian dana selesai",
  pending: "Ada tindakan yang masih tertunda",
  mailSent: "Email ke pelanggan terkirim",
  mailPending: "Email ke pelanggan tertunda",
  mailUnconfirmed: "Pengiriman email ke pelanggan belum terkonfirmasi",
  email: {
    subject: "Dana pembayaranmu sudah dikembalikan",
    refunded:
      "Kami tidak dapat memverifikasi pembayaran kartu, jadi kami mengembalikan {{amount}} sepenuhnya.",
    free: "Kamu masih bisa menggunakan paket gratis.",
    crypto: "Bayar dengan kripto",
    reply:
      "Kalau kartu itu milikmu, balas email ini dan kami akan meninjaunya.",
  },
};
