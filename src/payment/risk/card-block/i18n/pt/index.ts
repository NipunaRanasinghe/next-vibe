import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Bloqueio de pagamentos com cartão",
  description:
    "Bloqueie ou volte a permitir pagamentos com cartão em uma conta.",
  account: "ID da conta",
  block: "Bloquear pagamentos com cartão",
  reason: "Motivo interno",
  save: "Salvar decisão",
  saved: "Decisão salva.",
  audit: "ID do registro",
  state: "Pagamentos com cartão",
  blocked: "Bloqueados",
  cleared: "Permitidos",
  errors: {
    forbidden: "É preciso ter acesso de administrador.",
    missing: "Conta não encontrada.",
    validation:
      "Informe o ID da conta, selecione a situação e indique o motivo.",
    failed: "Não foi possível salvar a decisão.",
    checkoutBlocked: "Os pagamentos com cartão estão bloqueados nesta conta.",
  },
};
