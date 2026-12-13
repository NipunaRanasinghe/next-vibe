import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  category: "Pagamentos",
  tags: {
    subscription: "Assinatura",
    billing: "Cobrança",
  },

  get: {
    title: "Transferir assinatura",
    titleShort: "Transferir assinatura",
    description:
      "Veja se dá para transferir sua assinatura no cartão para o novo provedor e quando começa a cobrança por lá.",
  },
  post: {
    title: "Iniciar transferência da assinatura",
    titleShort: "Transferir assinatura",
    description:
      "Abra a página de pagamento da sua assinatura no novo provedor. A assinatura antiga no cartão termina assim que você paga a nova. Sem cobrança em duplicidade.",
  },

  form: {
    fields: {
      provider: {
        label: "Forma de pagamento",
        description:
          "Cartão (Whop) ou cripto (NOWPayments). Por padrão, usamos a forma de pagamento principal.",
      },
    },
  },

  response: {
    offer: "Oferta",
    targetProvider: "Novo provedor",
    providers: "Formas de pagamento",
    nowPaymentsAcceptsCards: "Pagamentos com cartão pela NOWPayments",
    cardPaymentsBlocked: "Pagamentos com cartão bloqueados",
    cryptoMinUsd: "Valor mínimo em cripto (USD)",
    plan: "Plano",
    billingInterval: "Frequência da cobrança",
    pastDue: "Em atraso",
    deadline: "Assinatura válida até",
    billingStartAt: "Início da nova cobrança",
    firstPeriodEnd: "Fim do primeiro período no novo provedor",
    carryOver: "Aproveitamento do período já pago",
    checkoutUrl: "Link de pagamento",
    sessionId: "Sessão de pagamento",
  },

  widget: {
    badge: "Ação necessária",
    title: "Nossa IA foi livre demais para a processadora de cartões",
    description:
      "A processadora decidiu que uma IA que responde sem censura não cabe nas regras dela. Nossas respostas seguem como estão. Sua assinatura e seus créditos estão seguros.",
    deadline:
      "Dá pra fazer com calma. Sua assinatura vai até {{date}}. Transfira quando quiser até lá.",
    carryExtend:
      "A transferência cobra um mês inteiro agora, mesmo que você tenha acabado de pagar. Esse mês começa quando termina o período já pago, então sua assinatura vai até {{date}}.",
    carryExtendYear:
      "A transferência cobra um ano inteiro agora, mesmo que você tenha acabado de pagar. Esse ano começa quando termina o período já pago, então sua assinatura vai até {{date}}.",
    carryDeferred:
      "Você não paga nada hoje. O novo provedor começa a cobrar em {{date}}, quando termina o período já pago.",
    pastDue:
      "O último pagamento da renovação falhou. Transfira agora para manter sua assinatura.",
    unsupportedPlan:
      "O novo provedor ainda não aceita pagamento mensal por cartão para este plano. Escolha a cobrança anual ou pague em cripto.",
    cta: "Transferir minha assinatura",
    ctaLoading: "Abrindo página de pagamento...",
    noDoubleCharge:
      "A assinatura antiga no cartão termina assim que você paga a nova. Você nunca recebe cobrança em duplicidade.",
    checkoutReady: "A página de pagamento está pronta.",
    openCheckout: "Abrir página de pagamento",
    notEligible: "Nenhuma assinatura no cartão para transferir.",
  },

  manage: {
    cancelOld: "Cancelar assinatura antiga no cartão",
    moveFirst:
      "Para manter sua assinatura, use a opção de transferência acima. Cancelar aqui encerra a assinatura.",
  },

  enums: {
    paymentProvider: {
      nowpayments: "NowPayments",
      stripe: "Stripe",
      whop: "Whop",
    },
    carryOver: {
      extendFirstPeriod:
        "Cobrar agora e somar o tempo já pago ao primeiro período",
      deferredStart: "A cobrança começa quando termina o período já pago",
    },
    status: {
      pending: "Pagamento iniciado",
      completed: "Transferida",
      cancelFailed:
        "Transferida, mas o cancelamento da assinatura antiga falhou",
    },
    cancelMode: {
      atPeriodEnd: "No fim do período",
      immediate: "Imediatamente",
    },
    offer: {
      available: "Disponível",
      planNotSupported: "Plano incompatível",
      notEligible: "Inelegível",
    },
    notice: {
      sending: "Enviando",
      sent: "Enviado",
      failed: "Falha no envio",
    },
  },

  errors: {
    validation: {
      title: "Solicitação inválida",
      description: "Confira a solicitação e tente novamente.",
    },
    unauthorized: {
      title: "Entre na sua conta",
      description: "Entre para transferir sua assinatura.",
    },
    forbidden: {
      title: "Ação sem permissão",
      description: "Esta conta não pode transferir uma assinatura.",
    },
    notFound: {
      title: "Nenhuma assinatura no cartão",
      description:
        "Esta conta não tem uma assinatura no cartão para transferir.",
    },
    conflict: {
      title: "Nenhuma assinatura para transferir",
      description:
        "A transferência está indisponível agora ou este plano não pode ser transferido. Sua assinatura continua ativa.",
    },
    unsupportedPlan: {
      title: "Plano incompatível",
      description:
        "O novo provedor não oferece este plano com essa frequência de cobrança.",
    },
    server: {
      title: "Algo deu errado",
      description:
        "Não foi possível abrir a página de pagamento. Tente de novo em um minuto.",
    },
    network: {
      title: "Erro de rede",
      description: "O servidor não respondeu. Confira sua conexão.",
    },
    unknown: {
      title: "Erro inesperado",
      description: "Algo inesperado aconteceu. Tente novamente.",
    },
    unsavedChanges: {
      title: "Alterações não salvas",
      description: "Salve ou descarte suas alterações primeiro.",
    },
  },

  success: {
    title: "Página de pagamento pronta",
    description: "Conclua o pagamento para transferir sua assinatura.",
  },
};
