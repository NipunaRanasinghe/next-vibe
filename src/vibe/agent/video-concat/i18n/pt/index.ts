import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    video: "Vídeo",
    concat: "Juntar",
    ai: "IA",
  },
  post: {
    title: "Juntar clipes de vídeo",
    titleShort: "Juntar vídeos",
    dynamicTitle: "Juntar {{count}} clipes",
    description:
      "Processa de 1 a 20 clipes de vídeo em um único arquivo MP4, na ordem informada. Serve para transformar várias cenas geradas em um só vídeo. Passe videoUrls: os valores videoUrl exatos de clipes criados aqui ou enviados por este usuário (arquivos de outras pessoas e links externos são recusados). Clipes com os mesmos codecs e tamanho são juntados sem perda de qualidade; clipes diferentes são recodificados para H.264 + AAC no tamanho do primeiro clipe, com faixas pretas em vez de esticar a imagem. No máximo 30 minutos no total. Grátis. Retorna videoUrl, durationSeconds, clipCount e reencoded.",
    videoUrls: {
      label: "Clipes na ordem de reprodução",
      description:
        "Um link de vídeo por linha, o primeiro clipe no topo. Só os seus clipes: arquivos criados ou enviados nos seus chats ou no estúdio.",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "Recodificar o vídeo",
      description:
        "Refaz as marcações de tempo e gera um MP4 em H.264. Um clipe único sempre é recodificado.",
    },
    crf: {
      label: "Qualidade do vídeo (CRF)",
      description:
        "Opcional. 0 preserva a qualidade original e 51 é a qualidade mínima. O padrão é 23. Definir o valor recodifica o vídeo.",
    },
    backButton: {
      label: "Voltar",
    },
    submitButton: {
      label: "Juntar clipes",
      loadingText: "Juntando...",
    },
    response: {
      videoUrl: "Arquivo final",
      durationSeconds: "Duração em segundos",
      clipCount: "Clipes juntados",
      reencoded: "Recodificado",
    },
    errors: {
      validation_failed: {
        title: "Confira os clipes",
        description: "Informe de 1 a 20 links de clipes.",
      },
      network_error: {
        title: "Erro de rede",
        description: "Não foi possível acessar o servidor.",
      },
      unauthorized: {
        title: "Login necessário",
        description: "Entre para juntar clipes de vídeo.",
      },
      forbidden: {
        title: "Não permitido",
        description: "Você não tem permissão para usar esta ferramenta.",
      },
      not_found: {
        title: "Clipe não encontrado",
        description: "Um dos clipes não existe ou não é seu.",
      },
      server_error: {
        title: "Erro no servidor",
        description: "Algo deu errado ao juntar os clipes.",
      },
      unknown_error: {
        title: "Erro desconhecido",
        description: "Não foi possível juntar os clipes.",
      },
      unsaved_changes: {
        title: "Alterações não salvas",
        description: "Salve suas alterações primeiro.",
      },
      conflict: {
        title: "Conflito",
        description: "Outra solicitação alterou isto ao mesmo tempo.",
      },
      clipUnavailable:
        "Não foi possível abrir o clipe {{position}}. Use a videoUrl exata de um clipe que você criou ou enviou aqui.",
      notVideo:
        "O clipe {{position}} não é um arquivo de vídeo que esta ferramenta consegue ler. Use clipes MP4.",
      tooLong:
        "O vídeo final teria {{minutes}} minutos. O limite é de {{limit}} minutos.",
      tooLarge:
        "Os clipes somam mais de {{limit}} MB. Junte menos clipes de uma vez.",
      ffmpegMissing:
        "A junção de vídeos ainda não está configurada neste servidor (falta o ffmpeg).",
      joinFailed:
        "Não foi possível juntar os clipes. Tente de novo ou junte menos clipes.",
      storeFailed: "Não foi possível salvar o vídeo final. Tente de novo.",
    },
    success: {
      title: "Vídeo pronto",
      description: "Seus clipes agora são um só vídeo.",
    },
  },
  widget: {
    clips: "{{count}} clipes",
    duration: "{{minutes}}:{{seconds}}",
    free: "Grátis",
    download: "Baixar",
    joining: "Juntando seus clipes...",
    copied: "Juntado sem recodificar",
    reencoded: "Recodificado para H.264 + AAC",
  },
};
