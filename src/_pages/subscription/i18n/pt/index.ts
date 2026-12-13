import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  buyHeading: "Planos e pacotes de créditos",
  subscription: {
    title: "Créditos e assinatura",
    description: "Gerencie seus créditos e sua assinatura mensal",
    backToChat: "Voltar ao chat",
    billingInterval: "Período de cobrança",
    currentPeriodStart: "Início do período atual",
    nextBillingDate: "Próxima cobrança",
    endsOn: "Assinatura termina em",
    canceledOn: "Cancelada em",
    endedOn: "Terminou em",
    cancellation: {
      title: "Cancelamento agendado",
      description:
        "Sua assinatura termina em {{date}}. Até lá, você mantém o acesso.",
    },
    canceled: {
      title: "Assinatura cancelada",
      description:
        "Sua assinatura foi cancelada. Assine de novo quando quiser para voltar a receber créditos mensais.",
    },
    manage: {
      stripe: {
        button: "Gerenciar assinatura",
      },
      nowpayments: {
        button: "Ver detalhes da assinatura",
        info: "Sua assinatura é gerenciada por e-mail. Confira na sua caixa de entrada os links de pagamento e os detalhes enviados pela NOWPayments.",
      },
      portal: {
        error: "Não deu para abrir o portal de cobrança. Tente de novo.",
      },
    },
    balance: {
      title: "Saldo de créditos",
      description:
        "Seus créditos disponíveis para conversar com {{modelCount}} modelos de IA",
      credit: "{{count}} crédito",
      credits: "{{count}} créditos",
      nextExpiration: "Próximo vencimento",
      expiring: {
        title: "Créditos da assinatura",
        description: "Do seu plano mensal",
      },
      permanent: {
        title: "Créditos permanentes",
        description: "Créditos comprados em pacotes nunca vencem",
      },
      free: {
        title: "Créditos grátis por mês",
        description:
          "Sem conta: {{guest}} créditos grátis/mês. Conta gratuita: {{signedIn}}/mês. Conta + newsletter: {{max}}/mês.",
      },
      earned: {
        title: "Créditos ganhos",
        description: "Ganhe convidando amigos →",
      },
    },
    overview: {
      howItWorks: {
        title: "Como os créditos funcionam",
        description:
          "Uma moeda para todos os modelos. Escolha um plano, recarregue ou comece grátis.",
        expiring: {
          title: "Planos mensais",
          description:
            "Planos de {{minPrice}} a {{maxPrice}} por mês, até {{maxCredits}} créditos. Todos os {{modelCount}} modelos.",
        },
        permanent: {
          title: "Pacotes de créditos",
          description:
            "Recarregue qualquer plano: {{packPrice}} por {{packCredits}} créditos. Compre quantos precisar. Nunca vencem.",
        },
        free: {
          title: "Créditos grátis",
          description:
            "Sem conta: {{guest}}/mês. Conta gratuita: {{signedIn}}/mês. Conta + newsletter: {{max}}/mês. Sem cartão.",
        },
      },
      plans: {
        title: "Planos de assinatura",
        chooseLink: "Comparar e escolher plano",
        perMonth: "{{price}} / mês",
        creditsPerMonth: "{{credits}} créditos / mês",
        perYear: "ou {{price}} / ano",
      },
      costs: {
        title: "Quanto custa cada coisa",
        description:
          "Tarifas ao vivo por modelo geradas do catálogo (já incluem nossa margem de {{markupRange}}% sobre o custo financiado do provedor conforme a rota). Modelos do OpenRouter cobram o custo real mais a margem da rota. Clique em qualquer modelo para ver tarifas por token.",
        models: {
          title: "Modelos de IA (por mensagem)",
          gpt4: "GPT-4",
          claude: "Claude Sonnet",
          gpt35: "GPT-3.5",
          llama: "Llama 3",
          cost: "{{count}} créditos",
          showLegacy: "Mostrar modelos antigos",
          hideLegacy: "Ocultar modelos antigos",
          free: "Grátis",
          approxCost: "~créditos",
          legacyBadge: "Antigo",
          types: {
            text: "Chat",
            tts: "Texto para voz",
            stt: "Voz para texto",
            image: "Geração de imagens",
            audio: "Geração de música",
            video: "Geração de vídeos",
          },
        },
        features: {
          title: "Recursos",
          braveSearchLabel: "Busca Brave (por busca)",
          mojeekSearchLabel: "Busca Mojeek (por busca)",
          yepSearchLabel: "Busca Yep (por busca)",
          kagiSearchLabel: "Busca Kagi (por busca)",
          fetchUrlLabel: "Site como texto (por leitura)",
          costFormat: "{{value}} {{unit}}",
          creditsUnit: "créditos",
        },
      },
      cta: {
        title: "Todos os modelos, uma assinatura.",
        description:
          "Créditos mensais para todos os {{modelCount}} modelos. Recarregue com pacotes quando quiser.",
        button: "Assinar",
      },
    },
    buy: {
      signInRequired: {
        title: "Entre para continuar",
        description:
          "Entre ou crie uma conta para comprar créditos ou assinar.",
      },
      provider: {
        stripe: {
          description: "Cartão de crédito ou débito",
        },
        nowpayments: {
          description: "Criptomoedas",
        },
        cryptoMinimumPacks:
          "Pagamentos em cripto exigem no mínimo {{minPacks}} pacotes de créditos ({{minValue}}) por causa do valor mínimo por transação.",
      },
      subscription: {
        badge: "Melhor custo",
        title: "Assinatura mensal",
        description:
          "{{subPrice}}/mês: {{subCredits}} créditos por mês com todos os {{modelCount}} modelos de IA",
        perMonth: "/mês",
        perYear: "/ano",
        yearlyEquivalent: "Só {{monthlyPrice}}/mês no plano anual",
        features: {
          credits: "{{count}} créditos por mês",
          expiry: "Acesso a todos os {{modelCount}} modelos de IA",
          bestFor: "Ideal para quem usa IA com frequência",
        },
        button: "Assinar agora",
        buttonAlreadySubscribed: "Você já assina",
      },
      pack: {
        title: "Pacotes extras de créditos",
        description: "Recarregue seu plano. Os créditos nunca vencem.",
        badge: "Recarga",
        perPack: "/pacote",
        quantity: "Quantidade",
        total: "{{count}} créditos",
        features: {
          credits: "{{count}} créditos por pacote",
          permanent: "Nunca vence",
          expiry: "Nunca vence",
          bestFor: "Ideal para quem usa muito e precisa de mais",
        },
        button: {
          submit: "Comprar pacote",
        },
        totalPrice: "Total: {{price}}",
        pack: "Pacote",
        packs: "Pacotes",
      },
    },
    history: {
      title: "Histórico de transações",
      description: "Suas transações de créditos mais recentes",
      empty: {
        title: "Nenhuma transação ainda",
        description: "Seu histórico de créditos aparece aqui",
      },
      balance: "Saldo: {{count}}",
      loadMore: "Carregar mais",
      types: {
        purchase: "Compra",
        subscription: "Assinatura",
        usage: "Uso",
        expiry: "Vencimento",
        free_tier: "Plano grátis",
        monthly_reset: "Renovação mensal",
        free_grant: "Créditos de cortesia",
        free_reset: "Renovação grátis",
        refund: "Reembolso",
        transfer: "Transferência",
        other_devices: "Gastos em outros dispositivos",
        referral_earning: "Ganho por indicação",
        referral_payout: "Saque de indicação",
      },
    },
    tabs: {
      overview: "Visão geral",
      buy: "Comprar créditos",
      adminBuy: "Gerenciar créditos",
      billing: "Cobrança",
      history: "Histórico",
      plans: "Planos",
      remote: "Sincronização na nuvem",
    },
    admin: {
      title: "Créditos e limites",
      description:
        "Gerencie a distribuição de créditos e os limites de uso desta instância",
      allocate: {
        title: "Distribuir créditos",
        description:
          "Adicione créditos a qualquer conta. Os créditos funcionam como teto de gastos e definem quanto uso de IA é permitido. Em instâncias auto-hospedadas, defina aqui o orçamento que você quer liberar.",
        howItWorks: {
          title: "Como funcionam os limites de créditos",
          freePool: {
            title: "Cota grátis (compartilhada)",
            description:
              "Todos os usuários dividem uma cota de créditos grátis que se renova todo mês. Defina o tamanho da cota nas configurações de ambiente.",
          },
          bonus: {
            title: "Créditos bônus (por usuário)",
            description:
              "Créditos bônus são permanentes. Nunca vencem e se somam aos créditos da cota grátis. Use-os para dar mais capacidade a usuários específicos.",
          },
          apiKeys: {
            title: "Remover todos os limites",
            description:
              "Configure suas próprias chaves de API de LLM nas configurações para dispensar os créditos. Cada usuário também pode usar a própria chave de API.",
          },
        },
      },
    },
    payment: {
      success: {
        title: "Pagamento aprovado",
        subscription:
          "Sua assinatura foi ativada! Seus créditos ficam disponíveis em instantes.",
        credits:
          "Compra do pacote de créditos concluída! Seus créditos ficam disponíveis em instantes.",
      },
      canceled: {
        title: "Pagamento cancelado",
        subscription:
          "O pagamento da assinatura foi cancelado. Tente de novo quando quiser.",
        credits:
          "A compra do pacote de créditos foi cancelada. Tente de novo quando quiser.",
      },
    },
  },
  meta: {
    category: "Preços",
    imageAlt: "Preços do {{appName}}: créditos para todos os modelos de IA",
    keywords:
      "preço chat de IA, preço IA sem censura, IA paga por mensagem, créditos de IA, {{appName}}",
    overview: {
      title: "Preços da IA sem censura: créditos e planos | {{appName}}",
      description:
        "Até {{freeCredits}} créditos grátis por mês, sem cartão. Planos a partir de {{subPrice}} ({{subCredits}} a {{maxCredits}} créditos) para {{modelCount}} modelos de IA sem censura e populares.",
    },
    buyCredits: {
      title: "Planos e pacotes de créditos | {{appName}}",
      description:
        "Planos a partir de {{subPrice}} por {{subCredits}} créditos ao mês, até {{maxCredits}}. Pacotes recarregam qualquer plano e nunca vencem. Cartão ou cripto. {{modelCount}} modelos.",
    },
    history: {
      title: "Histórico de créditos | {{appName}}",
      description:
        "Cada crédito que entra e sai: compras, créditos mensais, ganhos por indicação e quanto custou cada chat. Tudo em um só lugar, em ordem.",
    },
  },
  payment: {
    success: {
      title: "Pagamento aprovado",
      subscription:
        "Sua assinatura mensal está ativa! Agora você recebe {{subCredits}} créditos por mês com todos os {{modelCount}} modelos.",
      credits:
        "Compra do pacote de créditos concluída! Os créditos nunca vencem.",
    },
    canceled: {
      title: "Pagamento cancelado",
      subscription:
        "O pagamento da assinatura foi cancelado. Tente de novo quando quiser.",
      credits:
        "A compra do pacote de créditos foi cancelada. Tente de novo quando quiser.",
    },
  },
};
