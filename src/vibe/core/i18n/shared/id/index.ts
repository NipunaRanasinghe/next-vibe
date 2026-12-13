import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  errorTypes: {
    too_many_requests:
      "Terlalu banyak permintaan. Tunggu sebentar, lalu coba lagi.",
    auth_error: "Autentikasi gagal",
    bad_request: "Permintaan tidak valid",
    conflict: "Konflik",
    purchased_model_required:
      "Model ini memakai kredit yang dibeli. Pilih model gratis atau tambahkan kredit.",
    shared_allowance_reached:
      "Kuota gratis bersama sudah habis. Tambahkan kredit atau tunggu sampai kuota diperbarui.",
    consent_required: "Persetujuan diperlukan",
    database_error: "Kesalahan basis data",
    email_error: "Kesalahan email",
    external_service_error: "Gangguan layanan eksternal",
    forbidden: "Akses ditolak",
    http_error: "Kesalahan HTTP",
    internal_error: "Kesalahan internal",
    invalid_credentials_error: "Kredensial tidak valid",
    invalid_data_error: "Data tidak valid",
    invalid_format_error: "Format tidak valid",
    invalid_input_error: "Masukan tidak valid",
    invalid_method_error: "Metode tidak valid",
    invalid_parameter_error: "Parameter tidak valid",
    invalid_path_error: "Jalur tidak valid",
    invalid_payload_error: "Payload tidak valid",
    invalid_query_error: "Kueri tidak valid",
    invalid_request_error: "Permintaan tidak valid",
    invalid_response_error: "Respons tidak valid",
    invalid_status_error: "Status tidak valid",
    invalid_token_error: "Token tidak valid",
    invalid_url_error: "URL tidak valid",
    no_response_data: "Tidak ada data dalam respons",
    not_found: "Tidak ditemukan",
    partial_failure: "Sebagian operasi gagal",
    payment_failed: "Pembayaran gagal",
    payment_required: "Pembayaran diperlukan",
    permission_denied: "Akses ditolak",
    permission_error: "Kesalahan izin akses",
    sms_error: "Kesalahan SMS",
    token_expired_error: "Token kedaluwarsa",
    email_confirmation_required: "Kode konfirmasi email",
    two_factor_required: "Autentikasi dua faktor diperlukan",
    unauthorized: "Autentikasi diperlukan",
    unknown_error: "Kesalahan tak dikenal",
    validation_error: "Kesalahan validasi",
  },
  stats: {
    chartType: {
      area: "Area",
      bar: "Batang",
      donut: "Donat",
      line: "Garis",
      pie: "Lingkaran",
    },
    dateRange: {
      custom: "Kustom",
      last30Days: "30 hari terakhir",
      last7Days: "7 hari terakhir",
      last90Days: "90 hari terakhir",
      lastMonth: "Bulan lalu",
      lastQuarter: "Kuartal lalu",
      lastWeek: "Minggu lalu",
      lastYear: "Tahun lalu",
      thisMonth: "Bulan ini",
      thisQuarter: "Kuartal ini",
      thisWeek: "Minggu ini",
      thisYear: "Tahun ini",
      today: "Hari ini",
      yesterday: "Kemarin",
    },
    timePeriod: {
      day: "Hari",
      month: "Bulan",
      quarter: "Kuartal",
      week: "Minggu",
      year: "Tahun",
    },
  },
  errors: {
    invalid_request_data: "Data permintaan tidak valid",
    // Detailed variants. The bare labels above and every `errorTypes.*` entry
    // double as generic, param-free banner text, so the cause gets its own key
    // rather than a placeholder bolted onto a shared label.
    invalidLocaleDetail: 'Kode bahasa dan wilayah "{{locale}}" tidak valid',
    invalidRequestDataDetail: "Data permintaan tidak valid: {{error}}",
    invalidResponseDetail: "Data respons tidak valid: {{error}}",
    invalidErrorResponseDetail:
      "Format respons kesalahan tidak valid: {{error}}",
    csrfFailedDetail: "Permintaan diblokir oleh perlindungan CSRF: {{reason}}",
    csrfReasonUnknown: "Validasi token CSRF gagal",
    uploadTooLargeDetail:
      "Ukuran unggahan {{size}} MB melebihi batas. Satu pesan dapat memuat file hingga total {{limit}} MB. Hapus atau perkecil salah satu file, lalu kirim lagi.",
    streamBodyTooLargeDetail:
      "Ukuran permintaan chat ini {{size}} MB. Batasnya {{limit}} MB. Persingkat pesan, hapus lampiran, atau mulai chat baru.",
    internalDetail: "Kesalahan internal: {{error}}",
    authenticationFailed: "Autentikasi pengguna gagal",
  },
  validation: {
    invalidEmail: "Masukkan alamat email yang valid.",
    missingFields: "Kolom wajib belum diisi ({{count}}):",
    failedOne: "Validasi gagal (1 kesalahan):",
    failedMany: "Validasi gagal ({{count}} kesalahan):",
    cliHints:
      "\n\nContoh:\n  {{example}}\n\nAtau jalankan secara interaktif:\n  {{interactive}}\n\nInfo selengkapnya:\n  {{help}}",
    /**
     * Assembly shell, deliberately word-free so it is identical in every
     * language: `fail()` takes a single already-translated message, so the
     * header/bullet/hint parts have to meet inside one final `t()` call.
     */
    report: "{{header}}{{fields}}{{hints}}",
    unexpected: "Validasi gagal karena kesalahan yang tidak terduga: {{error}}",
  },
  shared: {
    permissions: {
      errors: {
        definitionError: "Kesalahan definisi endpoint: {{reason}}",
        allowedRolesMissing:
          "Kesalahan definisi endpoint: allowedRoles tidak tersedia atau bukan daftar",
        /**
         * One key per denial cause from checkPlatformAccess. The cause code
         * selects the key; `platform` is the only parameter, and it is a raw
         * runtime value.
         */
        platformAccessDenied: {
          productionDisabled:
            "Akses ditolak di {{platform}}. Endpoint ini dinonaktifkan di lingkungan produksi",
          platformExcluded:
            "Akses ditolak di {{platform}}. Endpoint ini tidak tersedia di platform ini",
          cliPackageAuthRequired:
            "Akses ditolak di {{platform}}. Endpoint ini memerlukan autentikasi yang tidak disediakan oleh paket CLI",
          mcpNotListed:
            "Akses ditolak di {{platform}}. Endpoint ini tidak terdaftar di MCP",
        },
        /**
         * Four variants instead of one key with `{{userId}}`/`{{userRoles}}`
         * placeholders filled by translated nouns: "public" and "none" are
         * words, not values, so they belong inside the sentence.
         */
        insufficientRoles:
          "Pengguna {{userId}} tidak memiliki peran yang diwajibkan: {{requiredRoles}} (peran saat ini: {{userRoles}})",
        insufficientRolesNoRoles:
          "Pengguna {{userId}} tidak memiliki peran yang diwajibkan: {{requiredRoles}} (peran saat ini: tidak ada)",
        insufficientRolesPublic:
          "Pengguna tamu tidak memiliki peran yang diwajibkan: {{requiredRoles}} (peran saat ini: {{userRoles}})",
        insufficientRolesPublicNoRoles:
          "Pengguna tamu tidak memiliki peran yang diwajibkan: {{requiredRoles}} (peran saat ini: tidak ada)",
      },
    },
    endpoints: {
      definition: {
        loader: {
          errors: {
            endpointNotFound: "Endpoint tidak ditemukan: {{identifier}}",
            loadFailed: "Gagal memuat endpoint {{identifier}}: {{error}}",
            batchLoadFailed:
              "Gagal memuat {{failedCount}} dari {{totalCount}} endpoint",
            batchLoadError:
              "Gagal memuat {{failedCount}} dari {{totalCount}} endpoint: {{error}}",
          },
        },
      },
    },
  },
  regions: {
    global: "Global",
  },
};
