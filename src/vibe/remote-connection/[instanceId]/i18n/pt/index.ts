import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  category: "Conta",
  tags: {
    remoteConnection: "Conexão remota",
  },
  widget: {
    inferenceAccess: {
      title: "Acesso programático remoto",
      unlocked: "O limite do período de espera não se aplica a esta conta.",
      unavailable:
        "Não foi possível consultar a cota da conta na instância remota.",
      idCheckRequired: "Verificação de identidade obrigatória",
      rejected: "Verificação de identidade recusada",
      awaitingPayment: "Aguardando um novo pagamento com cartão",
      capReached: "Cota esgotada",
      waitingPeriod: "Período de espera em andamento",
      remaining: "Créditos restantes",
      unlockDate: "Desbloqueio automático",
      noUnlockDate: "Sem data prevista",
      fraud:
        "O provedor limita os gastos programáticos porque cartões roubados já foram usados para comprar créditos.",
      appeal: "Abrir recurso na instância remota",
      openStatus: "Consultar o status da verificação na instância remota",
    },
    loading: "Carregando conexão…",
    title: "Conexão remota",
    signInDescription: "Entre na sua conta para configurar a conexão remota",
    back: "Voltar",
    // ── Status section ─────────────────────────────────────────────────────
    statusSection: "Status",
    connected: {
      title: "Conectado",
      badge: "Ativa",
      connectedTo: "URL remota",
      transport: "Transporte de saída",
      remoteTransport: "Transporte da outra instância",
      remoteInstance: "Instância remota",
      capabilities: "Versão dos recursos",
      lastSynced: "Última troca de dados",
      wsConnected: "Conectado desde",
      refresh: "Atualizar",
      transportReverseWs: "WS reverso (túnel)",
      transportDirectHttp: "HTTP direto",
    },
    notConnected: {
      title: "Sem conexão",
      description:
        "Conecte uma conta na nuvem (por exemplo, unbottled.ai) para sincronizar memórias e usar ferramentas de IA pelo terminal, de onde estiver.",
      benefit1:
        "Suas memórias são sincronizadas automaticamente entre este dispositivo e sua conta na nuvem",
      benefit2: "Use ferramentas de IA na linha de comando com",
      benefit2Code: "vibe --remote",
      benefit3: "Os dados locais e na nuvem ficam sincronizados",
    },
    // ── Behavior section ───────────────────────────────────────────────────
    behaviorSection: "Comportamento",
    // ── Sync section ───────────────────────────────────────────────────────
    syncSection: "Sincronização e acesso",
    syncScope: {
      memories: "Memórias",
      documents: "Documentos",
      skills: "Habilidades",
      favorites: "Favoritos",
      threads: "Conversas",
    },
    // ── Cross-references ───────────────────────────────────────────────────
    cortexSection: "Cortex",
    cortexDescription: "Explore os arquivos compartilhados nesta conexão.",
    cortexLink: "Abrir o Cortex",
    sshSection: "SSH e terminal",
    sshDescription: "Configurações SSH e sessões de terminal por esta conexão.",
    sshLink: "Abrir conexões SSH",
    // ── Connection state banner ────────────────────────────────────────────
    state: {
      noSyncRecorded: "Nenhuma sincronização registrada",
      syncRecorded: "Sincronização registrada",
      tunnelActive: "WebSocket aberto",
      bridgeActive: "Conectado",
      degraded: "Conexão instável",
      connectionLost: "Conexão perdida",
      inactive: "Inativa",
      connectedSince: "Desde",
      initialSync: "Sincronizado",
    },
    // ── Actions ────────────────────────────────────────────────────────────
    reauthButton: "Autenticar novamente",
    renameButton: "Renomear",
    editButton: "Editar",
    reconnectButton: "Reconectar",
    disconnectButton: "Desconectar",
    disconnectConfirmTitle: "Desconectar esta instância?",
    disconnectConfirmDescription:
      "Vamos remover a conexão. Você pode reconectar a qualquer momento.",
    disconnectConfirmCancel: "Cancelar",
    disconnectConfirmProceed: "Desconectar",
    disconnectedDone: "Conexão encerrada. Reconecte quando quiser.",
    // ── Edit section titles ────────────────────────────────────────────────
    edit: {
      identitySection: "Nome",
      reauthSection: "Autenticar novamente",
      transportSection: "Transporte",
      behaviorSection: "Comportamento",
    },
  },
  get: {
    title: "Status da conexão remota",
    titleShort: "Conexão",
    description: "Status e configurações da conexão com uma instância remota",
    instanceId: {
      label: "Conexão",
      description: "Instância cuja conexão você quer ver",
    },
    errors: {
      validation: {
        title: "Erro de validação",
        description: "Parâmetros de solicitação inválidos",
      },
      network: {
        title: "Erro de rede",
        description: "Falha ao conectar com o servidor",
      },
      unauthorized: {
        title: "Entre na sua conta",
        description: "Entre na sua conta para ver a conexão remota",
      },
      forbidden: {
        title: "Acesso negado",
        description: "Você não tem permissão para ver isso",
      },
      notFound: {
        title: "Sem conexão",
        description: "Nenhuma conexão remota encontrada para esta instância",
      },
      server: {
        title: "Erro no servidor",
        description: "Ocorreu um erro ao consultar sua conexão",
      },
      unknown: {
        title: "Erro desconhecido",
        description: "Ocorreu um erro inesperado",
      },
      unsavedChanges: {
        title: "Alterações não salvas",
        description: "Você tem alterações pendentes",
      },
      conflict: {
        title: "Conflito",
        description: "Ocorreu um conflito",
      },
    },
    success: {
      title: "Conexão consultada",
      description: "Status da conexão remota carregado",
    },
  },
  patch: {
    title: "Atualizar conexão remota",
    titleShort: "Atualizar conexão",
    description:
      "Renomeie, autentique novamente ou ajuste o transporte e a sincronização",
    // ── Rename ──────────────────────────────────────────────────────────────
    newInstanceId: {
      label: "Novo nome",
      description:
        "Renomeie esta conexão. O nome muda aqui e na instância remota.",
    },
    // ── Reauth ──────────────────────────────────────────────────────────────
    email: {
      label: "E-mail",
      description: "E-mail da sua conta na instância remota",
    },
    password: {
      label: "Senha",
      description: "Senha da sua conta na instância remota",
    },
    // ── Transport ────────────────────────────────────────────────────────────
    transportMode: {
      label: "Modo de transporte",
      description:
        "Como esta conexão se comunica. reverse-ws: WebSocket de saída persistente que abre ao salvar. direct-http: chamadas HTTP diretas.",
      options: {
        reverseWs: "WS reverso",
        directHttp: "HTTP direto",
      },
    },
    remoteTransportMode: {
      label: "Modo de transporte da outra instância",
      description:
        "Como a outra instância se comunica com esta. reverse-ws: esta instância mantém um conector de saída para receber os envios da outra. direct-http: a outra instância envia requisições POST para a ponte desta instância.",
    },
    // ── Behavior ────────────────────────────────────────────────────────────
    isInferenceProvider: {
      label: "Provedor de inferência",
      description:
        "Permite usar esta conexão para inferência de IA. A instância remota executa o loop do LLM via WS reverso.",
    },
    forceSystemProvider: {
      label: "Forçar provedor do sistema",
      description:
        "Opção de administrador. Encaminha todos os streams de IA por esta conexão e ignora os custos e as regras de roteamento por usuário. Só vale para uma conexão por vez.",
    },
    threadMirrorMode: {
      label: "Espelhamento de conversas",
      description:
        "Controla se as conversas são sincronizadas entre as instâncias. 'both' espelha as conversas nos dois sentidos. 'off' mantém cada conversa na instância em que ela começou.",
      options: {
        both: "Espelhar nos dois sentidos",
        off: "Sem espelhamento",
      },
    },
    loopLocation: {
      label: "Onde executar o loop",
      description:
        "Define onde o loop de IA roda para uma conversa remota. 'target' executa o loop na instância conectada (padrão). 'caller' executa o loop aqui e mantém a execução das ferramentas na instância remota.",
      options: {
        target: "Na instância conectada",
        caller: "Nesta instância",
      },
    },
    // ── Sync scope ──────────────────────────────────────────────────────────
    syncScope: {
      label: "O que sincronizar",
      description:
        "Dados sincronizados por esta conexão: memórias, documentos, habilidades, favoritos e conversas.",
      memories: "Memórias",
      documents: "Documentos",
      skills: "Habilidades",
      favorites: "Favoritos",
      threads: "Conversas",
    },
    reconnectNow: {
      label: "Reconectar agora",
      description:
        "Fecha e reabre a conexão. Ao reconectar, busca os dados para sincronizar.",
    },
    errors: {
      validation: {
        title: "Erro de validação",
        description: "Solicitação inválida",
      },
      network: { title: "Erro de rede", description: "Falha na conexão" },
      unauthorized: {
        title: "Entre na sua conta",
        description: "Autenticação obrigatória",
      },
      forbidden: {
        title: "Acesso negado",
        description: "Só administradores podem usar este campo",
      },
      notFound: {
        title: "Não encontrado",
        description: "Conexão não encontrada",
      },
      server: {
        title: "Erro no servidor",
        description: "Falha ao atualizar a conexão",
      },
      unknown: {
        title: "Erro desconhecido",
        description: "Ocorreu um erro inesperado",
      },
      unsavedChanges: {
        title: "Alterações não salvas",
        description: "Você tem alterações pendentes",
      },
      conflict: { title: "Conflito", description: "Ocorreu um conflito" },
    },
    success: {
      title: "Conexão atualizada",
      description: "Configurações salvas",
    },
  },
  delete: {
    title: "Desconectar",
    titleShort: "Desconectar",
    description: "Remova esta conexão remota e feche o canal WebSocket",
    errors: {
      validation: {
        title: "Erro de validação",
        description: "Solicitação inválida",
      },
      network: { title: "Erro de rede", description: "Falha na conexão" },
      unauthorized: {
        title: "Entre na sua conta",
        description: "Autenticação obrigatória",
      },
      forbidden: {
        title: "Acesso negado",
        description: "Você não tem permissão",
      },
      notFound: {
        title: "Não encontrado",
        description: "Conexão não encontrada",
      },
      server: {
        title: "Erro no servidor",
        description: "Falha ao desconectar",
      },
      unknown: {
        title: "Erro desconhecido",
        description: "Ocorreu um erro inesperado",
      },
      unsavedChanges: {
        title: "Alterações não salvas",
        description: "Você tem alterações pendentes",
      },
      conflict: { title: "Conflito", description: "Ocorreu um conflito" },
    },
    success: {
      title: "Desconectado",
      description: "Conexão remota removida",
    },
  },
};
