import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    supportTickets: "Chamados de suporte",
    bugReports: "Relatos de erro",
    featureRequests: "Sugestões de recurso",
    supportQueue: "Fila de suporte",
  },

  enums: {
    assignee: {
      me: "Atribuídos a mim",
      unassigned: "Sem responsável",
    },
    category: {
      bug: "Erro",
      featureRequest: "Sugestão de recurso",
      question: "Dúvida",
      billing: "Cobrança",
      other: "Outro",
    },
    author: {
      user: "Cliente",
      support: "Suporte",
      note: "Nota interna",
    },
    replyKind: {
      reply: "Resposta ao cliente",
      note: "Nota interna",
      userEmail: "E-mail do cliente",
    },
  },

  /** Contact status values, labelled in this scope too. */
  status: {
    new: "Aberto",
    inProgress: "Em andamento",
    waitingForUser: "Aguardando o cliente",
    resolved: "Resolvido",
    closed: "Encerrado",
  },
  /** Contact priority values, labelled in this scope too. */
  priority: {
    low: "Baixa",
    medium: "Média",
    high: "Alta",
    urgent: "Urgente",
  },
  /** Contact form subjects, labelled in this scope too. */
  subject: {
    helpSupport: "Ajuda e suporte",
    generalInquiry: "Dúvida geral",
    technicalSupport: "Suporte técnico",
    accountQuestion: "Dúvida sobre a conta",
    billingQuestion: "Dúvida sobre cobrança",
    salesInquiry: "Contato comercial",
    featureRequest: "Sugestão de recurso",
    bugReport: "Relato de erro",
    feedback: "Comentários",
    complaint: "Reclamação",
    partnership: "Parceria",
    other: "Outro",
  },

  fields: {
    assignee: "Responsável",
    supportAgents: "Equipe de suporte",
    accessToken: {
      label: "Token de acesso",
      description:
        "Vem do link do chamado num e-mail do suporte. Abre só este chamado, sem login.",
    },
    id: "ID",
    ticketId: {
      label: "Chamado",
      description: "Referência do chamado, como T-42, ou o ID do chamado.",
      placeholder: "T-42",
    },
    ticketRef: "Chamado",
    ticketUrl: "Link do chamado",
    title: "Título",
    category: "Categoria",
    status: "Status",
    priority: "Prioridade",
    subject: "Assunto do formulário de contato",
    messageCount: "Mensagens",
    lastMessagePreview: "Última mensagem",
    lastMessageAuthor: "Última de",
    lastActivityAt: "Última atividade",
    createdAt: "Aberto em",
    authorType: "De",
    authorName: "Nome",
    body: "Mensagem",
    emailDelivered: "E-mail entregue",
    sourceMailbox: "Caixa de e-mail",
    requesterName: "Cliente",
    requesterEmail: "E-mail",
    isGuest: "Visitante",
    waitingOnSupport: "Precisa de resposta",
    userId: "ID do usuário",
    leadId: "ID do lead",
    locale: "Idioma",
    page: "Enviado da página",
  },

  list: {
    title: "Meus chamados de suporte",
    titleShort: "Chamados de suporte",
    description:
      "Seus relatos de erro, sugestões de recurso e dúvidas para o suporte, com status e a última resposta. Confira as respostas aqui, sem precisar caçar no e-mail.",
    openCount: "Chamados abertos",
    status: {
      label: "Status",
      description: "Mostra só os chamados com estes status.",
      placeholder: "Todos os status",
    },
    success: {
      title: "Chamados carregados",
      description: "Seus chamados de suporte estão atualizados.",
    },
  },

  detail: {
    title: "Chamado de suporte",
    titleShort: "Chamado",
    description:
      "Um dos seus chamados com a conversa completa: suas mensagens e cada resposta do suporte.",
    success: {
      title: "Chamado carregado",
      description: "A conversa completa está aqui.",
    },
  },

  reply: {
    title: "Responder a um chamado de suporte",
    titleShort: "Responder",
    description:
      "Adicione uma mensagem a um dos seus chamados. Se ele estiver resolvido ou encerrado, ele é reaberto e o suporte recebe sua mensagem.",
    message: {
      label: "Mensagem",
      description: "O que você quer dizer ao suporte.",
      placeholder: "Escreva sua resposta…",
    },
    response: {
      success:
        "Sua mensagem está no chamado {{ticketRef}}. O suporte já recebeu.",
    },
    success: {
      title: "Mensagem enviada",
      description: "O suporte recebeu sua mensagem.",
    },
  },

  resolve: {
    title: "Marcar chamado de suporte como resolvido",
    titleShort: "Marcar como resolvido",
    description:
      "Confirme que um dos seus chamados de suporte foi resolvido. Ele passa para resolvido; uma nova mensagem reabre o chamado.",
    response: {
      success:
        "O chamado {{ticketRef}} está resolvido. Escreva nele quando quiser para reabrir.",
    },
    success: {
      title: "Chamado resolvido",
      description:
        "Que bom que funcionou. O chamado foi encerrado como resolvido.",
    },
  },

  autoResolve: {
    title: "Resolver automaticamente chamados sem resposta",
    titleShort: "Resolver chamados automaticamente",
    description:
      "Marca como resolvidos os chamados que aguardam o cliente há 7 dias sem resposta. Se o cliente escrever depois, o chamado é reaberto. Roda todo dia.",
    dryRun: {
      label: "Simulação",
      description: "Só conta os chamados pendentes, sem alterar nada.",
    },
    resolved: "Resolvidos",
    due: "Pendentes",
    success: {
      title: "Varredura concluída",
      description: "Os chamados sem resposta foram resolvidos.",
    },
    taskName: "Chamados de suporte: resolução automática",
    taskDescription:
      "Diariamente: resolve chamados que aguardam o cliente há 7 dias sem resposta.",
  },

  notes: {
    feedbackNoAccount:
      "Este chamado não tem conta, então os 800 créditos de feedback não foram concedidos. Peça o e-mail da conta e conceda-os manualmente.",
  },
  mailSync: {
    reviewedMatches:
      "Correspondências revisadas (um chamado e um Message-ID por linha)",
    title: "Registrar nos chamados as respostas das caixas de e-mail",
    titleShort: "Sincronizar e-mails dos chamados",
    description:
      "Lê a pasta de enviados e a caixa de entrada das caixas do suporte e registra no chamado cada e-mail entre o suporte e o cliente: respostas escritas num programa de e-mail e o que o cliente responde. Associa primeiro pela referência [#T-42] ou pela conversa do e-mail; se não, pelo endereço do cliente enquanto o chamado está aberto. Um chamado novo passa a aguardar o cliente. Só leitura, a cada 5 minutos. Aumente os dias para recuperar chamados antigos.",
    dryRun: {
      label: "Simulação",
      description: "Só mostra o que seria registrado, sem alterar nada.",
    },
    days: {
      label: "Dias para trás",
      description:
        "Quantos dias para trás as duas pastas são lidas. 2 na rodada normal, mais para recuperar chamados antigos.",
    },
    mailboxes: "Caixas",
    listed: "E-mails encontrados",
    repliesFiled: "Respostas registradas",
    answersFiled: "Respostas de clientes registradas",
    alreadyOnTicket: "Já estavam no chamado",
    feedbackCreditsGranted: "Créditos de feedback concedidos",
    ticketRefs: "Chamados",
    failedMailboxes: "Caixas inacessíveis",
    success: {
      title: "Caixas sincronizadas",
      description: "Toda resposta ao cliente está no chamado.",
    },
    taskName: "Chamados de suporte: sincronizar respostas das caixas",
    taskDescription:
      "A cada 5 minutos: registra nos chamados as respostas enviadas pelas caixas do suporte e o que os clientes respondem.",
    errors: {
      notConfigured: "Esta instância não tem caixa de suporte configurada.",
      mailbox:
        "Não foi possível ler as caixas do suporte. Confira o log de erros.",
    },
  },
  mailIntake: {
    title: "Registrar nos chamados as respostas por e-mail",
    titleShort: "E-mails dos chamados",
    description:
      "Lê os e-mails não lidos da caixa do suporte que trazem a referência de um chamado, como [#T-42]. Se o remetente for o cliente do chamado, o texto novo entra no chamado como mensagem dele, o chamado é reaberto e o e-mail fica como lido. Os outros e-mails continuam não lidos. Roda a cada 5 minutos.",
    dryRun: {
      label: "Simulação",
      description: "Só mostra o que seria registrado, sem alterar nada.",
    },
    limit: {
      label: "E-mails por rodada",
      description:
        "Quantos dos e-mails de chamados não lidos mais recentes cada rodada lê.",
    },
    scanned: "E-mails lidos",
    filed: "Registrados nos chamados",
    skipped: "Deixados não lidos",
    ticketRefs: "Chamados",
    success: {
      title: "Caixa verificada",
      description: "As respostas dos clientes estão nos chamados.",
    },
    taskName: "Chamados de suporte: registrar respostas por e-mail",
    taskDescription:
      "A cada 5 minutos: registra nos chamados as respostas dos clientes que chegam à caixa do suporte.",
    errors: {
      notConfigured: "Esta instância não tem caixa de suporte configurada.",
      mailbox:
        "Não foi possível ler a caixa do suporte. Confira o log de erros.",
    },
  },
  admin: {
    list: {
      title: "Fila de suporte",
      titleShort: "Fila de suporte",
      description:
        "Todos os chamados do formulário de contato e da ferramenta de contato da IA. Filtre por status, categoria e prioridade; abra um para responder.",
      countsByStatus: "Chamados por status",
      summary:
        "{{open}} abertos · {{waiting}} aguardando o cliente · {{done}} concluídos",
      empty: "Nenhum chamado corresponde a estes filtros.",
      search: {
        label: "Buscar",
        description: "Nome, e-mail, texto da mensagem ou número do chamado.",
        placeholder: "T-42, nome ou texto…",
      },
      category: {
        label: "Categoria",
        description: "Mostra só estas categorias.",
        placeholder: "Todas as categorias",
      },
      priority: {
        label: "Prioridade",
        description: "Mostra só estas prioridades.",
        placeholder: "Todas as prioridades",
      },
      assignee: {
        label: "Responsável",
        description: "Mostra tickets atribuídos a você ou a ninguém.",
        placeholder: "Qualquer pessoa",
      },
      presets: {
        mine: "Meus tickets",
        unassigned: "Sem responsável",
        needsReply: "Precisam de resposta",
        waiting: "Aguardando o cliente",
        bugs: "Erros",
        features: "Sugestões de recurso",
      },
      success: {
        title: "Fila carregada",
        description: "A fila de suporte está atualizada.",
      },
    },
    detail: {
      title: "Chamado de suporte (visão do suporte)",
      titleShort: "Chamado",
      description:
        "Um chamado do jeito que o suporte vê: dados do cliente, a conversa completa e as notas internas.",
      success: {
        title: "Chamado carregado",
        description: "Conversa e notas estão aqui.",
      },
    },
    update: {
      assignee: {
        description:
          "Admin do suporte responsável pelo ticket. Vazio remove a atribuição. A primeira resposta a um ticket sem responsável o atribui a quem respondeu.",
      },
      title: "Atualizar um chamado de suporte",
      titleShort: "Atualizar chamado",
      description: "Mude o status, a prioridade ou a categoria de um chamado.",
      status: {
        description: "Novo status. O cliente vê no chamado dele.",
      },
      priority: {
        description: "Quão urgente isso é para o suporte.",
      },
      category: {
        description: "Erro, sugestão de recurso, dúvida, cobrança ou outro.",
      },
      success: {
        title: "Chamado atualizado",
        description: "Alteração salva.",
      },
    },
    reply: {
      title: "Responder a um chamado de suporte (suporte)",
      titleShort: "Resposta do suporte",
      description:
        "Responda ao chamado de um cliente: a resposta fica salva no chamado e vai por e-mail com o link dele. Use o tipo 'nota' para uma nota interna, ou 'e-mail do cliente' para registrar um e-mail que o cliente enviou. O e-mail sai da caixa do suporte, então a resposta do cliente volta para o suporte. O suporte responde aos chamados com esta ferramenta.",
      body: {
        label: "Mensagem",
        description: "Resposta, nota ou o texto do e-mail do cliente.",
        placeholder: "Escreva a resposta…",
      },
      kind: {
        label: "Tipo",
        description:
          "Resposta vai por e-mail ao cliente. Nota interna fica só com o suporte. E-mail do cliente registra um e-mail que ele enviou.",
      },
      status: {
        label: "Status depois",
        description:
          "Deixe vazio: uma resposta define 'aguardando o cliente', um e-mail do cliente registrado reabre o chamado e uma nota mantém o status.",
      },
      skipFeedbackCredits: {
        label: "Sem créditos de feedback (spam ou duplicado)",
        description:
          "Relatos de bug e pedidos de funcionalidade de usuários com conta ganham 800 créditos na primeira resposta. Marque em caso de spam ou duplicado.",
      },
      feedbackCredits: "Créditos de feedback concedidos",
      response: {
        mailed:
          "Resposta salva em {{ticketRef}} e enviada ao cliente por e-mail.",
        noAddress:
          "Resposta salva em {{ticketRef}}. O cliente não deixou e-mail, então só vai vê-la no chamado.",
        mailFailed:
          "Resposta salva em {{ticketRef}}, mas o e-mail ao cliente falhou. Confira o log de erros e envie de novo.",
        note: "Nota interna salva em {{ticketRef}}.",
        userEmail: "E-mail do cliente registrado em {{ticketRef}}.",
      },
      success: {
        title: "Salvo no chamado",
        description: "A mensagem está no chamado.",
      },
    },
  },

  widget: {
    customerSupportActivity: "Chamados de suporte",
    unassigned: "Ninguém",
    assigneeMe: "{{name}} (eu)",
    loading: "Carregando chamado…",
    you: "Você",
    supportBy: "Suporte · {{name}}",
    noteBy: "Nota interna · {{name}}",
    waitingForYou: "Aguardando sua resposta",
    waitingHint:
      "O suporte respondeu. Se ainda não resolveu, responda abaixo e o chamado é reaberto.",
    markSolved: "Já resolveu",
    autoResolveHint:
      "Sem resposta em {{days}} dias, o chamado é encerrado como resolvido.",
    backToList: "Todos os chamados",
    openedOn: "Aberto em {{date}}",
    send: "Enviar",
    sending: "Enviando…",
    save: "Salvar",
    saving: "Salvando…",
    replyHint: "O suporte vê sua resposta na hora.",
    reopenHint:
      "Este chamado está encerrado. Se você responder, ele é reaberto.",
    filters: {
      all: "Todos",
      open: "Abertos",
      waiting: "Aguardando você",
      done: "Concluídos",
    },
    newTicket: "Novo chamado",
    emptyTitle: "Nenhum chamado de suporte ainda",
    emptyHint:
      "Relatos de erro, sugestões de recurso e dúvidas que você manda ao suporte aparecem aqui, com cada resposta.",
    openTicket: "Abrir chamado {{ticketRef}}",
    guest: "Visitante",
    noEmail: "Nenhum e-mail informado",
    noPriority: "Sem prioridade",
    account: "Conta",
    requester: "Cliente",
    triage: "Triagem",
    mailDelivered: "Enviado ao cliente por e-mail",
    mailFailed: "Falha no e-mail ao cliente",
    sentByMail: "Enviado por e-mail de {{mailbox}}",
    receivedByMail: "Recebido por e-mail em {{mailbox}}",
    composer: {
      reply: {
        placeholder: "Responda ao cliente…",
        send: "Enviar resposta",
        hint: "Vai para {{email}} e fica no chamado.",
        noEmail: "Nenhum e-mail cadastrado: o cliente só vê isto no chamado.",
      },
      note: {
        placeholder: "Nota para a equipe de suporte…",
        send: "Registrar nota",
      },
      userEmail: {
        placeholder: "Cole o e-mail do cliente…",
        send: "Registrar e-mail do cliente",
      },
    },
  },

  email: {
    reply: {
      subject: "{{tag}} Re: {{title}}",
      title: "O suporte respondeu ao chamado {{ticketRef}}",
      previewText: "Nova resposta em: {{title}}",
      greeting: "Oi, {{name}},",
      intro: "O suporte respondeu ao seu chamado {{ticketRef}} ({{title}}):",
      cta: "Abrir seu chamado",
      answerHint:
        "Responda na página do chamado ou responda a este e-mail mantendo o número do chamado no assunto.",
    },
    userMessage: {
      subject: "{{tag}} Nova mensagem de {{name}}: {{title}}",
      title: "Nova mensagem no chamado {{ticketRef}}",
      previewText: "{{name}} escreveu no chamado",
      intro:
        "{{name}} adicionou uma mensagem ao chamado {{ticketRef}} ({{title}}):",
      cta: "Abrir o chamado",
    },
  },

  emailTemplates: {
    category: "Chamados de suporte",
    reply: {
      name: "Resposta a chamado de suporte",
      description:
        "A resposta do suporte a um cliente, com o link do chamado e o número dele no assunto.",
    },
    userMessage: {
      name: "Chamado de suporte: nova mensagem do cliente",
      description:
        "Avisa o suporte que um cliente adicionou uma mensagem ao chamado.",
    },
  },

  errors: {
    assigneeNotSupport:
      "Só um admin do suporte pode ser responsável por um ticket.",
    ticketNotFound: "Nenhum chamado {{ticketId}} encontrado nesta conta.",
    database: "Não foi possível ler ou salvar o chamado: {{error}}",
    messageNotSaved: "A mensagem não foi salva. Tente de novo.",
    nothingToUpdate:
      "Informe um status, uma prioridade ou uma categoria para mudar.",
    validation: {
      title: "Confira os dados",
      description: "Alguns campos estão faltando ou são inválidos.",
    },
    network: {
      title: "Problema de conexão",
      description: "A solicitação não chegou ao servidor. Tente de novo.",
    },
    unauthorized: {
      title: "Entre na sua conta",
      description: "Entre na sua conta para ver seus chamados de suporte.",
    },
    forbidden: {
      title: "Sem permissão",
      description: "Sua conta não pode abrir isto.",
    },
    notFound: {
      title: "Chamado não encontrado",
      description: "Este chamado não existe ou é de outra pessoa.",
    },
    serverError: {
      title: "Erro no servidor",
      description: "Algo quebrou do nosso lado. Tente de novo em um minuto.",
    },
    unknown: {
      title: "Erro inesperado",
      description: "Algo deu errado. Tente de novo.",
    },
    unsavedChanges: {
      title: "Alterações não salvas",
      description: "Envie ou descarte sua mensagem primeiro.",
    },
    conflict: {
      title: "O chamado mudou",
      description: "Alguém atualizou este chamado. Recarregue e tente de novo.",
    },
  },
};
