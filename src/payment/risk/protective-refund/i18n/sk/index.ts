import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Ochranné vrátenie platby",
  description:
    "Vráťte všetky platby účtu alebo vybrané platby. Ukončite dotknuté predplatné a odoberte zvyšné kredity z týchto nákupov.",
  account: "ID účtu",
  payments: "ID platieb",
  resume: "ID prípadu na pokračovanie",
  validation:
    "Zadajte účet, zoznam platieb alebo prípad, v ktorom chcete pokračovať.",
  confirm: "Potvrdiť vrátenie platby",
  case: "Prípad vrátenia platby",
  complete: "Vrátenie platby dokončené",
  pending: "Niektoré kroky ešte čakajú na vybavenie",
  mailSent: "E-mail zákazníkovi bol odoslaný",
  mailPending: "E-mail zákazníkovi čaká na odoslanie",
  mailUnconfirmed: "Doručenie e-mailu zákazníkovi nie je potvrdené",
  email: {
    subject: "Vrátili sme vaše platby",
    refunded:
      "Platbu kartou sa nám nepodarilo overiť, preto sme vám vrátili celých {{amount}}.",
    free: "Bezplatný plán môžete používať ďalej.",
    crypto: "Zaplatiť kryptomenou",
    reply:
      "Ak to bola vaša karta, odpovedzte na tento e-mail a prípad preveríme.",
  },
};
