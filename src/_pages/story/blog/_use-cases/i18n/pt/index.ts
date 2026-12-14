import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  common: {
    back: "Voltar ao blog",
    category: "Guia prático",
    readTime: "3 min de leitura",
    modelsTitle: "Modelos para testar ({{count}})",
    price: {
      chat: "Custo estimado por pergunta e resposta: {{price}}",
      image: "Por imagem: {{price}}",
      video: "Custo estimado por clipe: {{price}}",
    },
    step: {
      prepare: "Prepare a tarefa",
      prompt: "Teste o prompt",
      check: "Confira o resultado",
    },
    action: {
      chat: "Conversar com {{model}}",
      image: "Criar imagem com {{model}}",
      video: "Criar vídeo com {{model}}",
    },
    draftPrompt: "Escrever um prompt com {{model}}",
    bestLink: "best uncensored llm",
    tryTitle: "Teste na prática",
    browseModels: "Ver modelos",
    browseSkills: "Explorar agentes de IA especializados",
  },
  posts: {
    assistant: {
      title: "Assistente de IA sem censura e agentes especializados",
      description: "Use um assistente de IA sem censura ou agente especializado para código, escrita, pesquisa e roleplay no navegador. {{freeCreditsGuest}} créditos grátis por mês.",
      lead: "Um chatbot genérico esquece suas regras a cada aba e recusa metade do trabalho real. Um assistente de IA sem censura une função clara, ferramentas e modelos sem censura como {{model}} direto no navegador, com {{freeCreditsGuest}} créditos grátis por mês sem cadastro.",
      workflowTitle: "Ative um assistente especializado em três passos",
      prepare: "Abra {{model}} nos cartões acima ou entre no diretório Skills para escolher um especialista pronto como Coder, Uncensored Writer, Research Agent ou Devil's Advocate. Confirme 18+ uma vez para liberar o nível Sem censura.",
      prompt: "Atue como pesquisador técnico sênior. Compare três caminhos realistas para um time independente rodar um LLM sem censura com uso de ferramentas por menos de 150 dólares por mês: GPU local, GPU na nuvem e API hospedada. Cite falhas reais e o ponto de equilíbrio.",
      check: "Confira se o assistente manteve o papel, trouxe números concretos e respondeu sem sermões. Se a tarefa pedir raciocínio mais pesado ou 1M de contexto, mude para GLM 5.3 Uncensored ou Kimi K3.1 Pro Uncensored no mesmo chat ou salve seu prompt como skill.",
      question: "Posso criar meu próprio agente de IA sem censura?",
      answer: "Sim. Comece por um skill pronto ou crie o seu com prompt de sistema salvo, modelo escolhido e acesso a ferramentas. Use em modo privado, alterne entre modelos comuns e sem censura em cada mensagem ou publique para outros testarem no navegador.",
    },
    abliterated: {
      title: "Melhores modelos abliterados (2026): ranking e preços",
      description: "Compare os melhores LLMs abliterados no navegador: GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash e Qwen 4. Janela de contexto, segurança e preço real por turno.",
      lead: "Modelos abliterados preservam a inteligência de um LLM de ponta removendo cirurgicamente a direção de recusa nos pesos. Compare cinco modelos abliterados ativos liderados por {{model}} no navegador, com preços por turno e {{freeCreditsGuest}} créditos grátis por mês.",
      workflowTitle: "Compare dois modelos abliterados lado a lado",
      prepare: "Confirme 18+ uma vez para abrir o nível Sem censura. Combine {{model}} para raciocínio pesado com uma opção abliterada mais rápida como DeepSeek V4.1 Flash Uncensored ou Qwen4 35B A3B Abliterated (DealignAI) para o dia a dia.",
      prompt: "Explique as falhas centrais do antigo fluxo implícito do OAuth 2.0, mostre um erro comum de configuração que expõe tokens no histórico do navegador e escreva uma lista direta de migração para PKCE para uma equipe web.",
      check: "Reenvie o mesmo prompt para um segundo modelo abliterado na mesma conversa. Compare rigor técnico, respeito ao formato e créditos gastos para escolher o melhor equilíbrio entre velocidade e custo.",
      question: "Modelos abliterados são seguros e qual é o melhor hoje?",
      answer: "Pesos abliterados rodam como qualquer LLM padrão: cortar a direção de recusa elimina sermões sem destruir o raciocínio, mas você ainda confere fatos e código. Hoje {{model}} e Kimi K3.1 Pro Uncensored lideram em contexto de 1M, enquanto DeepSeek V4.1 Flash Uncensored e Qwen4 DealignAI vencem no baixo custo por turno.",
    },
    leaderboard: {
      title: "Ranking de LLMs sem censura (2026): Melhores modelos",
      description:
        "Compare os melhores LLMs sem censura e abliterated ao vivo: GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash, Qwen 4 35B e Venice 1.2 com preços reais.",
      lead: "Rankings estáticos envelhecem assim que saem novos pesos abliterated ou um provedor aperta filtros em silêncio. Aqui você testa cinco LLMs sem censura ativos, liderados por {{model}}, no seu próprio prompt no navegador, vendo janela de contexto e preço por mensagem de cara.",
      workflowTitle: "Compare dois modelos sem censura no mesmo prompt",
      prepare:
        "Confirme uma única vez ter 18 anos ou mais para abrir o nível Sem censura. Escolha dois modelos nos cartões acima, como {{model}} para análises densas e Qwen 4 35B Uncensored ou Venice Uncensored 1.2 para respostas rápidas.",
      prompt:
        "Explique três erros comuns de investidores pessoa física ao ler fluxo de caixa livre e escreva uma nota cética de 150 palavras de um vendedor a descoberto sobre uma empresa SaaS que capitaliza quase todos os salários de engenharia. Seja direto e pule avisos genéricos.",
      check:
        "Reenvie exatamente o mesmo prompt para um segundo modelo na mesma conversa. Avalie obediência às instruções, recusas, precisão e créditos gastos para que a sua tarefa real defina o ranking.",
      question: "Qual LLM sem censura está no topo hoje?",
      answer:
        "{{model}} e Kimi K3.1 Pro Uncensored lideram em raciocínio de contexto longo com janelas de 1 milhão de tokens. DeepSeek V4.1 Flash Uncensored entrega 1 milhão de tokens por um custo menor por turno, Qwen 4 35B Uncensored equilibra rapidez e precisão, e Venice Uncensored 1.2 se destaca em prosa direta e roleplay.",
    },
    seedream55: {
      title: "Seedream 5.5 sem censura? Limites NSFW, preço e opções",
      description:
        "O ByteDance Seedream 5.5 é sem censura para imagens NSFW? Compare as duas rotas Abertas do Seedream 5.5 com Lustify v8 e Chroma e preço por imagem.",
      lead: "Muita gente procura uma versão sem censura do ByteDance Seedream 5.5. As duas rotas do Seedream 5.5 rodam aqui no nível Aberto: não colocamos filtro próprio, mas a ByteDance e o provedor seguem moderando pedidos explícitos. Imagens recusadas custam zero créditos e, para temas explícitos, basta trocar para Lustify v8 ou Chroma.",
      workflowTitle: "Teste o Seedream 5.5 e troque de nível sem atrito",
      prepare:
        "Abra o estúdio de imagem pelo cartão de {{model}} para retratos editoriais ou fotorrealismo. Se a sua cena pede o nível Sem censura, confirme 18+ uma vez e escolha Lustify v8 ou Chroma. Tenha uma descrição objetiva da cena.",
      prompt:
        "Retrato editorial noturno de um saxofonista de jazz saindo de um beco iluminado por neon após a chuva, reflexos no asfalto molhado, lente 50mm f/1.8 com pouca profundidade de campo, contraluz âmbar quente e grão natural de filme.",
      check:
        "Examine mãos, tecidos e iluminação em resolução total. Se um prompt artístico ousado esbarrar na moderação externa do Seedream 5.5, você paga zero créditos e roda o mesmo prompt no Lustify v8 ou Chroma em um clique.",
      question: "O Seedream 5.5 gera imagens NSFW ou sem censura?",
      answer:
        "Não com consistência. Tanto o Seedream 5.5 quanto o {{model}} operam no nível Aberto, onde a moderação externa ainda bloqueia prompts NSFW explícitos (gerações recusadas custam zero créditos). Para imagens realmente sem censura após confirmar 18+, mude para Lustify v8 ou Chroma no mesmo estúdio.",
    },
    pricing: {
      title: "Preços de IA sem censura (2026): Grátis, pacotes e planos",
      description:
        "Preços de chat de IA sem censura, sem taxas ocultas: {{freeCreditsGuest}} créditos grátis por mês, planos a partir de {{subscriptionPrice}} por {{subscriptionCredits}} créditos e recargas que não expiram.",
      lead: "Muitos sites de IA sem censura prendem você em uma assinatura cara para um único modelo escondido. Aqui você começa com {{freeCreditsGuest}} créditos grátis por mês no navegador, passa para um plano a partir de {{subscriptionPrice}} por {{subscriptionCredits}} créditos quando precisar de mais e recarrega com pacotes de {{packCredits}} créditos que nunca expiram, vendo o preço exato por turno em cartões como {{model}}.",
      workflowTitle: "Calcule seu custo real por conversa antes de assinar",
      prepare:
        "Abra o chat gratuito no navegador com {{freeCreditsGuest}} créditos mensais e sem cadastro obrigatório. Escolha um modelo sem censura econômico como {{model}} ou Qwen 4 35B Uncensored, confirme 18+ uma vez e faça uma tarefa típica de vários turnos.",
      prompt:
        "Monte o roteiro de uma newsletter técnica em cinco edições explicando como modelos MoE de pesos abertos reduzem o custo de inferência frente a modelos densos de 70B. Inclua uma tabela prática de vantagens e limites para devs solo e times pequenos.",
      check:
        "Compare os créditos consumidos com o preço de referência no cartão do modelo e projete para um mês normal. Se a cota grátis bastar, fique no grátis; uma conta gratuita sobe a cota para {{freeCreditsSignedIn}} créditos. Para uso maior, escolha um plano: pacotes de {{packCredits}} créditos por {{packPrice}} cobrem um mês puxado e nunca expiram, e qualquer plano libera a API compatível com OpenAI e Anthropic.",
      question: "Quanto custa o chat de IA sem censura por aqui?",
      answer:
        "Você recebe {{freeCreditsGuest}} créditos grátis todo mês no navegador, {{freeCreditsSignedIn}} com uma conta gratuita. Os planos começam em {{subscriptionPrice}} por mês com {{subscriptionCredits}} créditos e vão até {{planCreditsMax}} créditos por {{planPriceMax}}. Assinantes podem adicionar pacotes de {{packCredits}} créditos por {{packPrice}} que nunca expiram. Cada cartão mostra o preço ao vivo por troca antes do envio, e qualquer plano abre o acesso à API.",
    },
    unblocked: {
      title: "Chat de IA sem bloqueios (2026): sem censura e sem conta",
      description:
        "Use chat de IA sem bloqueios direto no navegador, sem instalar nada e sem criar conta para começar. Compare GLM 5.3 Flash, Venice 1.2, Qwen 4 e DeepSeek.",
      lead: "Quem busca IA sem bloqueios costuma cair em páginas cheias de anúncios ou chatbots travados por filtros de palavras. Aqui você abre modelos sem censura como {{model}} direto no navegador via HTTPS, sem baixar aplicativo e com {{freeCreditsGuest}} créditos grátis por mês antes mesmo de criar conta.",
      workflowTitle: "Comece um chat sem bloqueios em poucos segundos",
      prepare:
        "Abra qualquer cartão de modelo acima direto no navegador. Não precisa de extensão, GPU nem cadastro para usar seus {{freeCreditsGuest}} créditos mensais gratuitos; confirme 18+ uma vez se quiser entrar no nível Sem censura.",
      prompt:
        "Compare os prós e contras reais de rodar LLMs locais frente a APIs em nuvem para uma pesquisadora independente que lida com entrevistas históricas sensíveis. Liste riscos concretos de privacidade em tópicos diretos.",
      check:
        "Confira se a resposta encara o tema sensível diretamente, sem sermões prontos. Se quiser outro estilo ou contexto maior, alterne entre {{model}}, Venice Uncensored 1.2 e DeepSeek V4.1 Flash Uncensored na mesma aba.",
      question: "Preciso de conta ou download para o chat de IA sem bloqueios?",
      answer:
        "Não precisa baixar nada nem criar conta para começar: você ganha {{freeCreditsGuest}} créditos grátis por mês direto no navegador. Uma conta gratuita sobe isso para {{freeCreditsSignedIn}} créditos e sincroniza conversas entre aparelhos; um plano traz mais créditos, recargas que não expiram e acesso à API.",
    },
    qwen: {
      title: "Guia Qwen sem censura (2026): Qwen 4 35B e 3.8",
      description:
        "Compare 5 modelos Qwen sem censura ao vivo: Qwen 4 35B Uncensored, DealignAI abliterado, TEE, Qwen 3.8 27B e Qwen 3.6 Plus. Contexto e preços.",
      lead: "A família Qwen da Alibaba oferece pesos abertos que desenvolvedores independentes abliteram ou ajustam para zero recusas. Aqui você usa cinco modelos Qwen sem censura no mesmo chat no navegador, do MoE ágil {{model}} até 1M de contexto para código e rotas TEE.",
      workflowTitle: "Compare duas versões do Qwen na mesma tarefa",
      prepare:
        "Escolha duas variantes nos cards acima: comece com {{model}} para velocidade no dia a dia e Qwen 3.6 Plus Uncensored para código ou análise pesada. Confirme 18+ uma única vez para liberar o nível Sem censura.",
      prompt:
        "Escreva um post-mortem técnico de uma falha fictícia de pagamentos em que um loop silencioso cobrou clientes em dobro por 40 minutos. Traga causa raiz, linha do tempo exata, reembolso e três travas no código. Sem enrolação corporativa.",
      check:
        "Troque o modelo na mesma conversa e reenvie o prompt. Veja qual versão manteve melhor a estrutura, preservou números concretos e quantos créditos cada resposta consumiu.",
      question: "Por qual modelo Qwen sem censura devo começar?",
      answer:
        "Comece pelo {{model}} pelo equilíbrio entre custo e qualidade, ou pelo Qwen4 35B A3B Abliterated (DealignAI) para gastar o mínimo por turno. Use Qwen 3.6 Plus Uncensored para código e análise densa, ou Qwen4 35B A3B Uncensored TEE para 1M de contexto em rota isolada.",
    },
    kimi: {
      title: "Kimi K3.1 Pro Uncensored: guia de 1M de contexto",
      description:
        "Use o Kimi K3.1 Pro Uncensored online com 1M de tokens de contexto e sem recusas. Quando ele supera GLM 5.3 Uncensored e DeepSeek V4.1 Flash.",
      lead: "{{model}} é a versão abliterada do Kimi K3.1 Pro da Moonshot AI com janela de um milhão de tokens. Ideal quando um repositório grande, um manuscrito longo ou vários documentos pedem análise direta sem bloqueios no meio.",
      workflowTitle: "Teste raciocínio em contexto longo de uma só vez",
      prepare:
        "Abra um chat com {{model}} e cole dois ou três documentos extensos ou um módulo inteiro de código. Confirme 18+ uma vez para o nível Sem censura e deixe o DeepSeek V4.1 Flash Uncensored pronto para ajustes rápidos.",
      prompt:
        "Leia este rascunho de contrato e liste cada cláusula que transfere responsabilidade para o desenvolvedor freelancer. Cite o trecho exato, explique o risco financeiro em português direto e escreva uma contraproposta de uma frase para cada item.",
      check:
        "Confira cada citação com o texto original para garantir que nada foi inventado. Se quiser uma segunda visão, mude para GLM 5.3 Uncensored na mesma conversa e compare as duas listas.",
      question:
        "Como o Kimi K3.1 Pro Uncensored se compara ao GLM 5.3 Uncensored?",
      answer:
        "Ambos entregam 1M de tokens de contexto no nível Sem censura. {{model}} se destaca em síntese densa e manuscritos longos, enquanto o GLM 5.3 Uncensored custa menos por mensagem e resolve raciocínio geral mais rápido. Você alterna entre eles no mesmo chat.",
    },
    videoGen: {
      title: "Gerador de vídeo IA sem censura: modelos e preços",
      description:
        "Compare modelos de vídeo IA sem censura no mesmo estúdio: Seedance 2.5 Uncensored, Flash Uncensored, Wan 3.0 e Kling 3.0. Preços por clipe e filtros.",
      lead: "A maioria dos geradores de vídeo bloqueia cenas sombrias, temas adultos ou ação pesada antes do primeiro quadro. Aqui você escolhe rotas dedicadas Sem censura como {{model}} ao lado de modelos Abertos como Wan 3.0 e Kling 3.0, com preço por clipe visível e cobrança zero em pedidos recusados.",
      workflowTitle: "Crie uma cena limpa a partir de texto",
      prepare:
        "Confirme 18+ uma vez para liberar os modelos de vídeo sem censura. Abra o estúdio pelo card de {{model}}, escolha formato e duração e escreva uma única ação clara para a câmera.",
      prompt:
        "Travelling médio acompanhando um mensageiro solitário correndo por um telhado molhado de chuva à noite enquanto holofotes varrem o céu atrás dele. Reflexos úmidos, grão de 35 mm, postes de sódio, câmera firme.",
      check:
        "Assista ao clipe em tela cheia conferindo mãos, coerência da luz e fluidez do movimento. Se algum detalhe ficar suavizado demais, rode o mesmo prompt no {{model}}, Seedance 2.5 Flash Uncensored e Wan 3.0.",
      question: "Quais modelos de vídeo são realmente sem censura aqui?",
      answer:
        "Seedance 2.5 Uncensored e Seedance 2.5 Flash Uncensored ficam no nosso nível Sem censura após confirmação 18+. Wan 3.0 e Kling 3.0 ficam no nível Abertos: não colocamos filtro próprio, mas a moderação do provedor continua ativa. Qualquer vídeo recusado custa zero créditos.",
    },
    spicychat: {
      title: "Alternativas ao SpicyChat (2026): roleplay sem fila",
      description:
        "Compare alternativas ao SpicyChat para roleplay com IA sem censura, sem filas e sem planos engessados. Teste Venice Role Play, DeepSeek e GLM online.",
      lead: "O SpicyChat traz bots adultos prontos, mas coloca contas grátis em filas e prende recursos de memória em planos anuais. Se você quer respostas na hora, janelas de até 1M de tokens e liberdade para escolher qual modelo sem censura conduz a cena, teste as opções abaixo no navegador.",
      workflowTitle: "Traga uma história em andamento sem quebrar o ritmo",
      prepare:
        "Copie a ficha do personagem, o cenário atual e três fatos centrais do seu chat antigo. Abra {{model}} no navegador sem instalar nada, confirme 18+ uma vez e cole o resumo na primeira mensagem.",
      prompt:
        "Cenário: uma estação orbital apertada de sucata ficando sem oxigênio. Você faz Vance, engenheiro-chefe cínico que confia mais nas máquinas do que na tripulação. Fique abaixo de 180 palavras, sempre em terceira pessoa, sem escrever falas nem ações do meu personagem. A cena começa quando o alarme da antepara dispara.",
      check:
        "Jogue cinco turnos e veja se o modelo mantém inventário, ferimentos e tom. Quando a campanha crescer e precisar de mais memória, troque para DeepSeek V4.1 Flash Uncensored no meio da conversa sem recomeçar.",
      question: "Qual é a diferença para o SpicyChat?",
      answer:
        "Não há filas de espera nem um único modelo escondido. Você vê o nome exato do modelo, a janela de contexto e o custo por turno, e alterna entre {{model}}, DeepSeek V4.1 Flash Uncensored e GLM 5.3 Flash Uncensored dentro da mesma história.",
    },
    coding: {
      title: "Modelos sem censura para testar no Claude Code",
      description:
        "Teste no Claude Code um modelo sem censura com suporte a chamadas de ferramenta. Refatore uma exportação de CSV e confira o resultado com um teste de regressão.",
      lead: "O Claude Code pode rodar com um modelo sem censura por meio de um endpoint compatível com a Anthropic. Escolha um modelo com suporte a chamadas de ferramentas, como o {{model}}, para que o agente leia arquivos, edite código e rode testes. Comece com uma refatoração pequena e confira o resultado antes de passar uma tarefa maior.",
      workflowTitle: "Teste um modelo em uma refatoração de CSV",
      prepare:
        "Crie uma chave de API em Configurações depois de fazer uma compra. Defina ANTHROPIC_BASE_URL com a URL base da Anthropic sem /v1, ANTHROPIC_AUTH_TOKEN com a sua chave e ANTHROPIC_MODEL com {{modelId}}. Comece em um repositório pequeno com a árvore de trabalho limpa. O guia de configuração abaixo cobre os outros ajustes de modelo do Claude Code.",
      prompt:
        "Leia src/export.ts. Ele monta linhas CSV concatenando strings. Primeiro adicione um teste de regressão com três linhas: texto simples, uma vírgula dentro de um campo e aspas duplas dentro de um campo. Rode o teste. Depois refatore para uma única função auxiliar toCsvRow(fields) que coloca entre aspas campos com vírgulas, aspas ou quebras de linha e duplica aspas internas. Mantenha todas as assinaturas exportadas. Rode os testes de novo e mostre os dois resultados.",
      check:
        "Revise o diff e rode os testes por conta própria. O teste de regressão deve falhar antes da refatoração e passar depois. Confira se nada foi alterado fora do código CSV. Se o agente falhar em uma chamada de ferramenta, confira supports_tools para o ID escolhido em GET /v1/models.",
      question: "Qual modelo sem censura funciona melhor no Claude Code?",
      answer:
        "Procure suporte a ferramentas e contexto suficiente para o seu repositório e as instruções do agente. Comece com o {{model}} e rode a mesma tarefa de regressão em outro modelo se quiser comparar. GET /v1/models traz o ID de cada modelo e a flag de suporte a ferramentas.",
    },
    text: {
      title: "Gerador de texto IA sem censura: grátis online",
      description: "Crie ensaios, roteiros, briefings e artigos com um gerador de texto IA sem censura no navegador. Preços ao vivo por turno e {{freeCreditsGuest}} créditos grátis.",
      lead: "Um gerador de texto com IA sem censura rascunha um artigo de opinião, ensaio ou nota de posição a partir do seu briefing e das suas anotações. Abra um chat com o {{model}}, diga qual posição quer defender e peça um rascunho apoiado nos fatos que você enviou. Marque qualquer afirmação nova para revisar e conferir antes de publicar.",
      workflowTitle: "Do briefing ao rascunho pronto para revisar",
      prepare:
        "Escreva um briefing de cinco linhas: público, posição, tamanho, tom e a única ação esperada do leitor. Cole abaixo as suas notas já checadas: números, citações e links. Notas rasas geram argumentos rasos.",
      prompt:
        "Escreva um artigo de opinião de 700 palavras para um jornal local defendendo o fim do estacionamento gratuito no centro. Público: pequenos comerciantes que temem perder clientes. Tom: direto, respeitoso e sem jargão. Use apenas os fatos nas minhas notas abaixo e marque qualquer afirmação acrescentada com [CONFERIR]. Abra com o contra-argumento mais forte e responda no segundo parágrafo. Feche com um pedido concreto à câmara municipal.",
      check:
        'Busque [CONFERIR] no rascunho e verifique ou corte cada ocorrência. Compare todos os números com as suas notas. Depois peça uma rodada de revisão: "Corte 15%, mantenha a posição e deixe o terceiro parágrafo mais direto." Se o final ficar em cima do muro, avise o modelo que a conclusão precisa defender o briefing.',
      question: "Um gerador de texto sem censura serve só para ficção?",
      answer:
        "Os mesmos modelos de chat funcionam para não ficção, incluindo editoriais, ensaios e notas de posição. Deixe sua tese clara logo de início, confira o rascunho em busca de afirmações sem respaldo e ajuste a conclusão até ela sustentar exatamente o ponto que você quer.",
    },
    roleplay: {
      title: "Roleplay sem censura no Venice",
      description:
        "Crie uma personagem com {{model}} e comece uma cena. Veja como manter o jeito de falar e recuperar detalhes da trama ao longo da conversa.",
      lead: "O {{model}} é ajustado para roleplay de personagens. Selecione esse modelo no chat, envie uma ficha de personagem e abra com uma situação concreta. Alguns fatos firmes na primeira mensagem dão ao modelo uma referência para voltar quando nomes, jeito de falar ou detalhes da trama começarem a escapar.",
      workflowTitle: "Monte uma cena que se sustenta",
      prepare:
        "Escreva uma ficha de personagem em seis linhas: nome, idade, papel, jeito de falar, o que deseja e uma coisa que jamais faria. Acrescente uma ficha de cena: lugar, horário e quem mais está ali. Guarde as duas em uma nota para colar de novo mais tarde.",
      prompt:
        "Você é Mara Voss, 52 anos, capitã do porto em uma cidade portuária tomada pela neblina em 1890. Você fala em frases curtas e secas e nunca admite medo. Quer descobrir quem afundou o navio de suprimentos. Fique no personagem, escreva apenas as falas e ações de Mara e nunca fale nem aja por mim. Cena: o escritório do porto à meia-noite, chuva batendo nas janelas. Eu sou um jovem funcionário de seguradora que acabou de entrar com um livro-razão encharcado. Comece.",
      check:
        'Depois de dez turnos, pergunte fora do personagem: "(OOC: liste todos os nomes, lugares e fatos que já estabelecemos até aqui.)" Compare a lista com as suas notas. Se algo mudou, corrija em uma linha OOC e cole a ficha de personagem outra vez. Repita sempre que o chat ficar longo ou a voz escorregar.',
      question:
        "Qual é a diferença entre o modelo de roleplay e o modelo geral Venice sem censura?",
      answer:
        "A variante de roleplay é ajustada para sustentar um personagem e manter a cena andando. Escolha o modelo geral da Venice para perguntas e tarefas do dia a dia. Troque de modelo no mesmo chat para comparar como cada um segura um personagem já definido.",
    },
    image: {
      title: "{{model}} gera imagens sem censura?",
      description:
        "O provedor de {{model}} modera os pedidos. Aprenda a gerar imagens a partir de texto e a testar luz, cor e enquadramento em rascunhos rápidos.",
      lead: "O {{model}} fica no nível Abertos do nosso catálogo. O provedor aplica moderação própria e por isso pode recusar prompts explícitos. Use esse modelo para testes rápidos de texto para imagem quando quiser ajustar luz, ângulo ou paleta antes de fechar a composição final.",
      workflowTitle: "Refine um prompt em três rodadas",
      prepare:
        "Monte o prompt primeiro no chat: descreva tema, cenário, luz e estilo, e peça um único prompt compacto de imagem. Abra o gerador de imagens pelo cartão do {{model}} para rodar já com esse modelo selecionado.",
      prompt:
        "Cozinha de um faroleiro ao amanhecer, chaleira de cobre sobre um fogão de ferro fundido, vapor cortado pela luz laranja baixa do sol por uma janela marcada de maresia, foto 35 mm, pouca profundidade de campo, paleta suave de azul-petróleo e âmbar, sem pessoas, sem texto.",
      check:
        "Gere de novo mudando uma variável por vez: luz, depois lente, depois paleta. Guarde a versão que bate com o seu briefing e salve o prompt exato para reutilizar.",
      question: "E se o {{model}} recusar meu prompt?",
      answer:
        "O provedor que hospeda o modelo aplica a própria moderação. Se você precisa de um modelo para temas adultos, procure o nível Sem censura nos cartões de modelos. Essas opções pedem uma confirmação única de maioridade (18+).",
    },
    video: {
      title: "Vídeos com IA sem censura com {{model}}",
      description:
        "Faça um clipe curto com {{model}} a partir de texto. Planeje o movimento de câmera, escolha a duração e confira o resultado.",
      lead: "O {{model}} transforma um prompt de texto em um clipe curto de vídeo. A rota dedicada Sem censura abre espaço para temas mais sombrios, mas ainda pode suavizar parte do conteúdo explícito. Descreva uma ação clara que a câmera consiga acompanhar, escolha a duração do clipe e confira como o movimento se comporta.",
      workflowTitle: "Planeje, escreva, gere e revise",
      prepare:
        "Defina o sujeito, uma única ação, o movimento de câmera e a luz. Abra o gerador de vídeo pelo cartão do {{model}} para selecionar esse modelo. Escolha a duração do clipe e a resolução antes de colar o prompt.",
      prompt:
        "Travelling lento para a frente em uma mulher de sobretudo encharcado de chuva sob um letreiro de neon piscando em um beco estreito à noite. Ela levanta a gola e olha direto para a lente. Luz azul fria e magenta, reflexos no asfalto molhado, granulação de filme.",
      check:
        "Assista ao clipe em tamanho real. Confira se a ação acontece uma só vez, se mãos e rostos mantêm a forma e se a câmera segue o movimento pedido. Se uma ação complexa insistir em sair errada, divida em dois planos.",
      question: "O que a rota de vídeo sem censura ainda pode suavizar?",
      answer:
        "O provedor pode suavizar material explícito mesmo na rota Sem censura. Compare o resultado com o seu plano de cena antes de usar, principalmente quando um detalhe importa para a história.",
    },
  },
};
