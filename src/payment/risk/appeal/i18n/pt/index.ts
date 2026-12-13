import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Contestações de reembolsos por segurança",
  customer: {
    title: "Contestações de reembolsos",
    description:
      "Veja quais pagamentos foram reembolsados por segurança e acompanhe suas contestações.",
    appeal: "Contestar este reembolso",
    decidedOn: "Decisão registrada em {{date}}",
    identity: "Gerenciar a verificação de identidade para a API",
  },
  submit: {
    title: "Contestar um reembolso",
    description:
      "Conte o que aconteceu. Deixe de fora números de cartão e documentos de identidade.",
    message: "O que aconteceu?",
    send: "Enviar contestação",
    done: "Recebemos sua contestação.",
  },
  review: {
    title: "Contestações de reembolsos por segurança",
    description:
      "Analise as contestações de clientes sobre pagamentos reembolsados por segurança.",
    allStatuses: "Todos os status",
    clearFilters: "Limpar filtros",
    empty: "Nenhuma contestação corresponde a esses filtros.",
    customer: "ID da conta",
    identity: "Verificação de identidade para a API",
    noIdentity: "Sem verificação registrada",
    submittedAt: "Recebimento da contestação",
    decidedAt: "Data da decisão",
    reviewer: "ID de quem analisou",
    deletedReviewer: "Conta excluída",
    decide: "Decidir sobre a contestação",
    decideDescription: "Registre o resultado da análise e o motivo da decisão.",
    note: "Nota interna",
    noteHint:
      "Resuma as evidências que embasam a decisão. A nota fica restrita à equipe.",
    save: "Registrar decisão",
    saved: "Decisão registrada.",
  },
  fields: {
    transaction: "ID do pagamento",
    status: "Status",
    page: "Página",
    more: "Mais resultados",
    appealId: "ID da contestação",
    decision: "Decisão",
  },
  status: {
    pending: "Aguardando análise",
    approved: "Aceita",
    rejected: "Recusada",
  },
  decision: {
    approve: "Aceitar contestação",
    reject: "Recusar contestação",
  },
  paging: {
    previous: "Página anterior",
    next: "Próxima página",
  },
  errors: {
    validation: "Confira os campos e tente de novo.",
    network: "A conexão caiu. Tente de novo.",
    unauthorized: "Entre na sua conta para continuar.",
    forbidden:
      "Você precisa de acesso de administrador para analisar contestações.",
    notFound: "Não encontramos esta contestação.",
    ineligible: "Este pagamento não permite contestar o reembolso.",
    selfReview: "Outro administrador precisa analisar sua contestação.",
    conflict: "Já existe uma decisão registrada para esta contestação.",
    server: "Não conseguimos concluir a solicitação. Tente de novo.",
    unsaved: "Você tem alterações que ainda não foram salvas.",
  },
};
