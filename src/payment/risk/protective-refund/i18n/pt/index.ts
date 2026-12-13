import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Reembolso de proteção",
  description:
    "Reembolse os pagamentos da conta ou os selecionados. Encerre as assinaturas afetadas e retire os créditos restantes dessas compras.",
  account: "ID da conta",
  payments: "IDs dos pagamentos",
  resume: "ID do caso a retomar",
  validation:
    "Informe uma conta, uma lista de pagamentos ou um caso para retomar.",
  confirm: "Confirmar reembolso",
  case: "Caso de reembolso",
  complete: "Reembolso concluído",
  pending: "Algumas ações ainda estão pendentes",
  mailSent: "E-mail ao cliente enviado",
  mailPending: "E-mail ao cliente pendente",
  mailUnconfirmed: "Entrega do e-mail ao cliente não confirmada",
  email: {
    subject: "Reembolsamos seus pagamentos",
    refunded:
      "Não conseguimos verificar o pagamento com cartão. Por isso, devolvemos {{amount}} na íntegra.",
    free: "Você pode continuar usando o plano gratuito.",
    crypto: "Pagar com cripto",
    reply:
      "Se o cartão era seu, responda a este e-mail e vamos analisar o caso.",
  },
};
