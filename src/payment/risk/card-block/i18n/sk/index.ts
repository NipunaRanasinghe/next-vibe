import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Blokovanie platieb kartou",
  description: "Zablokujte platby kartou na účte alebo zrušte blokovanie.",
  account: "ID účtu",
  block: "Zablokovať platby kartou",
  reason: "Interný dôvod",
  save: "Uložiť rozhodnutie",
  saved: "Rozhodnutie je uložené.",
  audit: "ID záznamu",
  state: "Platby kartou",
  blocked: "Zablokované",
  cleared: "Povolené",
  errors: {
    forbidden: "Vyžaduje sa prístup správcu.",
    missing: "Účet sa nenašiel.",
    validation: "Zadajte ID účtu, vyberte stav a uveďte dôvod.",
    failed: "Rozhodnutie sa nepodarilo uložiť.",
    checkoutBlocked: "Platby kartou sú na tomto účte zablokované.",
  },
};
