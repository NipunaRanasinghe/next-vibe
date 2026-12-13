import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Exigir verificação de identidade",
  description: "Exija uma nova aprovação de identidade para acessar a API.",
  account: "ID da conta",
  require: "Exigir verificação",
  releaseHint:
    "Desative para remover o bloqueio manual. As regras de risco de pagamento continuam valendo.",
  reason: "Motivo interno",
  save: "Salvar decisão",
  audit: "ID da auditoria",
  required: "Verificação obrigatória",
  released: "Bloqueio manual removido",
  errors: {
    forbidden: "É preciso ter acesso de administrador.",
    missing: "Conta não encontrada.",
    validation: "Informe a conta e o motivo.",
    failed: "Não foi possível salvar a decisão.",
  },
};
