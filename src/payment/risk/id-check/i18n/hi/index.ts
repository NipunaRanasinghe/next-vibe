import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "पहचान की पुष्टि ज़रूरी करें",
  description: "API इस्तेमाल करने के लिए पहचान की नई पुष्टि माँगें।",
  account: "खाता आईडी",
  require: "पहचान की पुष्टि माँगें",
  releaseHint: "मैन्युअल रोक हटाने के लिए इसे बंद करें। भुगतान जोखिम के नियम लागू रहेंगे।",
  reason: "आंतरिक वजह",
  save: "फ़ैसला सहेजें",
  audit: "ऑडिट आईडी",
  required: "पहचान की पुष्टि ज़रूरी है",
  released: "मैन्युअल रोक हट गई",
  errors: {
    forbidden: "व्यवस्थापक की अनुमति चाहिए।",
    missing: "खाता नहीं मिला।",
    validation: "खाता आईडी और वजह दर्ज करें।",
    failed: "फ़ैसला सहेजा नहीं जा सका।",
  },
};
