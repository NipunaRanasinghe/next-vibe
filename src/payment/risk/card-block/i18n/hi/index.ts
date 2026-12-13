import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "कार्ड भुगतान पर रोक",
  description: "किसी खाते पर कार्ड भुगतान रोकें या फिर से चालू करें।",
  account: "खाते की आईडी",
  block: "कार्ड भुगतान रोकें",
  reason: "आंतरिक इस्तेमाल के लिए कारण",
  save: "फ़ैसला सहेजें",
  saved: "कार्ड भुगतान का फ़ैसला सहेज लिया गया।",
  audit: "रिकॉर्ड की आईडी",
  state: "कार्ड भुगतान",
  blocked: "बंद",
  cleared: "चालू",
  errors: {
    forbidden: "एडमिन की अनुमति चाहिए।",
    missing: "खाता नहीं मिला।",
    validation: "खाते की आईडी डालें, भुगतान की स्थिति चुनें और कारण लिखें।",
    failed: "कार्ड भुगतान का फ़ैसला सहेजा नहीं जा सका।",
    checkoutBlocked: "इस खाते से कार्ड भुगतान बंद है।",
  },
};
