import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Wajibkan verifikasi identitas",
  description: "Minta persetujuan identitas baru untuk mengakses API.",
  account: "ID akun",
  require: "Wajibkan verifikasi",
  releaseHint:
    "Nonaktifkan untuk melepas penangguhan manual. Aturan risiko pembayaran tetap berlaku.",
  reason: "Alasan internal",
  save: "Simpan keputusan",
  audit: "ID audit",
  required: "Verifikasi diwajibkan",
  released: "Penangguhan manual dilepas",
  errors: {
    forbidden: "Akses administrator diperlukan.",
    missing: "Akun tidak ditemukan.",
    validation: "Masukkan ID akun dan alasan.",
    failed: "Keputusan gagal disimpan.",
  },
};
