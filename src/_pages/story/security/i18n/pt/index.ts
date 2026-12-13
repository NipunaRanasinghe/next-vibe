import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  breadcrumb: "Segurança",
  meta: {
    title: "Segurança e arquitetura de dados | {{appName}}",
    category: "Segurança",
    description:
      "Onde a {{appName}} armazena dados na Alemanha, criptografia em trânsito, hashing, status atual de criptografia em repouso e self-hosting.",
    imageAlt: "Segurança e arquitetura da {{appName}}",
    keywords:
      "{{appName}} segurança, criptografia em repouso, hospedagem Alemanha, segurança GDPR, arquitetura privacidade IA",
  },
  printAriaLabel: "Imprimir visão geral de segurança",
  onThisPage: "Nesta página",
  printButton: "Imprimir",
  title: "Segurança e arquitetura de dados",
  lastUpdated: "Verificado na arquitetura de produção: 13 de dezembro de 2026",
  introduction:
    "Esta página documenta como a {{appName}} armazena, isola e transmite dados no serviço hospedado, incluindo o que está criptografado hoje e o que não está.",
  summary: {
    title: "Resumo em linguagem direta",
    body: "A {{appName}} roda em servidores virtuais na Alemanha com TLS em trânsito, WireGuard entre nós, senhas com hash Argon2id e chaves de API com hash SHA-256. Não possuímos certificação própria ISO 27001 ou SOC 2, e conversas sincronizadas e arquivos no banco de dados e armazenamento de objetos não são atualmente criptografados na camada de aplicação nem no sistema de arquivos do sistema convidado.",
  },
  sections: {
    location: {
      title: "Onde ficam os seus dados",
      intro: "Locais de armazenamento no serviço hospedado:",
      items: {
        servers:
          "Os dados principais da plataforma (contas, conversas privadas sincronizadas, memórias, arquivos enviados e gerados, registros de cobrança) ficam em servidores virtuais alugados da Hostinger em data centers na Alemanha. Operamos PostgreSQL, MinIO e Redis diretamente, sem outro provedor de nuvem.",
        backups:
          "Cópias diárias do banco de dados e espelhos do armazenamento de objetos são transferidos via SSH para hardware controlado pelo operador na Alemanha (7 cópias diárias e 4 semanais). Dados excluídos saem dos backups em até 35 dias.",
        email:
          "E-mails transacionais e de suporte rodam em servidor de e-mail próprio na Suíça (coberta por decisão de adequação da Comissão Europeia).",
        incognito:
          "O histórico de texto em modo anônimo permanece apenas no armazenamento local do navegador e não vai para nosso banco de dados. Mídias geradas sem conta ficam disponíveis para download e são excluídas automaticamente após 4 meses.",
        api: "A API /v1 é stateless: grava apenas o registro de cobrança (modelo e créditos cobrados), não os seus prompts nem as respostas do modelo.",
      },
    },
    transit: {
      title: "Criptografia em trânsito",
      intro: "Como o tráfego é protegido entre clientes e infraestrutura:",
      items: {
        tls: "Todas as conexões web, API e WebSocket com a plataforma usam HTTPS (TLS).",
        nodes:
          "A replicação do banco de dados e a sincronização do armazenamento de objetos entre nossos nós de alta disponibilidade na Alemanha passam por túneis WireGuard criptografados.",
        admin:
          "Implantações, acesso administrativo e coleta de backups utilizam SSH com chaves Ed25519.",
      },
    },
    atRest: {
      title: "Armazenamento e criptografia em repouso",
      intro: "Situação exata de credenciais, tabelas do banco e arquivos:",
      items: {
        passwords:
          "Senhas de usuários nunca são armazenadas em texto simples. Elas recebem hash Argon2id.",
        apiKeys:
          "Chaves de API são exibidas uma única vez na criação e armazenadas apenas como hashes SHA-256.",
        payments:
          "Números completos de cartões nunca são salvos em nossos servidores. Pagamentos com cartão passam pela Whop (assinaturas antigas pela Stripe).",
        databaseAndFiles:
          "Conversas sincronizadas, memórias, contas no PostgreSQL, arquivos no MinIO e backups não são atualmente criptografados na camada de aplicação, por coluna nem no disco do sistema convidado. A proteção em repouso se apoia em isolamento de rede, bucket privado, firewall de host, acesso SSH apenas por chave e segurança física do data center.",
        selfHost:
          "Se sua operação exige volumes criptografados, armazenamento com KMS ou residência integral em infraestrutura própria, você pode hospedar o código aberto em seus próprios volumes criptografados.",
      },
      selfHostLink: "Ler o guia de self-hosting",
    },
    isolation: {
      title: "Isolamento de rede e controle de acesso",
      intro: "Controles técnicos que protegem a infraestrutura hospedada:",
      items: {
        firewall:
          "Um firewall no host expõe publicamente apenas portas web, DNS e SSH. PostgreSQL, MinIO e Redis operam internamente e não são acessíveis pela internet pública.",
        storage:
          "O bucket de mídia do MinIO bloqueia acesso anônimo. Todo download passa pela aplicação após validar permissões da conta ou sessão.",
        ssh: "A administração de servidores usa autenticação por chave SSH com bloqueio automático de tentativas repetidas com falha.",
        application:
          "Cada registro pertence à sua conta, pastas privadas são visíveis apenas ao titular e endpoints administrativos aplicam controle baseado em funções.",
      },
    },
    upstream: {
      title: "Provedores de modelos e acesso aos prompts",
      body: "A {{appName}} não treina modelos de IA com o seu conteúdo e não vende suas conversas. Ao enviar uma mensagem, gerar mídia ou chamar a API, a solicitação vai ao provedor do modelo escolhido (nunca seu e-mail ou ID de conta).",
      routing:
        "Armazenamento, retenção, treinamento e salvaguardas de transferência internacional variam por provedor. Confira os termos publicados de cada provedor na nossa Política de Privacidade antes de enviar dados sensíveis.",
      providersLink:
        "Consultar cada provedor de IA e busca na Política de Privacidade",
    },
    certifications: {
      title: "Certificações e conformidade empresarial",
      own: "A {{appName}} não possui atualmente certificação própria ISO 27001, SOC 2 ou certificação independente equivalente.",
      vendors:
        "Nosso provedor de hospedagem informa que a Hostinger Operations, UAB possui certificação ISO/IEC 27001:2022, e o suboperador de voz Eden AI SAS informa certificação ISO/IEC 27001.",
      dpa: "Clientes empresariais que tratam dados pessoais podem assinar nosso Acordo de Processamento de Dados (art. 28 GDPR), com medidas técnicas e direitos de auditoria.",
      dpaLink: "Ler o Acordo de Processamento de Dados (art. 28 GDPR)",
    },
    verification: {
      title: "Exclusão, exportação e verificação",
      items: {
        exportDelete:
          "Exporte seus dados de conta em JSON (com links de download dos arquivos enviados e gerados) ou exclua sua conta diretamente em Configurações.",
        retention:
          "A exclusão da conta apaga perfil, conversas e memórias imediatamente, remove arquivos em até 1 hora e limpa os backups em até 35 dias. Registros fiscais exigidos por lei permanecem pseudonimizados por 8 anos.",
        openSource:
          "A plataforma é open source (MIT, com o núcleo do framework next-vibe sob GPL-3.0). Qualquer pessoa pode auditar autenticação, armazenamento e roteamento no GitHub.",
        status:
          "A disponibilidade ao vivo e o histórico de incidentes de 90 dias são publicados na página pública de status.",
      },
      githubLink: "Inspecionar código-fonte no GitHub",
      statusLink: "Ver página pública de status",
      supportLink: "Falar com o suporte",
      reportPrefix:
        "Para reportar um problema de segurança ou solicitar um DPA assinado, escreva para",
    },
  },
};
