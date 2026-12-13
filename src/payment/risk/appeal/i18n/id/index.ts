import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Banding atas pengembalian dana demi keamanan",
  customer: {
    title: "Banding pengembalian dana",
    description:
      "Lihat pembayaran yang dikembalikan demi keamanan dan pantau status banding Anda.",
    appeal: "Ajukan banding atas pengembalian ini",
    decidedOn: "Keputusan dicatat pada {{date}}",
    identity: "Kelola verifikasi identitas untuk API",
  },
  submit: {
    title: "Ajukan banding pengembalian dana",
    description:
      "Ceritakan apa yang terjadi. Jangan sertakan nomor kartu atau dokumen identitas.",
    message: "Apa yang terjadi?",
    send: "Kirim banding",
    done: "Banding Anda sudah kami terima.",
  },
  review: {
    title: "Banding atas pengembalian dana demi keamanan",
    description:
      "Tinjau banding pelanggan atas pembayaran yang dikembalikan demi keamanan.",
    allStatuses: "Semua status",
    clearFilters: "Hapus filter",
    empty: "Tidak ada banding yang cocok dengan filter ini.",
    customer: "ID akun",
    identity: "Verifikasi identitas untuk API",
    noIdentity: "Belum ada catatan verifikasi",
    submittedAt: "Banding diterima",
    decidedAt: "Keputusan dicatat",
    reviewer: "ID peninjau",
    deletedReviewer: "Akun telah dihapus",
    decide: "Putuskan banding",
    decideDescription:
      "Catat hasil peninjauan dan alasan di balik keputusan tersebut.",
    note: "Catatan internal",
    noteHint:
      "Ringkas bukti yang mendasari keputusan. Catatan ini hanya untuk tim internal.",
    save: "Catat keputusan",
    saved: "Keputusan sudah dicatat.",
  },
  fields: {
    transaction: "ID pembayaran",
    status: "Status",
    page: "Halaman",
    more: "Hasil lainnya",
    appealId: "ID banding",
    decision: "Keputusan",
  },
  status: {
    pending: "Menunggu peninjauan",
    approved: "Diterima",
    rejected: "Ditolak",
  },
  decision: {
    approve: "Terima banding",
    reject: "Tolak banding",
  },
  paging: {
    previous: "Halaman sebelumnya",
    next: "Halaman berikutnya",
  },
  errors: {
    validation: "Periksa isian formulir, lalu coba lagi.",
    network: "Koneksi terputus. Coba lagi.",
    unauthorized: "Masuk untuk melanjutkan.",
    forbidden: "Anda memerlukan akses admin untuk meninjau banding.",
    notFound: "Banding ini tidak ditemukan.",
    ineligible:
      "Pengembalian dana untuk pembayaran ini tidak bisa diajukan banding.",
    selfReview: "Admin lain harus meninjau banding Anda.",
    conflict: "Keputusan untuk banding ini sudah tercatat.",
    server: "Permintaan tidak dapat diselesaikan. Coba lagi.",
    unsaved: "Ada perubahan yang belum disimpan.",
  },
};
