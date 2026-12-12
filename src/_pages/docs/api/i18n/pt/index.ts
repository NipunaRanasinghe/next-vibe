import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  meta: {
    title: "Docs da API {{appName}}: compatível com OpenAI e Anthropic",
    description:
      "Uma URL base, {{modelCount}} modelos de chat. Compatível com OpenAI e Anthropic, com streaming e tool calling. Imagens, voz, vídeo e música. Pague com créditos.",
    category: "API",
    imageAlt: "Docs da API {{appName}} compatível com OpenAI",
    keywords:
      "api, compatível com openai, compatível com anthropic, chat completions, responses api, messages api, codex cli, claude code, streaming, function calling, api de geração de imagens, api de texto para fala, whisper api, api de geração de vídeo, api de geração de música, {{appName}}",
  },
  toc: {
    title: "Nesta página",
    mobileTitle: "Ir para",
    groups: {
      start: "Primeiros passos",
      chat: "Chat",
      media: "Mídia",
      reference: "Referência",
      search: "Busca e RAG",
      integrations: "Integrações",
    },
  },
  nav: {
    quickstart: "Início rápido",
    auth: "Autenticação",
    access: "Acesso e preços",
    models: "Modelos",
    chat: "Chat completions",
    tools: "Tool calling",
    responses: "Responses API",
    messages: "Messages API",
    billing: "Créditos e cobrança",
    errors: "Erros e limites de taxa",
    codingTools: "Ferramentas de código",
    sdks: "Exemplos de SDK",
    guides: "Guias",
    images: "Imagens",
    speech: "Texto para fala",
    transcriptions: "Transcrição",
    videos: "Vídeo",
    music: "Música",
    embeddings: "Embeddings",
    mediaFiles: "Arquivos de mídia",
  },
  hero: {
    badge: "Referência da API",
    title: "Uma URL base.",
    titleHighlight: "Todos os modelos.",
    subtitle:
      "Aponte qualquer SDK da OpenAI ou da Anthropic para o {{appName}}. Codex CLI e Claude Code também. Imagens, voz, vídeo e música com a mesma chave. Nenhum cliente novo para aprender.",
    ctaKey: "Pegar uma chave de API",
    ctaPricing: "Ver planos",
    quickstartLink: "Início rápido em 3 passos",
    facts: {
      models: "{{modelCount}} modelos de chat",
      formats: "Formato OpenAI + Anthropic",
      streaming: "Streaming e tool calls",
      rate: "Sem limite de taxa fixo",
    },
  },
  code: {
    copy: "Copiar",
    wrap: "Quebrar linhas",
    copied: "Copiado",
    request: "Requisição",
    response: "Resposta",
    stream: "Stream",
    showResponse: "Exemplo de resposta",
    showStream: "Exemplo de stream",
    showObject: "Objeto do job concluído",
  },
  quickstart: {
    title: "Início rápido",
    intro:
      "A API fala o formato da OpenAI e o da Anthropic. Código que roda em qualquer um dos dois roda aqui com duas mudanças: a URL base e a chave.",
    baseUrlLabel: "URL base OpenAI",
    anthropicBaseUrlLabel: "URL base Anthropic",
    anthropicBaseUrlNote:
      "Para Claude Code e SDKs da Anthropic. Sem `/v1` no final: eles mesmos adicionam `/v1/messages`.",
    baseUrlNote:
      "Qualquer locale funciona no caminho (en-US, de-DE, pl-PL). Ele só muda o idioma das mensagens de erro.",
    envLabel: "Ou defina uma vez para todo SDK da OpenAI",
    step1: {
      title: "Crie uma chave",
      description:
        "Abra Chaves de API na sua conta, dê um nome à chave e copie. Você só a vê uma vez.",
      cta: "Abrir chaves de API",
    },
    step2: {
      title: "Defina a URL base",
      description:
        "Troque a URL base no seu cliente. Clientes da Anthropic usam a segunda.",
    },
    step3: {
      title: "Envie uma requisição",
      description:
        "Cole no terminal, coloque sua chave e execute. A mesma chamada em Python e JavaScript.",
    },
  },
  access: {
    title: "Acesso e preços",
    intro:
      "A API usa os mesmos créditos do app de chat. Sem plano de API separado, sem taxa por usuário.",
    unlockTitle: "O que libera o acesso",
    plan: "Qualquer plano, a partir de {{subPrice}} por mês. Todo plano traz créditos mensais.",
    grant: "Créditos concedidos pela nossa equipe, como créditos de testador.",
    never:
      "Créditos grátis nunca liberam o acesso: a cota mensal, bônus de cadastro e de newsletter, ganhos de indicação.",
    withoutTitle: "Sem acesso à API",
    locked:
      "Para criar chaves, a conta precisa ter acesso à API. Se a chave for válida e a conta ainda estiver sem acesso, `/v1` retorna HTTP 402 `paid_plan_required`.",
    topup:
      "Precisa de mais? Assinantes recarregam com pacotes de créditos a partir de {{packPrice}}. Créditos de pacote nunca expiram.",
    ctaUnlock: "Ver planos",
    ctaKeys: "Abrir chaves de API",
  },
  auth: {
    title: "Autenticação",
    intro:
      "Envie sua chave como token Bearer em toda requisição. As chaves começam com `sk-unb-`. Clientes da Anthropic a enviam como `x-api-key`, e isso também funciona.",
    header: "Authorization: Bearer sk-unb-YOUR_KEY",
    headerAnthropic: "x-api-key: sk-unb-YOUR_KEY",
    headerTab: "Formato OpenAI",
    headerAnthropicTab: "Formato Anthropic",
    points: {
      hash: "Guardamos um hash, não a chave. Perdeu? Crie uma nova.",
      scope:
        "Uma chave só funciona na API: `/v1/models`, chat (`/v1/chat/completions`, `/v1/responses`, `/v1/messages`) e mídia (`/v1/images`, `/v1/audio`, `/v1/videos`, `/v1/music`, `/v1/media`), `/v1/embeddings`. Ela não acessa sua conta, pagamentos nem configurações.",
      limit:
        "Até {{maxKeys}} chaves ativas por conta. Revogue qualquer chave quando quiser: ela para de funcionar na hora.",
      missing:
        "Se a chave estiver ausente ou tiver sido revogada, a resposta é 401. Se for válida, mas a conta não tiver acesso à API, a resposta é 402.",
    },
  },
  models: {
    title: "Modelos",
    intro:
      "`GET /v1/models` lista os modelos que sua chave pode chamar agora, com tamanho de contexto, suporte a ferramentas e preços em créditos por milhão de tokens. Use o id no campo model das requisições.",
    note: "A lista depende da sua conta. Ids desconhecidos ou indisponíveis retornam 404 `model_not_found`. O único mapeamento: em `/v1/messages`, os ids Claude que o Claude Code envia por padrão vão para o nosso Claude mais novo da mesma família.",
    browse: "Veja todos os modelos com preços e filtros",
    rates: {
      tiers:
        "Quando pricing.tiers estiver presente, use os mesmos campos de crédito na faixa correspondente. min_prompt_tokens inclui o limite. utc_start e utc_end são horários UTC no formato HHMM, incluindo o início e excluindo o fim.",
      title: "Preços de tokens de chat",
      unit: "A extensão pricing lista créditos do cliente por milhão de tokens na faixa de contexto base, com a margem incluída. Nenhum campo deste objeto é em USD. Um valor null significa que não há tarifa separada.",
      input: "Entrada sem cache.",
      output: "Texto gerado na saída.",
      read: "Entrada lida do cache de prompt.",
      write: "Entrada gravada no cache de prompt com a duração padrão.",
      hour: "Entrada gravada com cache de uma hora.",
    },
    media: {
      title: "Modelos de mídia na mesma lista",
      body: "Modelos de imagem, vídeo, música, voz e transcrição ficam na mesma lista. Cada entrada diz o que faz e onde chamar.",
      filename: "entrada de mídia",
      points: {
        modality:
          "modality é chat, image, video, music, speech ou transcription. endpoints lista os caminhos que aceitam o modelo.",
        pricing:
          "Mídia é cobrada por unidade: `credits_per_image`, `credits_per_second` (vídeo), `credits_per_clip` (música), `credits_per_1k_characters` (fala), `credits_per_minute` (transcrição).",
        anthropic:
          "Clientes da Anthropic (header `anthropic-version`) recebem só modelos de chat. Modelos cujo provedor não está configurado do nosso lado não aparecem e respondem 404 `model_not_found`.",
      },
    },
  },
  chat: {
    title: "Chat completions",
    intro:
      "Chat completions padrão da OpenAI. Mensagens entram, uma mensagem do assistente sai. Entrada de texto e imagem (`image_url` como URL https ou data URL em base64).",
    nonStream: {
      title: "Sem streaming",
      body: "O padrão. Você recebe um único corpo JSON quando o modelo termina. `usage.credits_charged` é quanto essa chamada custou.",
    },
    stream: {
      title: "Streaming",
      body: "Defina `stream: true` para server-sent events no formato de chunks da OpenAI, encerrados por `data: [DONE]`. Adicione `stream_options.include_usage` para receber um chunk final com contagem de tokens e `credits_charged`. Fechar a conexão interrompe a geração. Você paga só pelo que rodou.",
    },
    paramsTitle: "Campos da requisição",
    paramsColumns: { field: "Campo", description: "O que faz" },
    params: {
      model: "Obrigatório. Um id de modelo de `GET /v1/models`.",
      messages:
        "Obrigatório. Mensagens system, developer, user, assistant e tool. O conteúdo do user pode ser uma string ou partes de texto e `image_url`.",
      stream: "true para server-sent events. Padrão false.",
      streamOptions:
        "`{ include_usage: true }` adiciona um chunk final de uso.",
      maxTokens:
        "Limite máximo de tokens gerados. `max_completion_tokens` tem prioridade. Sem valor, vale o limite de saída completo do modelo; valores maiores são reduzidos a esse limite.",
      temperature: "De 0 a 2. Ignorado por modelos que não suportam.",
      topP: "De 0 a 1.",
      stop: "Uma string de parada ou uma lista delas.",
      n: "Só 1 é suportado. Outros valores retornam 400.",
      tools:
        "Ferramentas de função que o modelo pode chamar. Veja tool calling.",
      toolChoice: "none, auto, required ou uma função nomeada.",
    },
  },
  tools: {
    title: "Tool calling",
    intro:
      "Function calling funciona como na OpenAI. Você descreve funções, o modelo decide chamar uma, você executa e devolve o resultado. Nunca executamos suas ferramentas.",
    flow: {
      title: "O ciclo",
      step1: "Envie as tools junto com suas mensagens.",
      step2:
        "O modelo responde com `tool_calls` e `finish_reason: tool_calls`. Cada chamada tem um id, um nome de função e argumentos em string JSON.",
      step3:
        "Execute a função você mesmo. Adicione a mensagem do assistente e depois uma mensagem tool por chamada com o `tool_call_id` dela.",
      step4: "Chame de novo. O modelo usa os resultados e responde.",
    },
    requestTitle: "1. Requisição com tools",
    responseTitle: "2. O modelo pede uma chamada",
    followUpTitle: "3. Devolva o resultado",
    sdkTitle: "O mesmo ciclo com o SDK de Python",
    streamingTitle: "Tool calls com streaming",
    streamingBody:
      "Com `stream: true`, as chamadas chegam como chunks `delta.tool_calls`, identificados por index. O primeiro chunk de um index traz o id e `function.name`. Os chunks seguintes acrescentam a `function.arguments`. Concatene tudo e faça o parse do JSON quando `finish_reason` for `tool_calls`. Todo SDK da OpenAI faz isso por você.",
    rules: {
      title: "Regras",
      support:
        "O modelo precisa suportar tools: confira `supports_tools` em `GET /v1/models`. Os outros retornam 400 `tools_not_supported`.",
      choice:
        "`tool_choice` none, auto e required funcionam como na OpenAI. Nomear uma função que não está em tools retorna 400.",
      names:
        "Nomes de função: letras, dígitos, sublinhado e hífen, até 64 caracteres.",
      billing:
        "Definições e resultados de tools são tokens de entrada. Chamadas são tokens de saída. A cobrança é igual à de qualquer outro token.",
    },
  },
  billing: {
    title: "Créditos e cobrança",
    intro:
      "A API usa os mesmos créditos do app de chat, cobrados pelas mesmas regras. Um saldo, uma conta.",
    points: {
      price:
        "Para estimar pelo preço de tabela, multiplique cada contagem de tokens pela tarifa em créditos por milhão. Conte cada token de entrada uma vez: sem cache, lido ou gravado.",
      usage:
        "Toda resposta informa `usage.credits_charged`. Seu saldo fica no app, em Créditos.",
      preflight:
        "Antes de uma chamada rodar, comparamos seu saldo com uma estimativa de pior caso. Se não der: HTTP 402 `insufficient_credits`, nada roda, nada é cobrado.",
      real: "Quando o provedor informa um custo, a cobrança usa esse custo mais a margem. Caso contrário, usa as tarifas de token aplicáveis. O valor final arredondado está em usage.credits_charged.",
      media:
        "Chamadas de mídia são cobradas do mesmo jeito: o custo real do provedor mais a nossa margem quando o provedor o informa, senão o preço de tabela por modelo. Imagens por imagem, fala por caractere, transcrição por segundo de áudio, vídeo quando o clipe fica pronto, música por clipe.",
      keyCap:
        "Defina um limite mensal de gasto para cada chave na página de chaves de API. No limite, a chave responde HTTP 402 `key_spend_limit_reached` até o dia 1º do mês seguinte (UTC). O limite também restringe o tamanho da saída, então uma resposta longa não passa muito dele. Suas outras chaves continuam funcionando.",
      topup:
        "Sem créditos? Recarregue com um pacote, renove ou faça upgrade do plano. A próxima chamada funciona na hora.",
    },
  },
  limits: {
    title: "Limites de taxa",
    body: "Sem limite de taxa fixo para contas pagantes. O uso é cobrado por requisição dos seus créditos, e as chamadas param com HTTP 402 quando eles acabam. Há uma proteção generosa contra abuso (um teto alto de burst e um limite de streams simultâneos) para que loops descontrolados não sobrecarreguem o serviço. Erros 429 dos provedores upstream passam adiante com o header `Retry-After`. Se receber HTTP 429, espere `Retry-After` segundos e tente de novo.",
  },
  errors: {
    title: "Erros e limites de taxa",
    intro:
      "Os erros usam o envelope da OpenAI, então os SDKs lançam as exceções de sempre. Decida pelo `error.code`, não pela mensagem.",
    shapeTitle: "Corpo do erro",
    shapeOpenAi: "Formato OpenAI",
    shapeAnthropic: "Formato Anthropic",
    codesTitle: "Códigos de erro",
    columns: { status: "HTTP", code: "code", meaning: "Significado" },
    rows: {
      missingKey:
        "Nenhuma chave enviada. Envie `Authorization: Bearer sk-unb-...` ou `x-api-key`.",
      invalidKey: "Chave errada ou revogada.",
      paid: "Uma compra ou créditos concedidos pela nossa equipe liberam o acesso à API.",
      credits: "Saldo baixo demais para esta chamada. Recarregue.",
      cap: "O saldo pago acabou e o limite diário de créditos grátis foi atingido. Recarregue.",
      keyCap:
        "Esta chave atingiu o limite mensal. Aumente o limite na página de chaves de API ou espere o dia 1º (UTC).",
      notFound: "O modelo não existe ou não está disponível para você.",
      invalid:
        "Requisição inválida: parâmetro não suportado, `tool_choice` inválido, URL de imagem inválida.",
      contentPolicy:
        "O provedor de mídia recusou o prompt. Nada é cobrado. Reformule ou escolha outro modelo.",
      consent:
        "Modelos sem censura exigem uma confirmação única de 18+ na sua conta. Confirme uma vez na página de chaves de API e tente de novo.",
      rate: "Proteção contra abuso acionada (burst ou streams simultâneos) ou 429 do provedor upstream. Leia `Retry-After` e tente de novo.",
      upstream:
        "O provedor do modelo falhou. Pode tentar de novo. Streams terminam com um evento de erro.",
      balance:
        "Não conseguimos ler seu saldo, então nada rodou. Tente de novo.",
    },
    streamNote:
      "Erros no meio do stream chegam como um evento `data:` com o mesmo objeto de erro, seguido de `data: [DONE]`.",
  },
  responses: {
    title: "Responses API",
    intro:
      "A Responses API da OpenAI, o formato que o Codex CLI fala. Mesmos modelos, chave, créditos e limites de taxa do chat completions.",
    request: {
      title: "Requisição",
      body: "input é uma string ou uma lista de itens de entrada. instructions é o prompt de sistema. A resposta chega como itens de saída. Todo SDK da OpenAI também entrega `output_text`.",
    },
    stream: {
      title: "Streaming",
      body: "Defina `stream: true` para o stream de eventos da Responses: `response.created`, deltas de texto e depois `response.completed` com o uso.",
    },
    points: {
      tools:
        "Tools: function, custom e `local_shell`. As chamadas do modelo voltam como itens de saída. Devolva cada resultado como um item `function_call_output` com o mesmo `call_id`.",
      reasoning:
        "Modelos de raciocínio retornam itens de raciocínio junto com a resposta.",
      billing:
        "Cobrança, ids de modelo, erros e limites de taxa funcionam exatamente como no chat completions.",
    },
  },
  messages: {
    title: "Messages API",
    intro:
      "A Messages API da Anthropic, o formato que o Claude Code e os SDKs da Anthropic falam. Use a URL base sem `/v1`: os clientes adicionam `/v1/messages` sozinhos.",
    request: {
      title: "Requisição",
      body: "Requisição Messages padrão: model, `max_tokens`, system, messages. Blocos de texto e imagem entram, blocos de texto e `tool_use` saem.",
    },
    stream: {
      title: "Streaming",
      body: "Defina `stream: true` para server-sent events da Anthropic, de `message_start` a `message_stop`.",
    },
    points: {
      auth: "Autenticação: `x-api-key` ou `Authorization: Bearer`. Os dois aceitam sua chave sk-unb.",
      models:
        "Modelo: qualquer id de `GET /v1/models`. Os ids da Anthropic que o Claude Code envia por padrão, como `claude-sonnet-4-5-20250929`, apontam para o nosso modelo Claude correspondente.",
      tools:
        "Tools: blocos `tool_use` saem, blocos `tool_result` voltam, como na API da Anthropic.",
      billing:
        "Mesmos créditos, mesmos preços, mesmos limites de taxa de todos os outros endpoints.",
    },
    countTokens: {
      title: "Contar tokens",
      body: "`POST /v1/messages/count_tokens` conta os tokens de entrada de uma requisição Messages sem rodar o modelo. O Claude Code chama esse endpoint para gerenciar o contexto.",
    },
  },
  images: {
    title: "Imagens",
    intro:
      "Formato de imagens da OpenAI. Qualquer modelo com modality image em `GET /v1/models`. Funciona com o cliente de imagens de todo SDK da OpenAI.",
    generate: {
      title: "Gerar",
      body: "Envie JSON com estes campos. A resposta lista uma url por imagem.",
    },
    params: {
      model:
        "Obrigatório. Qualquer id com modality `image` de `GET /v1/models`.",
      prompt: "Obrigatório. O que desenhar, até 2000 caracteres.",
      n: "Imagens por chamada, de 1 a {{maxImages}}. Cada uma é cobrada.",
      size: "`WIDTHxHEIGHT` como `1024x1024`, ou `auto`. Escolhemos o tamanho mais próximo que o modelo gera.",
      aspectRatio:
        "Nossa extensão: `1:1 | 16:9 | 9:16 | 4:3 | 3:4 | 3:2 | 2:3 | 21:9`. Tem prioridade sobre size.",
      quality:
        "`standard | hd | low | medium | high | auto`. `hd` e `high` pedem o nível detalhado quando o modelo tem um.",
      responseFormat:
        "`url` (padrão, um link assinado válido por 7 dias) ou `b64_json`.",
    },
    edit: {
      title: "Editar uma imagem",
      body: "Uma imagem de entrada mais um prompt. Envie como campo multipart image ou mande `image_url` (https ou data URL em base64) no JSON. O modelo precisa aceitar imagem na entrada: `input_modalities` contém image. Máscaras não são suportadas; descreva a mudança no prompt.",
    },
    points: {
      size: "Escolhemos o tamanho e a proporção mais próximos que o modelo gera.",
      format:
        "url é um link assinado para o arquivo salvo, válido por 7 dias sem chave. `b64_json` retorna os bytes inline.",
      billing:
        "Cobrado por imagem. `credits_charged` na resposta diz quanto a chamada custou.",
    },
  },
  speech: {
    title: "Texto para fala",
    intro:
      "Texto entra, bytes de áudio saem. model é um id de voz de `GET /v1/models` (modality speech), como `openai-nova`. O estilo OpenAI também funciona: model `tts-1` com voice nova.",
    points: {
      voices:
        "input de até {{maxChars}} caracteres. speed de 0.25 a 4 nas vozes OpenAI, NanoGPT e ElevenLabs.",
      formats:
        "`response_format` mp3 (padrão), opus, aac, flac, wav ou pcm. Os formatos disponíveis dependem do provedor da voz; os outros respondem 400 com a lista.",
      billing:
        "Cobrado por caractere. O header `X-Credits-Charged` diz quanto a chamada custou.",
    },
  },
  transcriptions: {
    title: "Transcrição",
    intro:
      "Fala para texto, no formato Whisper da OpenAI. Upload multipart, a mesma chamada de SDK que você já usa.",
    transcribe: {
      title: "Transcrever",
      body: "file de até {{maxMb}} MB (mp3, mp4, m4a, wav, webm, ogg, flac), model como `whisper-1`, language opcional. `response_format` json, text, srt, `verbose_json` ou vtt.",
    },
    translate: {
      title: "Traduzir para inglês",
      body: "`POST /v1/audio/translations`: qualquer idioma falado entra, texto em inglês sai. Roda no `whisper-1`. Mesmos formatos das transcrições.",
    },
    points: {
      billing: "Cobrado por segundo de áudio.",
    },
  },
  videos: {
    title: "Vídeo",
    intro:
      "Assíncrono, no formato da API de vídeo da OpenAI. A chamada responde na hora com um job. Consulte o status e depois baixe o MP4.",
    create: {
      title: "Iniciar um job",
      body: "model, prompt, seconds, size ou `aspect_ratio`, resolution, `negative_prompt`. A resposta é um objeto de vídeo com status queued.",
    },
    poll: {
      title: "Consultar e baixar",
      body: "`GET /v1/videos/{id}` retorna status (queued, `in_progress`, completed, failed), progress e, quando pronto, uma url assinada. Consultar é grátis e não conta nos limites de abuso. `GET /v1/videos/{id}/content` faz stream do MP4.",
    },
    points: {
      image:
        "Imagem para vídeo: envie `image_url` no JSON ou `input_reference` como upload multipart. Ela vira o primeiro quadro.",
      billing:
        "Cobrado quando o vídeo fica pronto, por segundo de vídeo. `credits_charged` mostra o custo.",
      failed: "Um job que falha não custa nada. error diz o motivo.",
    },
  },
  music: {
    title: "Música",
    intro:
      "Assíncrono como o vídeo. Inicie um job, consulte `GET /v1/music/{id}`, baixe em `GET /v1/music/{id}/content`.",
    startTitle: "Iniciar um job",
    pollTitle: "Consultar e baixar",
    points: {
      seconds:
        "seconds: cerca de 8, 20 ou 30. O modelo pode arredondar. Descreva estilo, clima, instrumentos e andamento no prompt.",
      billing:
        "Cobrado por clipe quando fica pronto. Um job que falha não custa nada.",
    },
  },
  embeddings: {
    title: "Embeddings",
    intro:
      "Texto entra, vetores saem. Monte busca, RAG e deduplicação com a mesma chave que você usa no chat sem censura. Os SDKs padrão da OpenAI funcionam: `client.embeddings.create`.",
    points: {
      models:
        "model é um id de embedding de `GET /v1/models` (modality embedding): OpenAI text-embedding-3 small e large, BGE-M3, Qwen3 Embedding, Gemini, Mistral, Voyage e outros. Nomes simples da OpenAI como `text-embedding-3-small` funcionam.",
      batch:
        "input é uma string ou um array de até {{maxInputs}} strings. Um vetor por entrada, na mesma ordem.",
      options:
        "`dimensions` encurta os vetores nos modelos que suportam. `encoding_format` base64 retorna bytes float32 little-endian.",
      billing:
        "Cobrado por token de entrada pelo custo real do provedor mais a margem, nunca por uma chamada que falhou. `credits_charged` e o header `X-Credits-Charged` dizem quanto a chamada custou.",
    },
  },
  mediaFiles: {
    title: "Arquivos de mídia",
    intro:
      "Toda url em uma resposta de mídia aponta para cá. O link assinado funciona sem chave por 7 dias, então você pode passá-lo para um navegador ou um usuário. Com a sua chave de API, o mesmo caminho funciona a qualquer momento.",
  },
  codingTools: {
    title: "Ferramentas de código",
    intro:
      "Uma URL base, uma chave. Codex CLI e Claude Code conectam nativamente. OpenCode, Continue, Aider e Cline usam chat completions. Escolha sua ferramenta, copie o bloco, execute.",
    keyPage:
      "A página de chaves de API mostra os mesmos blocos já com a sua chave preenchida.",
    keyPageCta: "Ver os blocos com a sua chave",
    guide: "Leia o guia de ferramentas de código",
  },
  sdks: {
    title: "Exemplos de SDK",
    intro:
      "Os SDKs oficiais da OpenAI e da Anthropic funcionam sem mudanças. Defina a URL base e a chave e mantenha o resto do seu código.",
    chat: "Chat",
    stream: "Streaming",
    responses: "Responses API",
    anthropic: "SDK da Anthropic",
    images: "Imagens",
    speech: "Fala",
    transcription: "Transcrição",
  },
  guides: {
    title: "Guias",
    intro:
      "Passo a passo mais longos: migrar da OpenAI ou do OpenRouter, modelos sem censura pela API e como ligar sua chave às ferramentas de código.",
  },
  cta: {
    title: "Construa com qualquer modelo.",
    subtitle: "Crie uma chave, aponte seu SDK para cá e coloque no ar.",
    button: "Criar uma chave de API",
    secondary: "Comparar planos",
  },
};
