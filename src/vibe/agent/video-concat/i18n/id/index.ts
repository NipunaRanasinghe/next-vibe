import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    video: "Video",
    concat: "Gabung",
    ai: "AI",
  },
  post: {
    title: "Gabungkan Klip Video",
    titleShort: "Gabungkan Video",
    dynamicTitle: "Gabungkan {{count}} klip",
    description:
      "Memproses 1 sampai 20 klip video menjadi satu file MP4, sesuai urutan yang diberikan. Pakai untuk menyatukan beberapa adegan hasil generate menjadi satu video. Berikan videoUrls: nilai videoUrl persis dari klip yang dibuat di sini atau diunggah pengguna ini (file milik orang lain dan tautan luar ditolak). Klip dengan codec dan ukuran yang sama digabung tanpa turun kualitas; klip campuran di-encode ulang ke H.264 + AAC dengan ukuran klip pertama, memakai bilah hitam alih-alih meregangkan gambar. Total maksimal 30 menit. Gratis. Mengembalikan videoUrl, durationSeconds, clipCount, dan reencoded.",
    videoUrls: {
      label: "Klip sesuai urutan putar",
      description:
        "Satu tautan video per baris, klip pertama paling atas. Hanya klipmu sendiri: file yang dibuat atau diunggah di chat-mu atau di studio.",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "Enkode ulang video",
      description:
        "Buat ulang penanda waktu dan hasilkan MP4 dengan H.264. Jika hanya ada satu klip, klip selalu dienkode ulang.",
    },
    crf: {
      label: "Kualitas video (CRF)",
      description:
        "Opsional. 0 berarti tanpa kehilangan kualitas dan 51 adalah kualitas terendah. Nilai bawaan 23. Mengisi nilai ini akan mengenkode ulang video.",
    },
    backButton: {
      label: "Kembali",
    },
    submitButton: {
      label: "Gabungkan klip",
      loadingText: "Menggabungkan...",
    },
    response: {
      videoUrl: "File gabungan",
      durationSeconds: "Durasi dalam detik",
      clipCount: "Klip digabung",
      reencoded: "Di-encode ulang",
    },
    errors: {
      validation_failed: {
        title: "Periksa klipmu",
        description: "Berikan 1 sampai 20 tautan klip.",
      },
      network_error: {
        title: "Kesalahan jaringan",
        description: "Server tidak bisa dihubungi.",
      },
      unauthorized: {
        title: "Perlu masuk",
        description: "Masuk untuk menggabungkan klip video.",
      },
      forbidden: {
        title: "Tidak diizinkan",
        description: "Kamu tidak punya izin memakai alat ini.",
      },
      not_found: {
        title: "Klip tidak ditemukan",
        description: "Salah satu klip tidak ada atau bukan milikmu.",
      },
      server_error: {
        title: "Kesalahan server",
        description: "Ada yang rusak saat menggabungkan klip.",
      },
      unknown_error: {
        title: "Kesalahan tak dikenal",
        description: "Klip tidak bisa digabungkan.",
      },
      unsaved_changes: {
        title: "Perubahan belum disimpan",
        description: "Simpan dulu perubahanmu.",
      },
      conflict: {
        title: "Konflik",
        description: "Permintaan lain mengubah ini pada saat yang sama.",
      },
      clipUnavailable:
        "Klip {{position}} tidak bisa dibuka. Pakai videoUrl persis dari klip yang kamu buat atau unggah di sini.",
      notVideo:
        "Klip {{position}} bukan file video yang bisa dibaca alat ini. Pakai klip MP4.",
      tooLong:
        "Video gabungan akan berdurasi {{minutes}} menit. Batasnya {{limit}} menit.",
      tooLarge:
        "Total klip lebih dari {{limit}} MB. Gabungkan lebih sedikit klip sekaligus.",
      ffmpegMissing:
        "Penggabungan video belum disiapkan di server ini (ffmpeg belum ada).",
      joinFailed:
        "Klip tidak bisa digabungkan. Coba lagi, atau gabungkan lebih sedikit klip.",
      storeFailed: "Video gabungan tidak bisa disimpan. Coba lagi.",
    },
    success: {
      title: "Video tergabung",
      description: "Klip-klipmu sekarang jadi satu video.",
    },
  },
  widget: {
    clips: "{{count}} klip",
    duration: "{{minutes}}:{{seconds}}",
    free: "Gratis",
    download: "Unduh",
    joining: "Menggabungkan klip-klipmu...",
    copied: "Digabung tanpa encode ulang",
    reencoded: "Di-encode ulang ke H.264 + AAC",
  },
};
