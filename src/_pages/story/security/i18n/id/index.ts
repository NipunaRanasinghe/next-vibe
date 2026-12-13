import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  breadcrumb: "Keamanan",
  meta: {
    title: "Keamanan & Arsitektur Data | {{appName}}",
    category: "Keamanan",
    description:
      "Lokasi penyimpanan data {{appName}} di Jerman, enkripsi transit, hashing, status enkripsi saat diam saat ini, dan opsi self-hosting.",
    imageAlt: "Keamanan dan arsitektur {{appName}}",
    keywords:
      "{{appName}} keamanan, enkripsi saat diam, hosting Jerman, keamanan GDPR, arsitektur privasi AI",
  },
  printAriaLabel: "Cetak ringkasan keamanan",
  onThisPage: "Di halaman ini",
  printButton: "Cetak",
  title: "Keamanan dan Arsitektur Data",
  lastUpdated: "Diverifikasi terhadap arsitektur produksi: 13 Desember 2026",
  introduction:
    "Halaman ini mendokumentasikan cara {{appName}} menyimpan, mengisolasi, dan mengirim data pada layanan yang dihosting, termasuk apa yang terenkripsi hari ini dan apa yang tidak.",
  summary: {
    title: "Ringkasan singkat",
    body: "{{appName}} berjalan di server virtual di Jerman dengan TLS saat transit, WireGuard antar-node, hash kata sandi Argon2id, dan kunci API ber-hash SHA-256. Kami belum memiliki sertifikasi ISO 27001 atau SOC 2 sendiri, dan obrolan tersinkron serta file di basis data dan penyimpanan objek saat ini tidak dienkripsi pada lapisan aplikasi atau sistem file OS tamu.",
  },
  sections: {
    location: {
      title: "Lokasi Data Anda",
      intro: "Lokasi penyimpanan untuk layanan yang dihosting:",
      items: {
        servers:
          "Data utama platform (akun, obrolan privat tersinkron, memori, file unggahan dan hasil generasi, catatan penagihan) berjalan di server virtual yang disewa dari Hostinger di pusat data di Jerman. PostgreSQL, penyimpanan objek MinIO, dan Redis kami kelola sendiri tanpa vendor penyimpanan cloud terpisah.",
        backups:
          "Cadangan harian basis data dan cerminan penyimpanan objek ditarik melalui SSH ke perangkat keras yang dikendalikan operator di Jerman (7 salinan harian dan 4 mingguan). Data yang dihapus keluar dari cadangan maksimal dalam 35 hari.",
        email:
          "Email transaksional dan dukungan berjalan di server email milik kami sendiri di Swiss (tercakup keputusan kecukupan Komisi UE).",
        incognito:
          "Riwayat teks obrolan penyamaran tetap berada di penyimpanan lokal browser Anda dan tidak ditulis ke basis data kami. Media yang dibuat tanpa akun disimpan agar dapat diunduh dan dihapus otomatis setelah 4 bulan.",
        api: "API /v1 bersifat stateless: hanya menyimpan catatan penagihan (model dan kredit yang dikenakan), bukan prompt atau balasan model Anda.",
      },
    },
    transit: {
      title: "Enkripsi Saat Transit",
      intro: "Cara lalu lintas dienkripsi antara klien dan infrastruktur:",
      items: {
        tls: "Semua koneksi web, API, dan WebSocket ke platform menggunakan HTTPS (TLS).",
        nodes:
          "Replikasi basis data dan sinkronisasi penyimpanan objek antar-node ketersediaan tinggi kami di Jerman berjalan melalui terowongan WireGuard terenkripsi.",
        admin:
          "Deployment, akses administratif, dan penarikan cadangan berjalan melalui SSH dengan kunci Ed25519.",
      },
    },
    atRest: {
      title: "Penyimpanan dan Enkripsi Saat Diam",
      intro: "Status persis kredensial, tabel basis data, dan file tersimpan:",
      items: {
        passwords:
          "Kata sandi pengguna tidak pernah disimpan dalam teks biasa. Semuanya di-hash dengan Argon2id.",
        apiKeys:
          "Kunci API hanya ditampilkan sekali saat dibuat dan disimpan hanya sebagai hash SHA-256.",
        payments:
          "Nomor kartu pembayaran lengkap tidak pernah disimpan di server kami. Pembayaran kartu ditangani oleh Whop (dan langganan lama oleh Stripe).",
        databaseAndFiles:
          "Obrolan tersinkron, memori, data akun di PostgreSQL, file di MinIO, dan cadangan saat ini tidak dienkripsi di lapisan aplikasi, kolom basis data, maupun disk OS tamu. Perlindungan saat diam mengandalkan isolasi jaringan, izin bucket privat, firewall host, akses SSH khusus kunci, dan keamanan fisik pusat data.",
        selfHost:
          "Jika beban kerja Anda memerlukan volume terenkripsi, penyimpanan objek berbasis KMS, atau residensi data penuh di infrastruktur sendiri, Anda dapat menghosting kode sumber terbuka di volume terenkripsi Anda sendiri.",
      },
      selfHostLink: "Baca panduan self-hosting",
    },
    isolation: {
      title: "Isolasi Jaringan dan Kontrol Akses",
      intro: "Langkah teknis yang melindungi infrastruktur terkelola:",
      items: {
        firewall:
          "Firewall host hanya membuka port publik web, DNS, dan SSH. PostgreSQL, MinIO, dan Redis berjalan internal dan tidak dapat dijangkau dari internet publik.",
        storage:
          "Bucket media MinIO menonaktifkan akses anonim. Setiap unduhan file diproksi melalui aplikasi setelah memeriksa izin akun atau sesi.",
        ssh: "Administrasi server menggunakan autentikasi kunci SSH dengan pemblokiran otomatis terhadap percobaan login gagal berulang.",
        application:
          "Setiap catatan terikat ke akunnya, folder privat hanya terlihat oleh pemiliknya, dan endpoint admin menerapkan kontrol akses berbasis peran.",
      },
    },
    upstream: {
      title: "Penyedia Model Hulu dan Akses Prompt",
      body: "{{appName}} tidak melatih model AI dengan konten Anda dan tidak menjual obrolan Anda. Saat Anda mengirim pesan, membuat media, atau memanggil API, permintaan dikirim ke penyedia model yang Anda pilih (tidak pernah alamat email atau ID akun Anda).",
      routing:
        "Kebijakan penyimpanan, retensi, pelatihan, dan perlindungan transfer internasional berbeda-beda per penyedia model. Tinjau ketentuan tiap penyedia di Kebijakan Privasi kami sebelum mengirim data sensitif.",
      providersLink:
        "Periksa setiap penyedia AI dan pencarian di Kebijakan Privasi",
    },
    certifications: {
      title: "Sertifikasi dan Kepatuhan Bisnis",
      own: "{{appName}} saat ini tidak memiliki sertifikasi keamanan independen sendiri seperti ISO 27001 atau SOC 2.",
      vendors:
        "Penyedia hosting kami menyatakan Hostinger Operations, UAB tersertifikasi ISO/IEC 27001:2022, dan subpemroses suara Eden AI SAS menyatakan sertifikasi ISO/IEC 27001.",
      dpa: "Pelanggan bisnis yang memproses data pribadi dapat menandatangani Perjanjian Pemrosesan Data Pasal 28 GDPR kami, yang mencakup langkah teknis dan hak audit.",
      dpaLink: "Baca Perjanjian Pemrosesan Data (Pasal 28 GDPR)",
    },
    verification: {
      title: "Penghapusan, Ekspor, dan Verifikasi",
      items: {
        exportDelete:
          "Ekspor data akun Anda sebagai JSON (beserta tautan unduhan file unggahan dan hasil generasi) atau hapus akun langsung dari Pengaturan.",
        retention:
          "Penghapusan akun segera menghapus profil, obrolan, dan memori, menghapus file dalam 1 jam, serta membersihkan cadangan dalam 35 hari. Catatan penagihan yang diwajibkan hukum pajak disimpan secara pseudonim selama 8 tahun.",
        openSource:
          "Platform ini bersifat sumber terbuka (MIT, dengan inti framework next-vibe di bawah GPL-3.0). Siapa pun dapat mengaudit kode autentikasi, penyimpanan, dan perutean di GitHub.",
        status:
          "Ketersediaan layanan langsung dan riwayat insiden 90 hari dipublikasikan di halaman status publik.",
      },
      githubLink: "Periksa kode sumber di GitHub",
      statusLink: "Lihat halaman status publik",
      supportLink: "Hubungi dukungan",
      reportPrefix:
        "Untuk melaporkan masalah keamanan atau meminta DPA bertanda tangan, kirim email ke",
    },
  },
};
