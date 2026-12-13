import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Vyžiadať overenie totožnosti",
  description: "Prístup k API podmieňte novým schválením totožnosti.",
  account: "ID účtu",
  require: "Vyžiadať overenie",
  releaseHint:
    "Vypnutím zrušíte ručné obmedzenie. Pravidlá rizika platby platia ďalej.",
  reason: "Interný dôvod",
  save: "Uložiť rozhodnutie",
  audit: "ID záznamu",
  required: "Overenie sa vyžaduje",
  released: "Ručné obmedzenie zrušené",
  errors: {
    forbidden: "Vyžaduje sa prístup správcu.",
    missing: "Účet sa nenašiel.",
    validation: "Zadajte ID účtu a dôvod.",
    failed: "Rozhodnutie sa nepodarilo uložiť.",
  },
};
