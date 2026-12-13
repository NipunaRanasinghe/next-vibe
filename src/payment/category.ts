/**
 * Category definition for the Payment module.
 * Covers invoices, estimates, billing, subscriptions, and payment providers.
 */

import type {
  CategoryDefinition,
  RecordSearchDestination,
} from "next-vibe/help-tool/category-types";
import { appMenuWords, menuLabel } from "next-vibe/help-tool/menu-label";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";

import type { PlatformSummaryInput } from "@/analytics/business/summary/definition";
import { REVENUE_REPORT_ALIAS } from "@/payment/analytics/revenue/constants";
import type invoiceList from "@/payment/invoice/list/definition";
import { PAYMENT_RISK_OVERSIGHT_ALIAS } from "@/payment/risk/oversight/constants";
import { WHOP_CATALOG_SYNC_ALIAS } from "@/payment/whop-catalog/constants";
import { USER_ME_ALIAS } from "@/user/private/me/constants";

export const category: CategoryDefinition = {
  toolCopy: {
    "payments-count": {
      en: {
        title: "Completed payment count",
        description: "Chart the number of completed payments over time.",
      },
      de: {
        title: "Anzahl abgeschlossener Zahlungen",
        description:
          "Die Zahl abgeschlossener Zahlungen im Zeitverlauf auswerten.",
      },
      pl: {
        title: "Liczba zrealizowanych płatności",
        description: "Zobacz, jak zmienia się liczba zrealizowanych płatności.",
      },
      es: {
        title: "Número de pagos completados",
        description: "Consulta cuántos pagos se completaron en cada período.",
      },
      fr: {
        title: "Nombre de paiements finalisés",
        description: "Suivez le nombre de paiements finalisés au fil du temps.",
      },
      it: {
        title: "Numero di pagamenti completati",
        description:
          "Visualizza quanti pagamenti sono stati completati nel tempo.",
      },
      sk: {
        title: "Počet dokončených platieb",
        description: "Sledujte, ako sa mení počet dokončených platieb.",
      },
      hi: {
        title: "पूरे हुए भुगतानों की संख्या",
        description: "समय के साथ पूरे हुए भुगतानों की संख्या देखें।",
      },
      pt: {
        title: "Total de pagamentos concluídos",
        description:
          "Veja a quantidade de pagamentos concluídos ao longo do tempo.",
      },
      id: {
        title: "Jumlah pembayaran selesai",
        description:
          "Lihat perubahan jumlah pembayaran yang selesai dari waktu ke waktu.",
      },
    },
    "payment-processor": {
      en: {
        title: "Payments and transactions",
        description:
          "Find payments across providers, including Whop, and check their status.",
      },
      de: {
        title: "Zahlungen und Transaktionen",
        description:
          "Zahlungen bei Whop und anderen Anbietern suchen und ihren Status prüfen.",
      },
      pl: {
        title: "Płatności i transakcje",
        description:
          "Znajdź płatności z Whop i innych platform oraz sprawdź ich status.",
      },
      es: {
        title: "Pagos y transacciones",
        description:
          "Busca pagos de Whop y otros proveedores y consulta su estado.",
      },
      fr: {
        title: "Paiements et transactions",
        description:
          "Recherchez des paiements chez Whop ou chez d’autres prestataires et consultez leur état.",
      },
      it: {
        title: "Pagamenti e transazioni",
        description:
          "Cerca pagamenti su Whop e presso altri gestori e controllane lo stato.",
      },
      sk: {
        title: "Platby a transakcie",
        description:
          "Vyhľadajte platby cez Whop alebo iných poskytovateľov a skontrolujte ich stav.",
      },
      hi: {
        title: "भुगतान और लेनदेन",
        description: "Whop और दूसरे भुगतान प्रदाताओं के लेनदेन ढूँढें और उनकी स्थिति देखें।",
      },
      pt: {
        title: "Pagamentos e transações",
        description:
          "Encontre pagamentos da Whop e de outros provedores e confira a situação de cada um.",
      },
      id: {
        title: "Pembayaran dan transaksi",
        description:
          "Cari pembayaran dari Whop dan penyedia lain, lalu periksa statusnya.",
      },
    },
    payment_GET: {
      en: {
        title: "My payments",
        description: "View the last ten payments on your account.",
      },
      de: {
        title: "Meine Zahlungen",
        description: "Die letzten zehn Zahlungen des eigenen Kontos ansehen.",
      },
      pl: {
        title: "Moje płatności",
        description: "Zobacz dziesięć ostatnich płatności na swoim koncie.",
      },
      es: {
        title: "Mis pagos",
        description: "Consulta los últimos diez pagos de tu cuenta.",
      },
      fr: {
        title: "Mes paiements",
        description: "Consultez les dix derniers paiements de votre compte.",
      },
      it: {
        title: "I miei pagamenti",
        description: "Consulta gli ultimi dieci pagamenti del tuo account.",
      },
      sk: {
        title: "Moje platby",
        description: "Pozrite si desať posledných platieb na svojom účte.",
      },
      hi: {
        title: "मेरे भुगतान",
        description: "अपने खाते के पिछले दस भुगतान देखें।",
      },
      pt: {
        title: "Meus pagamentos",
        description: "Veja os dez últimos pagamentos da sua conta.",
      },
      id: {
        title: "Pembayaran saya",
        description: "Lihat sepuluh pembayaran terakhir di akun Anda.",
      },
    },
  },
  searchTerms: {
    "payment-processor": {
      en: [
        "payments",
        "payment transactions",
        "whop payments",
        "payment providers",
      ],
      de: ["zahlungen", "transaktionen", "whop zahlungen", "zahlungsanbieter"],
      pl: ["płatności", "transakcje", "płatności whop"],
      es: ["pagos", "transacciones", "pagos de whop"],
      fr: ["paiements", "transactions", "paiements whop"],
      it: ["pagamenti", "transazioni", "pagamenti whop"],
      sk: ["platby", "transakcie", "platby cez whop"],
      hi: ["भुगतान", "लेनदेन", "whop भुगतान"],
      pt: ["pagamentos", "transações", "pagamentos whop"],
      id: ["pembayaran", "transaksi", "pembayaran whop"],
    },
    "whop-catalog-sync": {
      en: ["whop", "whop catalog", "whop catalogue", "whop product catalog"],
      de: ["whop", "whop katalog", "whop produktkatalog"],
      pl: ["whop", "katalog whop", "katalog produktów whop"],
      es: ["whop", "catálogo de whop", "catálogo de productos de whop"],
      fr: ["whop", "catalogue whop", "catalogue produits whop"],
      it: ["whop", "catalogo whop", "catalogo prodotti whop"],
      sk: ["whop", "katalóg whop", "katalóg produktov whop"],
      hi: ["whop", "व्हॉप कैटलॉग", "whop कैटलॉग"],
      pt: ["whop", "catálogo whop", "catálogo de produtos da whop"],
      id: ["whop", "katalog whop", "katalog produk whop"],
    },
  },
  key: "payments",
  job: "get-paid",
  space: "payments",
  label: menuLabel({
    en: "Revenue",
    de: "Umsatz",
    pl: "Przychody",
    fr: "Chiffre d'affaires",
    it: "Ricavi",
    es: "Ingresos",
    sk: "Tržby",
    hi: "रेवेन्यू",
    pt: "Receita",
    id: "Pendapatan",
  }),
  description: {
    "en-US": "Track payments, refunds and processor settlement.",
    "de-DE":
      "Prüfen Sie Zahlungen, Erstattungen und Abrechnungen der Zahlungsanbieter.",
    "pl-PL": "Śledź płatności, zwroty i rozliczenia operatorów płatności.",
    "fr-FR":
      "Suivez les paiements, les remboursements et les règlements des prestataires.",
    "it-IT":
      "Controlli i pagamenti, i rimborsi e gli accrediti dei gestori di pagamento.",
    "es-ES":
      "Revise los pagos, los reembolsos y las liquidaciones de los procesadores.",
    "sk-SK": "Sledujte platby, refundácie a zúčtovanie platieb.",
    "hi-IN": "पेमेंट, रिफ़ंड और प्रोसेसर सेटलमेंट ट्रैक करें।",
    "pt-BR": "Acompanhe pagamentos, reembolsos e repasses dos processadores.",
    "id-ID":
      "Pantau pembayaran, pengembalian dana, dan pencairan dari penyedia pembayaran.",
    "en-GLOBAL": "Track payments, refunds and processor settlement.",
  },
  group: "billing",
  icon: "dollar-sign",
  order: 10,
  launcher: { group: "money", order: 7 },
  appHome: ["revenue-report"],
  adminPaths: ["referral/admin/payouts"],
  landing: {
    summary: {
      alias: "platform-summary",
      scope: "platform",
      progressive: true,
      args: { section: "payments" } satisfies Pick<
        PlatformSummaryInput,
        "section"
      >,
    },
    actions: ["payment_invoice_create_POST"],
    overview: { alias: "revenue-report", scope: "platform" },
    primaryCount: 3,
    destinations: [
      "payment-processor",
      "referral_admin_payouts_GET",
      WHOP_CATALOG_SYNC_ALIAS,
      "revenue-report",
      "processor-accounting",
      "products-catalog-list",
    ],
    destinationDescriptions: {
      referral_admin_payouts_GET: {
        "en-US": "Approve or reject partner payout requests.",
        "en-GLOBAL": "Approve or reject partner payout requests.",
        "de-DE": "Auszahlungsanfragen von Partnern freigeben oder ablehnen.",
        "pl-PL": "Akceptuj lub odrzucaj wnioski partnerów o wypłatę.",
        "fr-FR":
          "Validez ou refusez les demandes de versement des partenaires.",
        "it-IT": "Approvi o rifiuti le richieste di pagamento dei partner.",
        "es-ES": "Apruebe o rechace las solicitudes de pago de los socios.",
        "sk-SK": "Schváľte alebo zamietnite žiadosti partnerov o výplatu.",
        "hi-IN": "पार्टनर के पेआउट अनुरोध मंज़ूर या रिजेक्ट करें।",
        "pt-BR": "Aprove ou recuse solicitações de repasse dos parceiros.",
        "id-ID": "Setujui atau tolak permintaan pencairan dana dari mitra.",
      },
      "revenue-report": {
        "en-US": "Revenue by processor, plan and currency, with MRR and churn.",
        "en-GLOBAL":
          "Revenue by processor, plan and currency, with MRR and churn.",
        "de-DE":
          "Umsatz nach Zahlungsanbieter, Tarif und Währung, mit MRR und Churn.",
        "pl-PL": "Przychód według operatora, planu i waluty, z MRR i odpływem.",
        "fr-FR":
          "Revenus par prestataire, offre et devise, avec MRR et attrition.",
        "it-IT": "Ricavi per processore, piano e valuta, con MRR e abbandoni.",
        "es-ES": "Ingresos por procesador, plan y divisa, con MRR y bajas.",
        "sk-SK":
          "Tržby podľa spracovateľa, plánu a meny vrátane MRR a odchodov.",
        "hi-IN": "प्रोसेसर, प्लान और करेंसी के हिसाब से रेवेन्यू, MRR और चर्न के साथ।",
        "pt-BR":
          "Receita por processador, plano e moeda, com MRR e cancelamentos.",
        "id-ID":
          "Pendapatan menurut penyedia, paket, dan mata uang, beserta MRR dan churn.",
      },
      "payment-processor": {
        "en-US": "Checkouts, renewals, failed payments and webhook runs.",
        "en-GLOBAL": "Checkouts, renewals, failed payments and webhook runs.",
        "de-DE":
          "Checkouts, Verlängerungen, fehlgeschlagene Zahlungen und Webhooks.",
        "pl-PL": "Zakupy, odnowienia, nieudane płatności i webhooki.",
        "fr-FR": "Paiements, renouvellements, échecs et webhooks reçus.",
        "it-IT": "Checkout, rinnovi, pagamenti falliti e webhook ricevuti.",
        "es-ES": "Pagos, renovaciones, cobros fallidos y webhooks recibidos.",
        "sk-SK": "Platby, obnovenia, neúspešné platby a prijaté webhooky.",
        "hi-IN": "चेकआउट, रिन्यूअल, फ़ेल पेमेंट और वेबहुक रन।",
        "pt-BR":
          "Checkouts, renovações, falhas de pagamento e execuções de webhook.",
        "id-ID":
          "Checkout, perpanjangan, pembayaran gagal, dan eksekusi webhook.",
      },
      "processor-accounting": {
        "en-US": "Match processor payouts and fees to your books.",
        "en-GLOBAL": "Match processor payouts and fees to your books.",
        "de-DE":
          "Auszahlungen und Gebühren der Zahlungsanbieter mit der Buchhaltung abgleichen.",
        "pl-PL": "Uzgadniaj wypłaty i opłaty operatorów z księgami.",
        "fr-FR":
          "Rapprochez versements et frais des prestataires avec votre comptabilité.",
        "it-IT":
          "Riconcili versamenti e commissioni dei processori con la contabilità.",
        "es-ES":
          "Concilie liquidaciones y comisiones de los procesadores con la contabilidad.",
        "sk-SK": "Spárujte výplaty a poplatky spracovateľov s účtovníctvom.",
        "hi-IN": "प्रोसेसर पेआउट और फ़ीस को अपने खातों से मिलाएँ।",
        "pt-BR":
          "Concilie repasses e taxas dos processadores com sua contabilidade.",
        "id-ID":
          "Cocokkan pencairan dana dan biaya penyedia pembayaran dengan pembukuan Anda.",
      },
      "products-catalog-list": {
        "en-US": "Plans, credit packs and goods you sell.",
        "en-GLOBAL": "Plans, credit packs and goods you sell.",
        "de-DE": "Tarife, Credit-Pakete und Waren, die Sie verkaufen.",
        "pl-PL": "Plany, pakiety kredytów i towary, które sprzedajesz.",
        "fr-FR": "Offres, packs de crédits et produits que vous vendez.",
        "it-IT": "Piani, pacchetti di crediti e prodotti che vende.",
        "es-ES": "Planes, paquetes de créditos y productos que vende.",
        "sk-SK": "Plány, balíky kreditov a tovar, ktorý predávate.",
        "hi-IN": "आपके बेचे जाने वाले प्लान, क्रेडिट पैक और सामान।",
        "pt-BR": "Planos, pacotes de créditos e produtos que você vende.",
        "id-ID": "Paket langganan, paket kredit, dan produk yang Anda jual.",
      },
    },
  },
  defaultEntry: {
    [UserPermissionRole.ADMIN]: REVENUE_REPORT_ALIAS,
    [UserPermissionRole.CUSTOMER]: USER_ME_ALIAS,
    [UserPermissionRole.PUBLIC]: USER_ME_ALIAS,
  },
  recordSearch: {
    alias: "payment-invoice-list",
    field: "search",
  } satisfies RecordSearchDestination<typeof invoiceList.GET>,
  subcategories: {
    appMenuOverview: {
      icon: "home",
      order: 0,
      label: appMenuWords.overview,
      items: [
        {
          alias: "revenue-report",
          label: menuLabel({
            en: "Revenue",
            de: "Umsatz",
            pl: "Przychody",
            fr: "Chiffre d'affaires",
            it: "Ricavi",
            es: "Ingresos",
            sk: "Tržby",
            hi: "राजस्व",
            pt: "Receita",
            id: "Pendapatan",
          }),
        },
      ],
    },
    appMenuProfit: {
      icon: "trending-up",
      order: 1,
      label: menuLabel({
        en: "Profit",
        de: "Gewinn",
        pl: "Zysk",
        fr: "Bénéfice",
        it: "Utile",
        es: "Beneficio",
        sk: "Zisk",
        hi: "मुनाफ़ा",
        pt: "Lucro",
        id: "Laba",
      }),
      items: [
        "finance-status",
        "finance-monthly-profit",
        "finance-absorbed-costs",
        "finance-credit-liabilities",
      ],
    },
    appMenuProviders: {
      icon: "credit-card",
      order: 2,
      label: menuLabel({
        en: "Payment providers",
        de: "Zahlungsanbieter",
        pl: "Operatorzy płatności",
        fr: "Prestataires de paiement",
        it: "Fornitori di pagamento",
        es: "Proveedores de pago",
        sk: "Platobné brány",
        hi: "पेमेंट प्रोवाइडर",
        pt: "Provedores de pagamento",
        id: "Penyedia pembayaran",
      }),
      items: [
        {
          alias: "payment-processor",
          label: menuLabel({
            en: "Card and crypto payments",
            de: "Karten- und Kryptozahlungen",
            pl: "Płatności kartą i krypto",
            fr: "Paiements carte et crypto",
            it: "Pagamenti con carta e crypto",
            es: "Pagos con tarjeta y cripto",
            sk: "Platby kartou a kryptom",
            hi: "कार्ड और क्रिप्टो पेमेंट",
            pt: "Pagamentos com cartão e cripto",
            id: "Pembayaran kartu dan kripto",
          }),
        },
        "processor-accounting",
        {
          alias: PAYMENT_RISK_OVERSIGHT_ALIAS,
          label: menuLabel({
            en: "Payment risk",
            de: "Zahlungsrisiko",
            pl: "Ryzyko płatności",
            fr: "Risque de paiement",
            it: "Rischio dei pagamenti",
            es: "Riesgo de pagos",
            sk: "Riziko platieb",
            hi: "भुगतान का जोखिम",
            pt: "Risco de pagamentos",
            id: "Risiko pembayaran",
          }),
        },
      ],
    },
    appMenuEvidence: {
      icon: "file-text",
      order: 3,
      label: menuLabel({
        en: "Evidence",
        de: "Nachweise",
        pl: "Dowody",
        fr: "Justificatifs",
        it: "Documentazione",
        es: "Justificantes",
        sk: "Doklady",
        hi: "सबूत",
        pt: "Comprovantes",
        id: "Bukti",
      }),
      items: ["supplier-evidence"],
    },
    Transactions: {
      icon: "receipt",
      order: 0,
      label: {
        "en-US": "Transactions",
        "en-GLOBAL": "Transactions",
        "de-DE": "Transaktionen",
        "pl-PL": "Transakcje",
        "fr-FR": "Transactions",
        "it-IT": "Transazioni",
        "es-ES": "Transacciones",
        "sk-SK": "Transakcie",
        "hi-IN": "ट्रांज़ैक्शन",
        "pt-BR": "Transações",
        "id-ID": "Transaksi",
      },
    },
    "Payment terms": {
      icon: "calendar",
      order: 1,
      label: {
        "en-US": "Payment terms",
        "en-GLOBAL": "Payment terms",
        "de-DE": "Zahlungsbedingungen",
        "pl-PL": "Warunki płatności",
        "fr-FR": "Conditions de paiement",
        "it-IT": "Termini di pagamento",
        "es-ES": "Condiciones de pago",
        "sk-SK": "Platobné podmienky",
        "hi-IN": "भुगतान शर्तें",
        "pt-BR": "Condições de pagamento",
        "id-ID": "Syarat pembayaran",
      },
    },
    Providers: {
      icon: "plug",
      order: 2,
      label: {
        "en-US": "Providers",
        "en-GLOBAL": "Providers",
        "de-DE": "Anbieter",
        "pl-PL": "Dostawcy",
        "fr-FR": "Fournisseurs",
        "it-IT": "Fornitori",
        "es-ES": "Proveedores",
        "sk-SK": "Poskytovatelia platieb",
        "hi-IN": "प्रोवाइडर",
        "pt-BR": "Provedores",
        "id-ID": "Penyedia",
      },
    },
  },
};
