import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    supportTickets: "सपोर्ट टिकट",
    bugReports: "बग रिपोर्ट",
    featureRequests: "फ़ीचर रिक्वेस्ट",
    supportQueue: "सपोर्ट क्यू",
  },

  enums: {
    assignee: {
      me: "मुझे सौंपे गए",
      unassigned: "किसी को नहीं सौंपे गए",
    },
    category: {
      bug: "बग",
      featureRequest: "फ़ीचर रिक्वेस्ट",
      question: "सवाल",
      billing: "बिलिंग",
      other: "अन्य",
    },
    author: {
      user: "ग्राहक",
      support: "सपोर्ट",
      note: "इंटरनल नोट",
    },
    replyKind: {
      reply: "ग्राहक को जवाब",
      note: "इंटरनल नोट",
      userEmail: "ग्राहक का ईमेल",
    },
  },

  /** Contact status values, labelled in this scope too. */
  status: {
    new: "खुला",
    inProgress: "काम चल रहा है",
    waitingForUser: "ग्राहक के जवाब का इंतज़ार",
    resolved: "हल हो गया",
    closed: "बंद",
  },
  /** Contact priority values, labelled in this scope too. */
  priority: {
    low: "कम",
    medium: "मध्यम",
    high: "ज़्यादा",
    urgent: "बहुत ज़रूरी",
  },
  /** Contact form subjects, labelled in this scope too. */
  subject: {
    helpSupport: "मदद और सपोर्ट",
    generalInquiry: "सामान्य सवाल",
    technicalSupport: "टेक्निकल सपोर्ट",
    accountQuestion: "अकाउंट से जुड़ा सवाल",
    billingQuestion: "बिलिंग से जुड़ा सवाल",
    salesInquiry: "सेल्स पूछताछ",
    featureRequest: "फ़ीचर रिक्वेस्ट",
    bugReport: "बग रिपोर्ट",
    feedback: "फ़ीडबैक",
    complaint: "शिकायत",
    partnership: "पार्टनरशिप",
    other: "अन्य",
  },

  fields: {
    assignee: "ज़िम्मेदार",
    supportAgents: "सपोर्ट टीम",
    accessToken: {
      label: "एक्सेस टोकन",
      description:
        "सपोर्ट मेल में आए टिकट लिंक से। साइन इन किए बिना सिर्फ़ यही टिकट खोलता है।",
    },
    id: "ID",
    ticketId: {
      label: "टिकट",
      description: "टिकट नंबर, जैसे T-42, या टिकट ID।",
      placeholder: "T-42",
    },
    ticketRef: "टिकट",
    ticketUrl: "टिकट लिंक",
    title: "टाइटल",
    category: "कैटेगरी",
    status: "स्टेटस",
    priority: "प्रायोरिटी",
    subject: "कॉन्टैक्ट फ़ॉर्म का विषय",
    messageCount: "मैसेज",
    lastMessagePreview: "आख़िरी मैसेज",
    lastMessageAuthor: "आख़िरी मैसेज किसका",
    lastActivityAt: "आख़िरी एक्टिविटी",
    createdAt: "खुला",
    authorType: "किसकी ओर से",
    authorName: "नाम",
    body: "मैसेज",
    emailDelivered: "ईमेल पहुँच गया",
    sourceMailbox: "मेलबॉक्स",
    requesterName: "ग्राहक",
    requesterEmail: "ईमेल",
    isGuest: "गेस्ट",
    waitingOnSupport: "जवाब बाकी है",
    userId: "यूज़र ID",
    leadId: "लीड ID",
    locale: "भाषा",
    page: "किस पेज से भेजा",
  },

  list: {
    title: "मेरे सपोर्ट टिकट",
    titleShort: "सपोर्ट टिकट",
    description:
      "आपकी बग रिपोर्ट, फ़ीचर रिक्वेस्ट और सवाल, स्टेटस और सपोर्ट के आख़िरी जवाब के साथ। जवाब के लिए इनबॉक्स नहीं, यहाँ देखें।",
    openCount: "खुले टिकट",
    status: {
      label: "स्टेटस",
      description: "सिर्फ़ इन स्टेटस वाले टिकट दिखाएँ।",
      placeholder: "सभी स्टेटस",
    },
    success: {
      title: "टिकट लोड हो गए",
      description: "आपके सपोर्ट टिकट अपडेट हैं।",
    },
  },

  detail: {
    title: "सपोर्ट टिकट",
    titleShort: "टिकट",
    description:
      "आपका एक सपोर्ट टिकट पूरी बातचीत के साथ: आपके मैसेज और सपोर्ट का हर जवाब।",
    success: {
      title: "टिकट लोड हो गया",
      description: "पूरी बातचीत दिख रही है।",
    },
  },

  reply: {
    title: "सपोर्ट टिकट पर जवाब दें",
    titleShort: "जवाब दें",
    description:
      "अपने किसी सपोर्ट टिकट में मैसेज जोड़ें। हल हो चुका या बंद टिकट फिर से खुल जाता है और सपोर्ट को आपका मैसेज मिल जाता है।",
    message: {
      label: "मैसेज",
      description: "आप सपोर्ट को क्या बताना चाहते हैं।",
      placeholder: "अपना जवाब लिखें…",
    },
    response: {
      success: "आपका मैसेज टिकट {{ticketRef}} में जुड़ गया है। सपोर्ट को मिल गया है।",
    },
    success: {
      title: "मैसेज भेज दिया",
      description: "सपोर्ट को आपका मैसेज मिल गया है।",
    },
  },

  resolve: {
    title: "सपोर्ट टिकट को हल हुआ मार्क करें",
    titleShort: "हल हुआ मार्क करें",
    description:
      "बताएं कि आपका सपोर्ट टिकट हल हो गया है। टिकट हल हुआ मान लिया जाएगा; दोबारा लिखने पर यह फिर से खुल जाएगा।",
    response: {
      success:
        "टिकट {{ticketRef}} हल हो गया। कभी भी इस पर लिखें, यह फिर से खुल जाएगा।",
    },
    success: {
      title: "टिकट हल हुआ",
      description:
        "अच्छा लगा कि अब सब ठीक है। टिकट हल हुआ मानकर बंद कर दिया गया है।",
    },
  },

  autoResolve: {
    title: "बिना जवाब वाले सपोर्ट टिकट अपने आप हल करें",
    titleShort: "टिकट अपने आप हल करें",
    description:
      "जो टिकट ग्राहक के जवाब का इंतज़ार कर रहे हैं और 7 दिन से कोई जवाब नहीं आया, उन्हें हल हुआ मार्क करता है। ग्राहक बाद में लिखे तो टिकट फिर से खुल जाता है। रोज़ चलता है।",
    dryRun: {
      label: "ड्राई रन",
      description: "सिर्फ़ ऐसे टिकट गिनें, कुछ न बदलें।",
    },
    resolved: "हल किए गए",
    due: "बाकी",
    success: {
      title: "जांच पूरी",
      description: "बिना जवाब वाले टिकट हल कर दिए गए।",
    },
    taskName: "सपोर्ट टिकट: अपने आप हल करना",
    taskDescription: "रोज़: 7 दिन से ग्राहक के जवाब का इंतज़ार कर रहे टिकट हल करना।",
  },

  notes: {
    feedbackNoAccount:
      "इस टिकट से कोई अकाउंट जुड़ा नहीं है, इसलिए 800 फ़ीडबैक क्रेडिट नहीं दिए गए। अकाउंट ईमेल पूछें और क्रेडिट खुद दें।",
  },
  mailSync: {
    reviewedMatches: "जाँचे गए मिलान (हर पंक्ति में एक टिकट और Message-ID)",
    title: "मेलबॉक्स के जवाब टिकट में जोड़ें",
    titleShort: "टिकट मेल सिंक",
    description:
      "सपोर्ट मेलबॉक्स के Sent फ़ोल्डर और इनबॉक्स को पढ़ता है और सपोर्ट व टिकट के ग्राहक के बीच का हर मेल उसी टिकट में जोड़ता है: मेल ऐप से लिखे गए जवाब और उन पर ग्राहक के जवाब। पहले [#T-42] जैसे टिकट नंबर या मेल थ्रेड से मिलान होता है, नहीं तो टिकट खुला रहने तक ग्राहक के पते से। नया टिकट इसके बाद ग्राहक के जवाब का इंतज़ार करता है। सिर्फ़ पढ़ता है, हर 5 मिनट में चलता है। पुराने टिकट भरने के लिए दिन बढ़ाएं।",
    dryRun: {
      label: "ड्राई रन",
      description: "सिर्फ़ बताएं कि क्या जुड़ेगा, कुछ न बदलें।",
    },
    days: {
      label: "कितने दिन पीछे",
      description:
        "दोनों फ़ोल्डर कितने दिन पीछे तक पढ़े जाएं। सामान्य रन में 2, पुराने टिकट भरने के लिए ज़्यादा।",
    },
    mailboxes: "मेलबॉक्स",
    listed: "मिले मेल",
    repliesFiled: "जोड़े गए जवाब",
    answersFiled: "जोड़े गए ग्राहक जवाब",
    alreadyOnTicket: "टिकट में पहले से",
    feedbackCreditsGranted: "फ़ीडबैक क्रेडिट दिए गए",
    ticketRefs: "टिकट",
    failedMailboxes: "न पहुंचे मेलबॉक्स",
    success: {
      title: "मेलबॉक्स सिंक हो गए",
      description: "ग्राहक को दिया हर जवाब टिकट में है।",
    },
    taskName: "सपोर्ट टिकट: मेलबॉक्स जवाब सिंक",
    taskDescription:
      "हर 5 मिनट: सपोर्ट मेलबॉक्स से भेजे गए जवाब और उन पर ग्राहकों के जवाब उनके टिकट में जोड़ना।",
    errors: {
      notConfigured: "इस इंस्टेंस पर कोई सपोर्ट मेलबॉक्स सेट नहीं है।",
      mailbox: "सपोर्ट मेलबॉक्स पढ़े नहीं जा सके। एरर लॉग देखें।",
    },
  },
  mailIntake: {
    title: "ग्राहकों के मेल जवाब टिकट में जोड़ें",
    titleShort: "टिकट मेल",
    description:
      "सपोर्ट मेलबॉक्स के वे बिना पढ़े मेल पढ़ता है जिनमें [#T-42] जैसा टिकट नंबर हो। भेजने वाला उसी टिकट का ग्राहक हो, तो नया टेक्स्ट उसके मैसेज के रूप में टिकट में जुड़ता है, टिकट फिर से खुलता है और मेल पढ़ा हुआ मार्क होता है। बाकी मेल बिना पढ़े रहते हैं। हर 5 मिनट में चलता है।",
    dryRun: {
      label: "ड्राई रन",
      description: "सिर्फ़ बताएं कि क्या जुड़ेगा, कुछ न बदलें।",
    },
    limit: {
      label: "हर रन में मेल",
      description: "एक रन में सबसे नए कितने बिना पढ़े टिकट मेल पढ़े जाएं।",
    },
    scanned: "पढ़े गए मेल",
    filed: "टिकट में जोड़े गए",
    skipped: "बिना पढ़े छोड़े गए",
    ticketRefs: "टिकट",
    success: {
      title: "मेलबॉक्स जांचा गया",
      description: "ग्राहकों के जवाब उनके टिकट में हैं।",
    },
    taskName: "सपोर्ट टिकट: मेल जवाब जोड़ना",
    taskDescription:
      "हर 5 मिनट: सपोर्ट मेलबॉक्स से ग्राहकों के जवाब उनके टिकट में जोड़ना।",
    errors: {
      notConfigured: "इस इंस्टेंस पर कोई सपोर्ट मेलबॉक्स सेट नहीं है।",
      mailbox: "सपोर्ट मेलबॉक्स पढ़ा नहीं जा सका। एरर लॉग देखें।",
    },
  },
  admin: {
    list: {
      title: "सपोर्ट क्यू",
      titleShort: "सपोर्ट क्यू",
      description:
        "कॉन्टैक्ट फ़ॉर्म और AI के कॉन्टैक्ट टूल से आए सभी सपोर्ट टिकट। स्टेटस, कैटेगरी और प्रायोरिटी से फ़िल्टर करें, जवाब देने के लिए टिकट खोलें।",
      countsByStatus: "हर स्टेटस में टिकट",
      summary: "{{open}} खुले · {{waiting}} ग्राहक के इंतज़ार में · {{done}} पूरे",
      empty: "इन फ़िल्टर से कोई टिकट नहीं मिला।",
      search: {
        label: "खोजें",
        description: "नाम, ईमेल, मैसेज का टेक्स्ट या टिकट नंबर।",
        placeholder: "T-42, नाम या टेक्स्ट…",
      },
      category: {
        label: "कैटेगरी",
        description: "सिर्फ़ ये कैटेगरी दिखाएँ।",
        placeholder: "सभी कैटेगरी",
      },
      priority: {
        label: "प्रायोरिटी",
        description: "सिर्फ़ ये प्रायोरिटी दिखाएँ।",
        placeholder: "सभी प्रायोरिटी",
      },
      assignee: {
        label: "ज़िम्मेदार",
        description: "आपको या किसी को नहीं सौंपे गए टिकट दिखाएं।",
        placeholder: "कोई भी",
      },
      presets: {
        mine: "मेरे टिकट",
        unassigned: "बिना ज़िम्मेदार",
        needsReply: "जवाब बाकी है",
        waiting: "ग्राहक के इंतज़ार में",
        bugs: "बग",
        features: "फ़ीचर रिक्वेस्ट",
      },
      success: {
        title: "क्यू लोड हो गई",
        description: "सपोर्ट क्यू अपडेट है।",
      },
    },
    detail: {
      title: "सपोर्ट टिकट (सपोर्ट व्यू)",
      titleShort: "टिकट",
      description:
        "टिकट वैसा, जैसा सपोर्ट देखता है: ग्राहक की जानकारी, पूरी बातचीत और इंटरनल नोट।",
      success: {
        title: "टिकट लोड हो गया",
        description: "बातचीत और नोट दिख रहे हैं।",
      },
    },
    update: {
      assignee: {
        description:
          "टिकट का ज़िम्मेदार सपोर्ट एडमिन। खाली छोड़ने पर ज़िम्मेदारी हट जाती है। बिना ज़िम्मेदार टिकट का पहला जवाब देने वाले को वह टिकट मिल जाता है।",
      },
      title: "सपोर्ट टिकट अपडेट करें",
      titleShort: "टिकट अपडेट करें",
      description: "टिकट का स्टेटस, प्रायोरिटी या कैटेगरी बदलें।",
      status: {
        description: "नया स्टेटस। ग्राहक इसे अपने टिकट पर देखेगा।",
      },
      priority: {
        description: "सपोर्ट के लिए यह कितना ज़रूरी है।",
      },
      category: {
        description: "बग, फ़ीचर रिक्वेस्ट, सवाल, बिलिंग या अन्य।",
      },
      success: {
        title: "टिकट अपडेट हो गया",
        description: "बदलाव सेव हो गया।",
      },
    },
    reply: {
      title: "सपोर्ट टिकट पर जवाब दें (सपोर्ट)",
      titleShort: "सपोर्ट का जवाब",
      description:
        "ग्राहक के टिकट का जवाब दें: जवाब टिकट पर सेव होता है और टिकट लिंक के साथ उन्हें ईमेल किया जाता है। इंटरनल नोट के लिए 'नोट' चुनें, ग्राहक का भेजा ईमेल दर्ज करने के लिए 'ग्राहक का ईमेल'। मेल सपोर्ट मेलबॉक्स से जाता है, इसलिए ग्राहक का जवाब सपोर्ट के पास ही लौटता है। सपोर्ट इसी टूल से टिकट का जवाब देता है।",
      body: {
        label: "मैसेज",
        description: "जवाब, नोट या ग्राहक के ईमेल का टेक्स्ट।",
        placeholder: "जवाब लिखें…",
      },
      kind: {
        label: "प्रकार",
        description:
          "जवाब ग्राहक को ईमेल होता है। इंटरनल नोट सिर्फ़ सपोर्ट के पास रहता है। ग्राहक का ईमेल उनका भेजा मेल टिकट पर दर्ज करता है।",
      },
      status: {
        label: "बाद में स्टेटस",
        description:
          "खाली छोड़ें: जवाब देने पर 'ग्राहक के जवाब का इंतज़ार' लगता है, ग्राहक का ईमेल दर्ज करने पर टिकट फिर खुलता है, नोट से स्टेटस नहीं बदलता।",
      },
      skipFeedbackCredits: {
        label: "फ़ीडबैक क्रेडिट नहीं (स्पैम या डुप्लिकेट)",
        description:
          "साइन इन किए यूज़र की बग रिपोर्ट और फ़ीचर रिक्वेस्ट पर पहले जवाब के साथ 800 क्रेडिट मिलते हैं। स्पैम या डुप्लिकेट हो तो इसे चुनें।",
      },
      feedbackCredits: "दिए गए फ़ीडबैक क्रेडिट",
      response: {
        mailed: "जवाब {{ticketRef}} पर सेव हुआ और ग्राहक को ईमेल हो गया।",
        noAddress:
          "जवाब {{ticketRef}} पर सेव हुआ। ग्राहक ने ईमेल नहीं दिया, इसलिए वे इसे सिर्फ़ टिकट पर देखेंगे।",
        mailFailed:
          "जवाब {{ticketRef}} पर सेव हुआ, लेकिन ग्राहक को ईमेल नहीं जा सका। एरर लॉग देखें और फिर से भेजें।",
        note: "इंटरनल नोट {{ticketRef}} पर सेव हुआ।",
        userEmail: "ग्राहक का ईमेल {{ticketRef}} पर दर्ज हुआ।",
      },
      success: {
        title: "टिकट पर सेव हो गया",
        description: "मैसेज टिकट में जुड़ गया है।",
      },
    },
  },

  widget: {
    customerSupportActivity: "सहायता अनुरोध",
    unassigned: "कोई नहीं",
    assigneeMe: "{{name}} (मैं)",
    loading: "टिकट लोड हो रहा है…",
    you: "आप",
    supportBy: "सपोर्ट · {{name}}",
    noteBy: "इंटरनल नोट · {{name}}",
    waitingForYou: "आपके जवाब का इंतज़ार है",
    waitingHint:
      "सपोर्ट ने जवाब दे दिया है। अगर दिक्कत अभी भी है, तो नीचे जवाब दें, टिकट फिर से खुल जाएगा।",
    markSolved: "हल हो गया",
    autoResolveHint:
      "{{days}} दिन में जवाब न आया तो टिकट हल हुआ मानकर बंद हो जाएगा।",
    backToList: "सभी टिकट",
    openedOn: "{{date}} को खुला",
    send: "भेजें",
    sending: "भेज रहे हैं…",
    save: "सेव करें",
    saving: "सेव हो रहा है…",
    replyHint: "सपोर्ट को आपका जवाब तुरंत दिखेगा।",
    reopenHint: "यह टिकट बंद है। जवाब देने पर यह फिर से खुल जाएगा।",
    filters: {
      all: "सभी",
      open: "खुले",
      waiting: "आपके जवाब का इंतज़ार",
      done: "पूरे",
    },
    newTicket: "नया टिकट",
    emptyTitle: "अभी कोई सपोर्ट टिकट नहीं",
    emptyHint:
      "सपोर्ट को भेजी गई आपकी बग रिपोर्ट, फ़ीचर रिक्वेस्ट और सवाल यहाँ दिखेंगे, हर जवाब के साथ।",
    openTicket: "टिकट {{ticketRef}} खोलें",
    guest: "गेस्ट",
    noEmail: "ईमेल नहीं दिया",
    noPriority: "कोई प्रायोरिटी नहीं",
    account: "अकाउंट",
    requester: "ग्राहक",
    triage: "ट्राइएज",
    mailDelivered: "ग्राहक को ईमेल हो गया",
    mailFailed: "ग्राहक को ईमेल नहीं जा सका",
    sentByMail: "{{mailbox}} से मेल द्वारा भेजा गया",
    receivedByMail: "{{mailbox}} पर मेल से मिला",
    composer: {
      reply: {
        placeholder: "ग्राहक को जवाब लिखें…",
        send: "जवाब भेजें",
        hint: "{{email}} पर जाएगा और टिकट पर भी दिखेगा।",
        noEmail: "कोई ईमेल नहीं है: ग्राहक इसे सिर्फ़ टिकट पर देखेगा।",
      },
      note: {
        placeholder: "सपोर्ट टीम के लिए नोट…",
        send: "नोट सेव करें",
      },
      userEmail: {
        placeholder: "ग्राहक का ईमेल यहाँ पेस्ट करें…",
        send: "ग्राहक का ईमेल दर्ज करें",
      },
    },
  },

  email: {
    reply: {
      subject: "{{tag}} Re: {{title}}",
      title: "सपोर्ट ने टिकट {{ticketRef}} का जवाब दिया",
      previewText: "नया जवाब: {{title}}",
      greeting: "नमस्ते {{name}},",
      intro: "सपोर्ट ने आपके टिकट {{ticketRef}} ({{title}}) का जवाब दिया है:",
      cta: "अपना टिकट खोलें",
      answerHint:
        "टिकट पेज पर जवाब दें, या इसी ईमेल का रिप्लाई करें। सब्जेक्ट में टिकट नंबर रहने दें।",
    },
    userMessage: {
      subject: "{{tag}} {{name}} का नया मैसेज: {{title}}",
      title: "टिकट {{ticketRef}} पर नया मैसेज",
      previewText: "{{name}} ने अपने टिकट पर लिखा",
      intro: "{{name}} ने टिकट {{ticketRef}} ({{title}}) में मैसेज जोड़ा:",
      cta: "टिकट खोलें",
    },
  },

  emailTemplates: {
    category: "सपोर्ट टिकट",
    reply: {
      name: "सपोर्ट टिकट का जवाब",
      description:
        "ग्राहक को सपोर्ट का जवाब, टिकट लिंक और सब्जेक्ट में टिकट नंबर के साथ।",
    },
    userMessage: {
      name: "सपोर्ट टिकट: ग्राहक का नया मैसेज",
      description: "सपोर्ट को बताता है कि ग्राहक ने अपने टिकट में मैसेज जोड़ा है।",
    },
  },

  errors: {
    assigneeNotSupport: "टिकट की ज़िम्मेदारी सिर्फ़ सपोर्ट एडमिन ले सकते हैं।",
    ticketNotFound: "इस अकाउंट में टिकट {{ticketId}} नहीं मिला।",
    database: "टिकट पढ़ा या सेव नहीं हो सका: {{error}}",
    messageNotSaved: "मैसेज सेव नहीं हुआ। फिर से कोशिश करें।",
    nothingToUpdate: "बदलने के लिए स्टेटस, प्रायोरिटी या कैटेगरी चुनें।",
    validation: {
      title: "अपनी जानकारी जाँचें",
      description: "कुछ फ़ील्ड खाली हैं या सही नहीं हैं।",
    },
    network: {
      title: "कनेक्शन में दिक्कत",
      description: "रिक्वेस्ट सर्वर तक नहीं पहुँची। फिर से कोशिश करें।",
    },
    unauthorized: {
      title: "साइन इन ज़रूरी है",
      description: "अपने सपोर्ट टिकट देखने के लिए साइन इन करें।",
    },
    forbidden: {
      title: "अनुमति नहीं है",
      description: "आपका अकाउंट इसे नहीं खोल सकता।",
    },
    notFound: {
      title: "टिकट नहीं मिला",
      description: "यह टिकट मौजूद नहीं है या किसी और का है।",
    },
    serverError: {
      title: "सर्वर एरर",
      description: "हमारी तरफ़ कुछ गड़बड़ हुई। एक मिनट बाद फिर से कोशिश करें।",
    },
    unknown: {
      title: "अनचाहा एरर",
      description: "कुछ गड़बड़ हो गई। फिर से कोशिश करें।",
    },
    unsavedChanges: {
      title: "बदलाव सेव नहीं हुए",
      description: "पहले अपना मैसेज भेजें या हटा दें।",
    },
    conflict: {
      title: "टिकट बदल गया",
      description: "किसी ने यह टिकट अपडेट किया है। पेज रीलोड करके फिर से कोशिश करें।",
    },
  },
};
