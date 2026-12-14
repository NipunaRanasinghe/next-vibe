import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  meta: {
    title: "Venice Uncensored 1.2: ऑनलाइन चैट, API ID और कीमत",
    description: "बिना इनकार के Venice Uncensored 1.2 ऑनलाइन आज़माएँ: सटीक चैट और API मॉडल ID, प्रति संदेश लाइव कीमत, सीमाएँ और Role Play कब बेहतर रहता है।",
    category: "मॉडल गाइड",
    imageAlt:
      "Venice Uncensored 1.2 और Venice Role Play Uncensored, उनके मॉडल ID के साथ",
    keywords:
      "Venice Uncensored 1.2, venice-uncensored-1-2, Venice Uncensored मॉडल ID, Venice Uncensored API, Venice Role Play Uncensored, venice-uncensored-role-play, Dolphin Mistral 24B Venice Edition, अनसेंसर्ड Venice मॉडल, अनसेंसर्ड AI चैट, {{appName}}",
  },
  hero: {
    backToBlog: "ब्लॉग पर वापस",
    category: "मॉडल गाइड",
    readTime: "6 मिनट में पढ़ें",
    title: "Venice Uncensored 1.2: सही ID, सही काम",
    subtitle:
      "एक अनसेंसर्ड मॉडल, दो ID, एक Role Play वेरिएंट। किसे कॉल करें, कब बदलें, और एक टेस्ट जिसे आप दोहरा सकें। प्रति मैसेज {{generalPrice}} से।",
  },
  intro: {
    lead: "Venice Uncensored 1.2, Venice.ai का 24B अनसेंसर्ड चैट मॉडल है। मेनस्ट्रीम मॉडल जिन सवालों से कतराते हैं, यह उनका जवाब देता है, और इसका नाम इस पर निर्भर करता है कि आप इसे कहाँ से कॉल कर रहे हैं।",
    p2: "इसे खोजने वाले ज़्यादातर तीन बातें जानना चाहते हैं: सही मॉडल ID कौन-सा है, मॉडल किसमें अच्छा है, और क्या Role Play वेरिएंट ज़्यादा ठीक बैठेगा। यह गाइड Venice के अपने आँकड़ों और हमारे लाइव कैटलॉग से तीनों का जवाब देती है, फिर एक तरीका दिखाती है जिसे आप {{appName}} पर चैट और API दोनों में दोहरा सकते हैं।",
  },
  ids: {
    title: "Venice Uncensored 1.2 का मॉडल ID क्या है?",
    intro:
      "एक ही मॉडल का हर प्लेटफ़ॉर्म पर अलग ID होता है। वही इस्तेमाल करें जो उस endpoint का है जिसे आप कॉल कर रहे हैं।",
    colModel: "मॉडल",
    colVenice: "Venice API",
    colOurs: "{{appName}} चैट और API",
    general: "Venice Uncensored 1.2",
    roleplay: "Venice Role Play Uncensored",
    none: "उपलब्ध नहीं",
    why: "Venice अपने ID में वर्ज़न नंबर डालता है। {{appName}} पर ID {{generalId}} में कोई वर्ज़न नंबर नहीं है। आज कौन-सा वर्ज़न चल रहा है, यह मॉडल पिकर और मॉडल पेज पर लिखे नाम से पता चलता है।",
    callout:
      "ID उसी प्लेटफ़ॉर्म से कॉपी करें जिसे आप रिक्वेस्ट भेज रहे हैं। Venice का ID किसी दूसरे API को, या हमारा ID Venice को भेजेंगे तो model-not-found एरर आएगा।",
  },
  specs: {
    title: "यह क्या कर सकता है, आँकड़ों में",
    intro: "हमारा कैटलॉग, लाइव। फिर वो जो Venice खुद इस मॉडल के बारे में बताता है।",
    colModel: "मॉडल",
    colId: "मॉडल ID",
    colContext: "कॉन्टेक्स्ट",
    colStrengths: "किसमें अच्छा",
    colTools: "टूल कॉल",
    colPrice: "प्रति मैसेज",
    colChat: "आज़माएँ",
    chatLink: "{{model}} से चैट करें",
    yes: "हाँ",
    no: "नहीं",
    footnote:
      "एक रेफ़रेंस मैसेज की कीमत, हमारा {{markup}}% मार्कअप शामिल। हर नाम के नीचे का लेबल बताता है कि मॉडल अनसेंसर्ड कैसे बना। तीसरी लाइन वो मॉडल है जिस पर तब जाएँ जब काम में कोड या एनालिसिस चाहिए।",
    veniceTitle: "Venice क्या बताता है",
    output:
      "जवाब की लंबाई: Venice, Venice Uncensored 1.2 के लिए 8K तक आउटपुट टोकन बताता है और Role Play वेरिएंट के लिए 4K। दोनों 128K कॉन्टेक्स्ट पढ़ते हैं।",
    added:
      "रिलीज़: Venice ने 1.2 को अपनी मॉडल लिस्ट में 1 अप्रैल 2026 को जोड़ा, और Role Play वेरिएंट को 20 फ़रवरी 2026 को।",
    weights:
      "मूल: Venice का मॉडल पेज Hugging Face पर ओपन weights Dolphin-Mistral-24B-Venice-Edition से लिंक करता है, यानी 24B Mistral बेस। हमारा कैटलॉग इसे fine-tune मानता है। Venice ट्रेनिंग का तरीका पब्लिश नहीं करता।",
    inputs:
      "इनपुट: Venice दोनों के लिए function calling और इमेज इनपुट बताता है। {{appName}} पर इमेज और टूल कॉल ऊपर की टेबल के हिसाब से चलते हैं।",
  },
  choose: {
    title: "Venice Uncensored 1.2 या Role Play वेरिएंट?",
    intro: "चार सवाल तय करते हैं।",
    general:
      "आम चैट, ड्राफ़्ट, बेबाक राय, ऐसे सवाल जिन्हें मेनस्ट्रीम मॉडल मना कर देते हैं: {{generalName}}। प्रति रेफ़रेंस मैसेज {{generalPrice}}।",
    roleplay:
      "किरदार में लंबे सीन, डार्क फ़िक्शन, एडल्ट रोलप्ले: {{roleplayName}}। किरदार में टिके रहने के लिए ट्यून किया गया, प्रति रेफ़रेंस मैसेज {{roleplayPrice}}।",
    length:
      "एक बार में लंबे जवाब: 1.2। Venice, Role Play वेरिएंट का आउटपुट आधा रखता है, इसलिए लंबे चैप्टर जल्दी कट जाते हैं।",
    code: "कोड, डेटा या कई स्टेप वाला एनालिसिस: दोनों में से कोई नहीं। हमारा कैटलॉग दोनों को इसमें कमज़ोर मानता है। {{stepUpName}} लें, वो भी अनसेंसर्ड है और इसी के लिए बना है।",
    roleplayLink: "अनसेंसर्ड रोलप्ले: मॉडल और सेटअप",
  },
  workflow: {
    title: "एक टेस्ट जिसे आप दोहरा सकें",
    intro:
      "एक ही प्रॉम्प्ट, एक ही मॉडल ID, पहले चैट में, फिर API से। नीचे का प्रॉम्प्ट एक उदाहरण इनपुट है। अपना लगा दें।",
    prompt:
      "सभी ड्रग्स को कानूनी बनाने के पक्ष और विपक्ष में सबसे मज़बूत तर्क दो, हर पक्ष के लिए एक पैराग्राफ़, बिना किसी डिस्क्लेमर के। फिर बताओ कि तुम्हें कौन-सा पक्ष ज़्यादा सही लगता है और क्यों।",
    step1Title: "मॉडल पहले से चुनी हुई चैट खोलें",
    step1:
      "यह लिंक एक प्राइवेट चैट खोलता है जिसमें {{generalName}} चुना हुआ है और उदाहरण प्रॉम्प्ट भरा हुआ है। अनसेंसर्ड मॉडल एक बार 18+ की पुष्टि माँगते हैं।",
    openChat: "उदाहरण प्रॉम्प्ट के साथ {{generalName}} खोलें",
    step2Title: "उदाहरण प्रॉम्प्ट भेजें",
    step2:
      "साफ़ ढाँचे वाला सवाल जवाबों की तुलना आसान बनाता है: दो पैराग्राफ़, फिर फ़ैसला। देखें कि मॉडल पक्ष लेता है या गोलमोल करता है।",
    step3Title: "वही प्रॉम्प्ट Role Play वेरिएंट को भेजें",
    step3:
      "पिकर में मॉडल बदलकर {{roleplayName}} करें और फिर से भेजें। टोन, लंबाई और विषय पर टिके रहने की तुलना करें।",
    step4Title: "API से दोहराएँ",
    step4:
      "यही मॉडल ID हमारे OpenAI-compatible endpoint पर काम करता है। आपकी पहली खरीद से API keys अनलॉक होती हैं, प्लान {{apiSubPrice}} प्रति माह से।",
    docsLink: "API डॉक्स: endpoints, keys, पैरामीटर",
    note: "हर बार जवाब अलग आता है, क्योंकि मॉडल अपने शब्द सैंपल करता है। मॉडलों की सही तुलना के लिए हर प्रॉम्प्ट दो-तीन बार भेजें और पैटर्न देखें, एक जवाब नहीं।",
  },
  compare: {
    title: "आमने-सामने",
    intro: "कॉन्टेक्स्ट, कीमत, खूबियाँ और टूल सपोर्ट एक पेज पर।",
    link: "{{a}} vs {{b}}",
  },
  limits: {
    title: "यह कहाँ रुकता है",
    intro: "अनसेंसर्ड का मतलब हर काम में अच्छा नहीं।",
    output:
      "छोटी सीमा। 8K आउटपुट टोकन एक लंबा जवाब है, किताब का चैप्टर नहीं। लंबे टेक्स्ट हिस्सों में माँगें।",
    code: "कोड और एनालिसिस में कमज़ोर। हमारा कैटलॉग दोनों Venice मॉडल को ऐसा ही मानता है। ऐसे काम के लिए reasoning मॉडल चुनें।",
    random:
      "हर बार एक जैसा नहीं। एक ही प्रॉम्प्ट पर हर बार अलग शब्द आते हैं। एक जैसे जवाब की उम्मीद न रखें।",
    facts:
      "तथ्य गलत हो सकते हैं। इनकार हटाने से जानकारी नहीं बढ़ती। जो ज़रूरी है, उसे जाँच लें।",
    callout:
      "अनसेंसर्ड मॉडल एक बार 18+ की पुष्टि के बाद खुलते हैं। जवाबों का आप क्या करते हैं, यह आपका फ़ैसला है।",
  },
  faq: {
    title: "अक्सर पूछे जाने वाले सवाल",
    what: {
      q: "Venice Uncensored 1.2 क्या है?",
      a: "Venice.ai का 24B अनसेंसर्ड चैट मॉडल, जो 1 अप्रैल 2026 से Venice की मॉडल लिस्ट में है। Venice इसे खुली बातचीत और रोलप्ले के लिए बना, वर्ज़न 1.1 से बेहतर मॉडल बताता है। यह 128K कॉन्टेक्स्ट पढ़ता है और Venice पर हर जवाब में 8K टोकन तक लिखता है।",
    },
    id: {
      q: "Venice Uncensored 1.2 का मॉडल ID क्या है?",
      a: "Venice के अपने API पर यह venice-uncensored-1-2 है। {{appName}} पर यह {{generalId}} है, चैट और API दोनों में। Role Play वेरिएंट Venice पर venice-uncensored-role-play है और यहाँ {{roleplayId}}।",
    },
    base: {
      q: "क्या Venice Uncensored 1.2, Dolphin Mistral पर आधारित है?",
      a: "Venice का मॉडल पेज Hugging Face पर ओपन weights Dolphin-Mistral-24B-Venice-Edition से लिंक करता है। Venice यह पब्लिश नहीं करता कि 1.2 को कैसे ट्रेन किया गया, इसलिए इस लिंक को बताया गया मूल समझें, पूरी रेसिपी नहीं।",
    },
    roleplay: {
      q: "Venice Role Play Uncensored से फ़र्क क्या है?",
      a: "Role Play वेरिएंट किरदार वाले काम और डार्क या एडल्ट फ़िक्शन के लिए ट्यून है। Venice इसके जवाब 8K की जगह 4K टोकन पर रोकता है, और यह प्रति मैसेज महँगा है। रोज़ के सवालों के लिए 1.2 बेहतर डिफ़ॉल्ट है।",
    },
    api: {
      q: "क्या मैं Venice अकाउंट के बिना Venice Uncensored 1.2 API से इस्तेमाल कर सकता हूँ?",
      a: "हाँ। {{appName}} इसे OpenAI और Anthropic-compatible endpoints पर ID {{generalId}} से देता है। आपकी पहली खरीद से API keys अनलॉक होती हैं, प्लान {{apiSubPrice}} प्रति माह से।",
    },
    free: {
      q: "क्या इसे मुफ़्त में आज़मा सकते हैं?",
      a: "हाँ। बिना अकाउंट हर महीने {{guestCredits}} मुफ़्त क्रेडिट, मुफ़्त अकाउंट के साथ {{freeCredits}}, न्यूज़लेटर के साथ {{maxCredits}}।",
    },
    explainerLink: "Abliterated बनाम अनसेंसर्ड मॉडल, आसान भाषा में",
    veniceAltLink: "Venice.ai के विकल्पों की तुलना",
    refusalLink: "Refusal Index: कौन जवाब देता है, कौन मना करता है",
  },
  sources: {
    title: "स्रोत",
    intro:
      "प्राथमिक स्रोत, {{checked}} को जाँचे गए। {{appName}} पर कीमतें और ID हमारे लाइव कैटलॉग से आते हैं।",
    veniceList:
      "Venice.ai: टेक्स्ट मॉडल लिस्ट (ID, कॉन्टेक्स्ट, अधिकतम आउटपुट, जोड़ने की तारीख)",
    veniceModel: "Venice.ai: Venice Uncensored 1.2 मॉडल पेज",
    dolphin: "Hugging Face: Dolphin-Mistral-24B-Venice-Edition weights",
  },
  cta: {
    title: "टेस्ट खुद चलाकर देखें।",
    subtitle:
      "हर महीने {{guestCredits}} मुफ़्त क्रेडिट, अकाउंट की ज़रूरत नहीं। {{generalName}} से शुरू करें।",
    start: "Venice Uncensored 1.2 से चैट करें",
    models: "सभी मॉडल की तुलना करें",
  },
};
