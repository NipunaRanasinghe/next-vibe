import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  errorTypes: {
    too_many_requests:
      "Muitas solicitações. Aguarde um momento e tente de novo.",
    auth_error: "Erro de autenticação",
    bad_request: "Solicitação incorreta",
    conflict: "Conflito",
    purchased_model_required:
      "Este modelo exige créditos comprados. Escolha um modelo gratuito ou adicione créditos.",
    shared_allowance_reached:
      "Você usou todo o limite compartilhado de créditos gratuitos. Adicione créditos ou aguarde a renovação do limite.",
    consent_required: "Consentimento obrigatório",
    database_error: "Erro no banco de dados",
    email_error: "Erro de e-mail",
    external_service_error: "Erro no serviço externo",
    forbidden: "Acesso negado",
    http_error: "Erro HTTP",
    internal_error: "Erro interno",
    invalid_credentials_error: "Credenciais inválidas",
    invalid_data_error: "Dados inválidos",
    invalid_format_error: "Formato inválido",
    invalid_input_error: "Entrada inválida",
    invalid_method_error: "Método inválido",
    invalid_parameter_error: "Parâmetro inválido",
    invalid_path_error: "Caminho inválido",
    invalid_payload_error: "Conteúdo inválido na solicitação",
    invalid_query_error: "Consulta inválida",
    invalid_request_error: "Solicitação inválida",
    invalid_response_error: "Resposta inválida",
    invalid_status_error: "Status inválido",
    invalid_token_error: "Token inválido",
    invalid_url_error: "URL inválida",
    no_response_data: "Resposta sem dados",
    not_found: "Não encontrado",
    partial_failure: "Falha parcial",
    payment_failed: "Falha no pagamento",
    payment_required: "Pagamento obrigatório",
    permission_denied: "Permissão negada",
    permission_error: "Erro de permissão",
    sms_error: "Erro de SMS",
    token_expired_error: "Token expirado",
    email_confirmation_required: "Código de confirmação do e-mail",
    two_factor_required: "Autenticação de dois fatores obrigatória",
    unauthorized: "Não autorizado",
    unknown_error: "Erro desconhecido",
    validation_error: "Erro de validação",
  },
  stats: {
    chartType: {
      area: "Área",
      bar: "Barras",
      donut: "Rosca",
      line: "Linhas",
      pie: "Pizza",
    },
    dateRange: {
      custom: "Personalizado",
      last30Days: "Últimos 30 dias",
      last7Days: "Últimos 7 dias",
      last90Days: "Últimos 90 dias",
      lastMonth: "Mês passado",
      lastQuarter: "Trimestre passado",
      lastWeek: "Semana passada",
      lastYear: "Ano passado",
      thisMonth: "Este mês",
      thisQuarter: "Este trimestre",
      thisWeek: "Esta semana",
      thisYear: "Este ano",
      today: "Hoje",
      yesterday: "Ontem",
    },
    timePeriod: {
      day: "Dia",
      month: "Mês",
      quarter: "Trimestre",
      week: "Semana",
      year: "Ano",
    },
  },
  errors: {
    invalid_request_data: "Dados da solicitação inválidos",
    // Detailed variants. The bare labels above and every `errorTypes.*` entry
    // double as generic, param-free banner text, so the cause gets its own key
    // rather than a placeholder bolted onto a shared label.
    invalidLocaleDetail: 'Configuração regional "{{locale}}" inválida',
    invalidRequestDataDetail: "Dados da solicitação inválidos: {{error}}",
    invalidResponseDetail: "Dados da resposta inválidos: {{error}}",
    invalidErrorResponseDetail: "Resposta de erro malformada: {{error}}",
    csrfFailedDetail:
      "A proteção contra CSRF bloqueou a solicitação: {{reason}}",
    csrfReasonUnknown: "Falha na validação do token CSRF",
    uploadTooLargeDetail:
      "Anexos acima do limite: {{size}} MB. Cada mensagem aceita até {{limit}} MB em arquivos. Remova um arquivo ou reduza o tamanho e tente enviar de novo.",
    streamBodyTooLargeDetail:
      "Sua solicitação tem {{size}} MB. O limite é de {{limit}} MB. Encurte a mensagem, remova um anexo ou abra uma nova conversa.",
    internalDetail: "Erro interno: {{error}}",
    authenticationFailed: "Falha na autenticação do usuário",
  },
  validation: {
    invalidEmail: "Informe um endereço de e-mail válido.",
    missingFields: "Campos obrigatórios faltando ({{count}}):",
    failedOne: "Falha na validação (1 erro):",
    failedMany: "Falha na validação ({{count}} erros):",
    cliHints:
      "\n\nExemplo:\n  {{example}}\n\nOu execute no modo interativo:\n  {{interactive}}\n\nMais informações:\n  {{help}}",
    /**
     * Assembly shell, deliberately word-free so it is identical in every
     * language: `fail()` takes a single already-translated message, so the
     * header/bullet/hint parts have to meet inside one final `t()` call.
     */
    report: "{{header}}{{fields}}{{hints}}",
    unexpected: "Erro inesperado na validação: {{error}}",
  },
  shared: {
    permissions: {
      errors: {
        definitionError: "Erro na definição do endpoint: {{reason}}",
        allowedRolesMissing:
          "Erro na definição do endpoint: allowedRoles está ausente ou não é uma lista",
        /**
         * One key per denial cause from checkPlatformAccess. The cause code
         * selects the key; `platform` is the only parameter, and it is a raw
         * runtime value.
         */
        platformAccessDenied: {
          productionDisabled:
            "Acesso negado em {{platform}}: este endpoint está desativado em produção",
          platformExcluded:
            "Acesso negado em {{platform}}: este endpoint não está disponível nesta plataforma",
          cliPackageAuthRequired:
            "Acesso negado em {{platform}}: este endpoint exige autenticação, que o pacote da CLI não oferece",
          mcpNotListed:
            "Acesso negado em {{platform}}: este endpoint não está listado no MCP",
        },
        /**
         * Four variants instead of one key with `{{userId}}`/`{{userRoles}}`
         * placeholders filled by translated nouns: "public" and "none" are
         * words, not values, so they belong inside the sentence.
         */
        insufficientRoles:
          "O usuário {{userId}} precisa destas funções: {{requiredRoles}} (funções atuais: {{userRoles}})",
        insufficientRolesNoRoles:
          "O usuário {{userId}} precisa destas funções: {{requiredRoles}} (funções atuais: nenhuma)",
        insufficientRolesPublic:
          "O usuário public precisa destas funções: {{requiredRoles}} (funções atuais: {{userRoles}})",
        insufficientRolesPublicNoRoles:
          "O usuário public precisa destas funções: {{requiredRoles}} (funções atuais: nenhuma)",
      },
    },
    endpoints: {
      definition: {
        loader: {
          errors: {
            endpointNotFound: "Endpoint não encontrado: {{identifier}}",
            loadFailed:
              "Não foi possível carregar o endpoint {{identifier}}: {{error}}",
            batchLoadFailed:
              "Não foi possível carregar {{failedCount}} de {{totalCount}} endpoints",
            batchLoadError:
              "Não foi possível carregar {{failedCount}} de {{totalCount}} endpoints: {{error}}",
          },
        },
      },
    },
  },
  regions: {
    global: "Global",
  },
};
