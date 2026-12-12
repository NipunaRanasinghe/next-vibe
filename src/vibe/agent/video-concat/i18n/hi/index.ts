import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    video: "वीडियो",
    concat: "जोड़ना",
    ai: "AI",
  },
  post: {
    title: "वीडियो क्लिप जोड़ें",
    titleShort: "वीडियो जोड़ें",
    dynamicTitle: "{{count}} क्लिप जोड़ें",
    description:
      "1 से 20 वीडियो क्लिप को दिए गए क्रम में एक MP4 फ़ाइल में जोड़ता है। कई बनाए गए सीन से एक वीडियो तैयार करने के लिए इस्तेमाल करें। videoUrls दें: यहाँ बनी या इसी यूज़र की अपलोड की गई क्लिप के सटीक videoUrl (दूसरों की फ़ाइलें और बाहरी लिंक नहीं चलते)। एक जैसे कोडेक और साइज़ वाली क्लिप बिना क्वालिटी खोए जुड़ती हैं; अलग-अलग क्लिप पहली क्लिप के साइज़ पर H.264 + AAC में दोबारा एन्कोड होती हैं, तस्वीर खींचने की जगह काली पट्टियाँ लगती हैं। कुल मिलाकर ज़्यादा से ज़्यादा 30 मिनट। मुफ़्त। videoUrl, durationSeconds, clipCount और reencoded लौटाता है।",
    videoUrls: {
      label: "चलाने के क्रम में क्लिप",
      description:
        "हर लाइन में एक वीडियो लिंक, पहली क्लिप सबसे ऊपर। सिर्फ़ आपकी क्लिप: आपकी चैट या स्टूडियो में बनी या अपलोड की गई फ़ाइलें।",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "वीडियो दोबारा एन्कोड करें",
      description:
        "नए टाइमस्टैम्प के साथ H.264 MP4 बनाएँ। एक ही क्लिप देने पर उसे हमेशा दोबारा एन्कोड किया जाता है।",
    },
    crf: {
      label: "वीडियो की क्वालिटी (CRF)",
      description:
        "वैकल्पिक। 0 पर मूल क्वालिटी बनी रहती है, 51 पर क्वालिटी सबसे कम होती है। डिफ़ॉल्ट 23 है। कोई मान देने पर वीडियो दोबारा एन्कोड होगा।",
    },
    backButton: {
      label: "वापस",
    },
    submitButton: {
      label: "क्लिप जोड़ें",
      loadingText: "जोड़ रहे हैं...",
    },
    response: {
      videoUrl: "जुड़ी हुई फ़ाइल",
      durationSeconds: "सेकंड में लंबाई",
      clipCount: "जोड़ी गई क्लिप",
      reencoded: "दोबारा एन्कोड हुआ",
    },
    errors: {
      validation_failed: {
        title: "क्लिप जाँचें",
        description: "1 से 20 क्लिप लिंक दें।",
      },
      network_error: {
        title: "नेटवर्क एरर",
        description: "सर्वर तक नहीं पहुँच पाए।",
      },
      unauthorized: {
        title: "साइन इन ज़रूरी है",
        description: "वीडियो क्लिप जोड़ने के लिए साइन इन करें।",
      },
      forbidden: {
        title: "अनुमति नहीं",
        description: "आपको इस टूल को इस्तेमाल करने की अनुमति नहीं है।",
      },
      not_found: {
        title: "क्लिप नहीं मिली",
        description: "कोई क्लिप मौजूद नहीं है या आपकी नहीं है।",
      },
      server_error: {
        title: "सर्वर एरर",
        description: "क्लिप जोड़ते समय कुछ गड़बड़ हो गई।",
      },
      unknown_error: {
        title: "अनजान एरर",
        description: "क्लिप नहीं जुड़ पाईं।",
      },
      unsaved_changes: {
        title: "बिना सेव किए बदलाव",
        description: "पहले अपने बदलाव सेव करें।",
      },
      conflict: {
        title: "टकराव",
        description: "किसी दूसरी रिक्वेस्ट ने इसे उसी समय बदल दिया।",
      },
      clipUnavailable:
        "क्लिप {{position}} नहीं खुली। यहाँ बनाई या अपलोड की गई क्लिप का सटीक videoUrl इस्तेमाल करें।",
      notVideo:
        "क्लिप {{position}} ऐसी वीडियो फ़ाइल नहीं है जिसे यह टूल पढ़ सके। MP4 क्लिप इस्तेमाल करें।",
      tooLong: "जुड़ा हुआ वीडियो {{minutes}} मिनट का होगा। सीमा {{limit}} मिनट है।",
      tooLarge: "क्लिप मिलाकर {{limit}} MB से बड़ी हैं। एक बार में कम क्लिप जोड़ें।",
      ffmpegMissing: "इस सर्वर पर वीडियो जोड़ना अभी सेट नहीं है (ffmpeg नहीं है)।",
      joinFailed: "क्लिप नहीं जुड़ पाईं। फिर से कोशिश करें या कम क्लिप जोड़ें।",
      storeFailed: "जुड़ा हुआ वीडियो सेव नहीं हो पाया। फिर से कोशिश करें।",
    },
    success: {
      title: "वीडियो जुड़ गया",
      description: "आपकी क्लिप अब एक वीडियो हैं।",
    },
  },
  widget: {
    clips: "{{count}} क्लिप",
    duration: "{{minutes}}:{{seconds}}",
    free: "मुफ़्त",
    download: "डाउनलोड करें",
    joining: "आपकी क्लिप जोड़ रहे हैं...",
    copied: "बिना दोबारा एन्कोड किए जोड़ा गया",
    reencoded: "H.264 + AAC में दोबारा एन्कोड हुआ",
  },
};
