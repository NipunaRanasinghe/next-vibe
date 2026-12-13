import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Pemblokiran pembayaran dengan kartu",
  description:
    "Blokir atau aktifkan kembali pembayaran dengan kartu untuk sebuah akun.",
  account: "ID akun",
  block: "Blokir pembayaran dengan kartu",
  reason: "Alasan untuk catatan internal",
  save: "Simpan keputusan",
  saved: "Keputusan pembayaran dengan kartu tersimpan.",
  audit: "ID catatan",
  state: "Pembayaran dengan kartu",
  blocked: "Diblokir",
  cleared: "Diizinkan",
  errors: {
    forbidden: "Perlu akses admin.",
    missing: "Akun tidak ditemukan.",
    validation:
      "Masukkan ID akun, pilih status pembayaran, lalu tulis alasannya.",
    failed: "Keputusan pembayaran dengan kartu gagal disimpan.",
    checkoutBlocked: "Akun ini tidak bisa membayar dengan kartu.",
  },
};
