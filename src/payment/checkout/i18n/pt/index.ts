import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  guardianConsent:
    "Se você tem menos de 18 anos, precisa do consentimento de um dos pais ou do responsável legal para fazer compras e contratar assinaturas.",
  // Main checkout titles and descriptions
  title: "Iniciar pagamento da assinatura",
  titleShort: "Pagamento",
  description: "Cria uma sessão de pagamento no Stripe para uma assinatura",
  category: "Assinatura",

  // Tags
  tags: {
    subscription: "assinatura",
    checkout: "pagamento",
    stripe: "stripe",
  },

  // Form configuration
  form: {
    title: "Configuração do pagamento",
    description: "Define os parâmetros da sessão de pagamento",
    fields: {
      planId: {
        label: "Plano de assinatura",
        description: "Selecione o plano de assinatura",
        placeholder: "Escolha um plano",
      },
      billingInterval: {
        label: "Frequência de cobrança",
        description: "Selecione a frequência de cobrança",
        placeholder: "Escolha a frequência de cobrança",
      },
      provider: {
        label: "Provedor de pagamento",
        description: "Escolha como você quer pagar",
        placeholder: "Selecione o provedor de pagamento",
      },
      metadata: {
        label: "Metadados",
        description: "Metadados adicionais da sessão de pagamento",
        placeholder: "Informe os metadados em JSON",
      },
    },
  },

  // Response fields
  response: {
    success: "Sessão de pagamento criada",
    sessionId: "ID da sessão do Stripe",
    checkoutUrl: "URL de pagamento",
    message: "Mensagem de status",
  },

  // Error types
  errors: {
    validation: {
      title: "Erro de validação",
      description: "Parâmetros da solicitação inválidos",
    },
    network: {
      title: "Erro de rede",
      description: "Falha na conexão de rede",
    },
    unauthorized: {
      title: "Não autorizado",
      description: "Autenticação obrigatória",
    },
    forbidden: {
      title: "Acesso negado",
      description: "Acesso negado",
    },
    notFound: {
      title: "Não encontrado",
      description: "Recurso não encontrado",
    },
    serverError: {
      title: "Erro no servidor",
      description: "Ocorreu um erro interno no servidor",
    },
    unknown: {
      title: "Erro desconhecido",
      description: "Ocorreu um erro desconhecido",
    },
    unsavedChanges: {
      title: "Alterações não salvas",
      description: "Você tem alterações não salvas",
    },
    conflict: {
      title: "Conflito",
      description: "Houve um conflito de dados",
    },
  },

  // Success types
  success: {
    title: "Sucesso",
    description: "Sessão de pagamento criada",
  },

  // POST endpoint specific translations
  post: {
    title: "Criar sessão de pagamento",
    description: "Cria uma sessão de pagamento para uma assinatura",
    form: {
      title: "Configuração da sessão de pagamento",
      description: "Define os parâmetros da sessão de pagamento",
    },
    response: {
      title: "Resposta do pagamento",
      description: "Dados retornados pela sessão de pagamento",
    },
    errors: {
      alreadySubscribed: {
        detail: "Você já tem uma assinatura ativa (usuário {{userId}})",
        title: "Assinatura já ativa",
        description: "Você já tem uma assinatura ativa",
      },
      validation: {
        title: "Erro de validação",
        description: "Parâmetros de pagamento inválidos",
        reason: {
          yearlyNotAvailable:
            "A cobrança anual só está disponível no plano {{plan}}. Escolha a cobrança mensal.",
        },
      },
      network: {
        title: "Erro de rede",
        description: "Falha na conexão de rede",
      },
      unauthorized: {
        title: "Não autorizado",
        description: "Autenticação obrigatória",
      },
      forbidden: {
        title: "Acesso negado",
        description: "Acesso negado",
      },
      notFound: {
        detail: "Nenhuma conta encontrada para o usuário {{userId}}",
        title: "Não encontrado",
        description: "Sessão de pagamento não encontrada",
      },
      server: {
        detail: "Não foi possível iniciar o pagamento: {{error}}",
        title: "Erro no servidor",
        description: "Ocorreu um erro interno no servidor",
      },
      unknown: {
        title: "Erro desconhecido",
        description: "Ocorreu um erro desconhecido",
      },
      unsavedChanges: {
        title: "Alterações não salvas",
        description: "Você tem alterações não salvas",
      },
      conflict: {
        title: "Conflito",
        description: "Houve um conflito de dados",
      },
    },
    success: {
      title: "Sucesso",
      description: "Sessão de pagamento criada",
    },
  },

  // General error message
  error: "Ocorreu um erro durante o pagamento",
  errorDetail: "Falha no pagamento: {{error}}",

  // Subscription plan labels
  plans: {
    starter: {
      title: "Starter",
    },
    plus: {
      title: "Plus",
    },
    pro: {
      title: "Pro",
    },
    ultra: {
      title: "Ultra",
    },
  },

  enums: {
    paymentProvider: {
      stripe: "Stripe",
      nowpayments: "NowPayments",
      whop: "Whop",
    },
  },

  // Billing interval labels
  billing: {
    monthly: "Mensal",
    yearly: "Anual",
  },
  availability: {
    whopCardLabel: "Cartão",
    whopCardDescription:
      "Visa, Mastercard e outros. Pagamento seguro pelo Whop.",
    cardPaused:
      "O pagamento com cartão está pausado. Você pode pagar com criptomoedas agora.",
    cardPausedError:
      "O pagamento com cartão está pausado. Para concluir, escolha criptomoedas.",
    cardBlocked:
      "Os pagamentos com cartão estão desativados nesta conta para proteger contra fraudes com cartões roubados. Você ainda pode pagar com criptomoedas.",
    cardBlockedNoCrypto:
      "Os pagamentos com cartão estão desativados nesta conta para proteger contra fraudes com cartões roubados.",
    cardBlockedAppeal: "Contestar esta decisão",
    nowpaymentsCardLabel: "Cartão ou criptomoedas (NOWPayments)",
    nowpaymentsCardDescription:
      "Visa, Mastercard, Apple Pay, Google Pay ou criptomoedas como Bitcoin e Ethereum",
    cryptoAmountBelowMinimum:
      "O valor está abaixo do mínimo para pagar com criptomoedas. Adicione um pacote ou escolha um plano de valor maior.",
    providerFailedError:
      "O pagamento com cartão está indisponível agora. Tente de novo em um minuto ou pague com criptomoedas.",
  },
  retry: {
    failedTitle: "Seu pagamento não foi aprovado",
    pendingTitle: "Falta concluir o pagamento",
    nothingCharged: "Nenhum valor foi cobrado.",
    pendingBody: "Continue de onde parou ou escolha outra forma de pagamento.",
    reason: {
      funds: "Seu banco informou que o cartão não tem saldo suficiente.",
      bankDeclined: "Seu banco recusou o pagamento.",
      notAllowed:
        "Seu cartão bloqueou esse tipo de compra. Confira no app do banco se ele permite compras online ou internacionais.",
      security:
        "Seu banco bloqueou a compra por segurança. Aprove pelo app do banco ou use outro cartão.",
      cardDetails:
        "Não foi possível validar os dados do cartão. Confira o número, a validade e o CVC.",
      other: "O pagamento foi recusado.",
    },
    retryCard: "Tentar de novo com cartão",
    retryCardHint: "Você pode usar outro cartão na mesma página.",
    payCrypto: "Pagar com criptomoedas",
    payCryptoHint:
      "Bitcoin, USDT, Ethereum e mais de 100 moedas. Sem passar pelo banco.",
    localMethods:
      "O cartão continua falhando? Onde o Whop oferece meios de pagamento locais, você pode comprar pacotes na mesma página com M-Pesa, UPI, PIX ou GCash.",
    planMethods:
      "Como os planos se renovam a cada período, você precisa pagar com cartão ou criptomoedas.",
    seePlans: "Ver planos",
    seePacks: "Comprar créditos",
    dismiss: "Agora não",
    opening: "Abrindo a página de pagamento",
  },
};
