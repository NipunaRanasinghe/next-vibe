import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Acesso à API",
  enums: {
    unlockSource: {
      noCardPayment: "Sem pagamento com cartão",
      waitingPeriod: "Prazo de espera cumprido",
      verified: "Documento verificado",
      admin: "Conta de administrador",
      locked: "Limitado",
    },
    verificationStatus: {
      pending: "Aguardando análise",
      approved: "Aprovado",
      rejected: "Recusado",
    },
    verificationKind: {
      idCheck: "Verificação de documento",
      appeal: "Pedido de revisão",
    },
    unlockHold: {
      paymentRisk: "Pagamento com cartão exige verificação de identidade",
      rejectedCheck: "Verificação recusada",
      awaitingCardPayment:
        "Após um reembolso: aguardando um novo pagamento com cartão",
    },
    documentType: {
      passport: "Passaporte",
      idCard: "RG ou carteira de identidade",
      drivingLicence: "Carteira de motorista",
    },
    rejectReason: {
      nameMismatch: "o nome não bate com o nome do pagamento com cartão",
      unreadable: "a foto está desfocada ou cortada e não dá para ler",
      notAnId:
        "o arquivo não é passaporte, identidade nem carteira de motorista",
      expired: "o documento está vencido",
      other: "não conseguimos confirmar os dados com essa foto",
    },
    decision: {
      approve: "Aprovar",
      reject: "Recusar",
    },
  },
  errors: {
    validation: {
      title: "Confira os dados",
      description: "Há campos vazios ou inválidos.",
    },
    unauthorized: {
      title: "Entre primeiro",
      description: "Entre na sua conta para ver ou liberar seu acesso à API.",
    },
    server: {
      title: "Deu erro do nosso lado",
      description: "Não conseguimos concluir. Tente de novo daqui a um minuto.",
    },
    unknown: {
      title: "Erro inesperado",
      description: "Algo deu errado. Tente de novo.",
    },
    network: {
      title: "Sem conexão",
      description: "Verifique sua conexão e tente de novo.",
    },
    forbidden: {
      title: "Não permitido",
      description: "Sua conta não pode fazer isso.",
    },
    notFound: {
      title: "Não encontrado",
      description: "Não encontramos esta conta ou esta verificação.",
    },
    conflict: {
      title: "Não é possível agora",
      description:
        "Isso conflita com o estado atual. Recarregue e tente de novo.",
    },
    unsaved: {
      title: "Alterações não salvas",
      description: "Envie ou descarte suas alterações primeiro.",
    },
  },
  status: {
    title: "Liberação da API",
    titleShort: "Liberar API",
    description:
      "Por que seu uso da API está limitado, quando ele é liberado e como liberar na hora com a verificação de documento.",
    response: {
      status: "Status da liberação",
    },
    success: {
      title: "Status carregado",
      description: "O status de liberação da sua API está atualizado.",
    },
    widget: {
      paymentRiskTitle: "Verifique sua identidade para usar a API",
      paymentRiskWhy:
        "Já usaram cartões roubados para comprar créditos. Por isso, para usar a API, você precisa passar pela verificação de identidade ou ter seu pedido de revisão aprovado, e pode continuar usando o chat aqui.",
      paymentRiskError:
        "Para evitar compras de créditos com cartões roubados, confirme sua identidade em {{url}}.",
      paymentRiskVerify: "Iniciar verificação de identidade",
      paymentRiskSupport: "Pedir ajuda com a verificação",
      lockedTitle: "Seu uso da API está limitado por enquanto",
      why: "Já usaram cartões roubados para comprar créditos, por isso o acesso completo à API fica disponível {{days}} dias após o primeiro pagamento com cartão. Uma verificação de identidade aprovada libera o acesso mais cedo.",
      meanwhile:
        "Enquanto você espera, a API e as instâncias conectadas compartilham um limite de {{cap}} créditos. Você pode continuar usando seus créditos no chat aqui.",
      usedInWindow:
        "{{spent}} de {{cap}} créditos usados pela API e pelas instâncias conectadas",
      trusted:
        "Mais {{credits}} créditos de pagamentos em cripto ou presentes, que a API pode usar sem limite.",
      unlocksAt: "Liberação automática em {{remaining}}, no dia {{date}}.",
      remainingDays: "{{count}} dias",
      remainingHours: "{{count}} hora(s)",
      whyNoId:
        "Já usaram cartões roubados para comprar créditos, por isso o acesso completo à API fica disponível {{days}} dias após o primeiro pagamento com cartão.",
      afterRefund:
        "Um pagamento desta conta foi reembolsado ou contestado. A API completa é liberada {{days}} dias depois do seu próximo pagamento com cartão. Pagamentos em cripto valem na API na hora.",
      rejectedHold:
        "Como sua verificação foi recusada, esta conta não é liberada sozinha. Você pode pedir que a gente revise essa decisão.",
      appealPending:
        "Você pediu uma revisão em {{date}}. Uma pessoa da nossa equipe vai ler o pedido e enviar o resultado por e-mail.",
      appealRejected: "Analisamos seu pedido e não podemos liberar a API.",
      appealRejectedReason:
        "Analisamos seu pedido e não podemos liberar a API: {{reason}}.",
      appealHint:
        "Deixamos passar alguma coisa? Conte para a gente o que precisamos saber, e alguém de nossa equipe vai analisar seu caso.",
      appealCta: "Pedir revisão",
      appealLater: "Você pode pedir outra revisão a partir de {{date}}.",
      idCheckSoon: "A verificação de documento chega em breve.",
      code: "Seu código para a selfie:",
      codeHow:
        "Escreva este código à mão num papel. Depois tire uma selfie segurando seu documento e o papel, com rosto, documento e código legíveis. Exemplo: um papel escrito {{example}} ao lado do seu passaporte.",
      codeExpires:
        "Válido até {{date}}. Depois disso você recebe um código novo.",
      pending:
        "Recebemos sua solicitação de verificação em {{date}}. Nossa assistente de IA Thea vai analisá-la, e vamos enviar o resultado por e-mail.",
      rejected: "Sua verificação de documento foi recusada: {{reason}}.",
      verifyCta: "Liberar agora com verificação de documento",
      unlockedTitle: "Acesso total à API",
      source: {
        noCardPayment:
          "Esta conta não tem pagamento com cartão, então não há nada para liberar.",
        waitingPeriod:
          "Liberado: seu primeiro pagamento com cartão tem mais de {{days}} dias.",
        verified: "Liberado pela sua verificação de documento aprovada.",
        appeal: "Liberado depois que analisamos seu pedido.",
        admin: "Conta de administrador: nunca tem limite.",
      },
      loading: "Carregando o status da sua API...",
      remoteRiskError:
        "Para evitar compras de créditos com cartões roubados, o provedor conectado pede que você confirme sua identidade em {{url}}.",
      remoteAllowanceError:
        "O provedor conectado limita o uso de créditos para evitar compras com cartões roubados, e os {{remaining}} créditos que restam nesse limite não cobrem esta solicitação ({{url}}).",
      remoteVerify: "Abrir verificação de identidade",
      remoteReviewPrivacy:
        "A assistente de IA Thea confere seu documento e sua selfie com os dados do pagamento e do código de uso único, e a decisão inicia a exclusão das fotos da caixa de e-mail de verificação.",
      remoteErrorWithPrivacy: "{{reason}} {{privacy}}",
      reviewPrivacy:
        "Nossa assistente de IA Thea confere seu documento e sua selfie com os dados do pagamento e do código de uso único. A decisão inicia a exclusão das fotos da nossa caixa de verificação, e você pode pedir uma revisão por uma pessoa da equipe.",
    },
  },
  submit: {
    title: "Libere a API com a verificação de documento",
    titleShort: "Verificar documento",
    description:
      "Verificamos documentos porque já usaram cartões roubados para comprar créditos. Nossa assistente de IA Thea confere o documento e a selfie com os dados do pagamento e do código, e a decisão inicia a exclusão das fotos da nossa caixa de verificação.",
    intro:
      "Verificamos documentos porque já usaram cartões roubados para comprar créditos. Envie uma foto do seu passaporte, da carteira de identidade ou da carteira de motorista e uma selfie com o documento e o código.",
    privacy: {
      title: "O que acontece com a sua foto",
      aiReview:
        "Nossa assistente de IA Thea confere o nome no documento com o do pagamento, compara seu rosto com a foto do documento e verifica o código escrito à mão. Depois ela decide se aprova a verificação.",
      provider:
        "A Anthropic (EUA) processa as fotos e os dados da verificação por IA, diretamente ou por meio da OpenRouter.",
      human:
        "Se a Thea recusar a verificação, você pode pedir que uma pessoa revise a decisão nesta página.",
      noStorage:
        "As fotos chegam à nossa caixa de e-mail de verificação. O registro da análise fica no banco de dados.",
      deletion:
        "A decisão inicia a exclusão do e-mail que contém as fotos da nossa caixa de verificação. Guardamos o registro e uma impressão digital do arquivo para identificar quando contas diferentes enviam o mesmo documento.",
      redact:
        "Você pode cobrir o número do documento. Deixe visíveis o nome, a foto, o tipo de documento e a data de validade.",
      linkPrefix: "Todos os detalhes:",
      link: "Política de privacidade, verificação de identidade para a API",
    },
    fields: {
      documentType: {
        label: "Documento",
        description: "Qual documento aparece na foto.",
      },
      document: {
        label: "Foto do documento",
        description:
          "JPG, PNG, WebP, HEIC ou PDF, até 8 MB. O lado com seu nome e sua foto.",
        validation: {
          required: "Adicione uma foto do documento.",
          tooLarge: "O arquivo tem mais de 8 MB.",
        },
      },
      selfie: {
        label: "Selfie com documento e código",
        description:
          "Você, segurando o documento ao lado de um papel com seu código de uso único da página de chaves de API escrito à mão. JPG, PNG, WebP ou HEIC, até 8 MB.",
        validation: {
          required: "Adicione a selfie com documento e código.",
        },
      },
      consent: {
        label:
          "Autorizo a assistente de IA Thea a verificar a foto do meu documento e os dados do pagamento e decidir se libera meu acesso à API. A Anthropic (EUA) processa as fotos e os dados da análise, e posso pedir que uma pessoa revise a decisão.",
        description:
          "Consentimento obrigatório nos termos dos arts. 6(1)(a) e 22(2)(c) do RGPD. Você pode retirar seu consentimento quando quiser.",
        validation: {
          required:
            "Marque a caixa para que Thea possa analisar seu documento.",
        },
      },
      biometricConsent: {
        label:
          "Autorizo a Thea a comparar meu rosto na selfie com a foto do documento. A comparação pode envolver dados biométricos.",
        description:
          "É preciso um consentimento separado (art. 9(2)(a) do RGPD). A decisão inicia a exclusão da selfie da caixa de e-mail de verificação.",
        validation: {
          required:
            "Marque a caixa para que Thea possa comparar sua selfie com o documento.",
        },
      },
    },
    response: {
      verificationId: "Verificação",
      status: "Status",
    },
    backButton: "Voltar",
    submitButton: {
      label: "Enviar para análise",
      loading: "Enviando...",
    },
    success: {
      title: "Documento enviado",
      description:
        "Nossa assistente de IA Thea compara as fotos com os dados do pagamento e do código. Vamos enviar o resultado por e-mail.",
    },
    done: "Valeu por enviar as fotos. Nossa assistente de IA Thea vai conferi-las com os dados do pagamento e do código, e vamos enviar o resultado por e-mail.",
    errors: {
      alreadyUnlocked:
        "Seu acesso à API já está liberado. Não precisa verificar documento.",
      alreadyPending:
        "Você já enviou um documento. Espere o resultado antes de mandar outro.",
      badDocument:
        "Não conseguimos ler este arquivo. Envie JPG, PNG, WebP, HEIC ou PDF de até 8 MB.",
      badSelfie:
        "Não conseguimos ler a selfie. Envie JPG, PNG, WebP ou HEIC de até 8 MB.",
      mailFailed:
        "Não conseguimos enviar suas fotos à caixa de e-mail de verificação. Tente de novo em alguns minutos.",
      disabled:
        "O envio do documento de identidade está indisponível no momento. Veja como prosseguir na página «Chaves de API».",
      useAppeal:
        "Sua verificação foi recusada. Em vez de enviar outra, peça uma revisão.",
      selfieRequired:
        "Adicione a selfie com o documento e o código escrito à mão. Precisamos das duas fotos.",
      codeExpired:
        "Seu código expirou. Recarregue a página para receber um novo e tire a selfie de novo.",
    },
  },
  appeal: {
    title: "Peça a revisão da sua verificação",
    titleShort: "Pedir revisão",
    description:
      "Verificamos documentos porque já usaram cartões roubados para comprar créditos. Se recusamos a verificação, você pode pedir que alguém da nossa equipe revise a decisão.",
    intro:
      "Verificamos documentos porque já usaram cartões roubados para comprar créditos. Conte para a gente o que precisamos saber, e alguém da nossa equipe vai avaliar seu pedido.",
    privacy: {
      decision:
        "Uma pessoa da nossa equipe decide sobre seu pedido de revisão. Se você enviar novas fotos, elas serão usadas para verificar o pagamento com cartão, e nossa assistente de IA Thea pode ajudar na comparação.",
      deletion:
        "A decisão inicia a exclusão das novas fotos da nossa caixa de verificação. Guardamos sua mensagem e o registro da análise, incluindo uma impressão digital do arquivo se você enviar um novo documento.",
    },
    fields: {
      message: {
        label: "Sua mensagem",
        description: "De 10 a 1.000 caracteres. O que precisamos saber?",
        placeholder: "O cartão é da minha esposa, nós dividimos esta conta.",
        validation: {
          tooShort: "Escreva pelo menos 10 caracteres.",
          tooLong: "Use no máximo 1.000 caracteres.",
        },
      },
      documentType: {
        label: "Documento (opcional)",
        description: "Qual documento aparece na nova foto.",
      },
      document: {
        label: "Nova foto de um documento (opcional)",
        description:
          "JPG, PNG, WebP, HEIC ou PDF, até 8 MB. Só se uma foto nova ajudar.",
      },
      consent: {
        label:
          "Autorizo a unbottled.ai a analisar minhas novas fotos e os dados do pagamento para atender ao meu pedido de revisão. Uma pessoa toma a decisão, e a assistente de IA Thea pode ajudar na comparação por meio da Anthropic (EUA).",
        description: "Obrigatório só se você anexar uma foto.",
      },
    },
    response: {
      verificationId: "Pedido de revisão",
      status: "Status",
    },
    backButton: "Voltar",
    submitButton: {
      label: "Enviar pedido",
      loading: "Enviando...",
    },
    success: {
      title: "Pedido enviado",
      description:
        "Uma pessoa da nossa equipe vai ler seu pedido e enviar o resultado por e-mail.",
    },
    done: "Agradecemos por contar o que aconteceu. Uma pessoa da nossa equipe vai avaliar seu pedido e enviar o resultado por e-mail.",
    errors: {
      notRejected:
        "Só dá para pedir revisão depois de uma verificação recusada.",
      alreadyPending:
        "Você já tem um pedido aguardando. Espere o resultado antes de enviar outro.",
      cooldown: "Você pode pedir outra revisão a partir de {{date}}.",
      documentDisabled:
        "O envio de fotos ainda não está disponível. Mande sua mensagem sem foto.",
      documentTypeRequired: "Escolha qual documento aparece na foto.",
      mailFailed:
        "Não conseguimos enviar seu pedido à caixa de e-mail de verificação. Tente de novo em alguns minutos.",
    },
  },
  review: {
    list: {
      title: "Verificações para analisar",
      titleShort: "Verificações",
      description:
        "Verificações de identidade e pedidos de revisão ajudam a evitar compras com cartões roubados. As fotos dos documentos e as selfies ficam na caixa de e-mail de verificação.",
      response: {
        pending: "Aguardando decisão",
      },
      success: {
        title: "Lista carregada",
        description: "Estas verificações aguardam decisão.",
      },
      widget: {
        empty: "Nenhuma verificação pendente.",
        submitted: "Enviado em {{date}}",
        selfie: "com selfie",
        sameDocument:
          "{{count}} outra(s) conta(s) enviaram exatamente este arquivo",
        approve: "Aprovar",
        reject: "Recusar",
        noDocument: "sem documento",
        message: "Mensagem: {{message}}",
        code: "código {{code}}",
      },
    },
    decide: {
      title: "Decidir uma verificação",
      titleShort: "Decidir",
      description:
        "Aprove ou recuse a verificação ou o pedido de revisão. Ao salvar a decisão, o sistema tenta apagar o e-mail e os anexos da caixa de verificação.",
      fields: {
        verificationId: {
          label: "Verificação",
          description: "O id que aparece no assunto do e-mail de análise.",
        },
        decision: {
          label: "Decisão",
          description: "Aprovar libera a API na hora.",
        },
        rejectReason: {
          label: "Motivo (em caso de recusa)",
          description:
            "Obrigatório numa verificação, opcional num pedido de revisão. Aparece para o usuário no e-mail com o resultado.",
        },
      },
      response: {
        status: "Status",
        decidedAt: "Decidido em",
        documentDeleted: "E-mail de análise apagado",
      },
      backButton: "Voltar",
      submitButton: {
        label: "Salvar decisão",
        loading: "Salvando...",
      },
      success: {
        title: "Decisão salva",
        description: "O usuário recebe um e-mail com o resultado.",
      },
      widget: {
        deleted:
          "Apagamos o e-mail de revisão e seus anexos da caixa de verificação.",
        notDeleted:
          "Não conseguimos confirmar que o e-mail saiu da caixa de verificação. Apague-o manualmente nessa caixa.",
      },
      errors: {
        reasonRequired: "Escolha um motivo para a recusa.",
        notPending: "Esta verificação não existe ou já foi decidida.",
      },
    },
  },
  mail: {
    approved: {
      subject: "Seu acesso à API foi liberado",
      greeting: "Olá, {{name}},",
      body: "Sua identidade foi verificada. Você já pode usar todos os seus créditos pela API.",
    },
    rejected: {
      subject: "Sua verificação de documento não foi aprovada",
      greeting: "Olá, {{name}},",
      body: "Não conseguimos aprovar a verificação porque {{reason}}.",
      next: "Na sua página de chaves de API você pode pedir que a gente revise essa decisão. Seus créditos continuam funcionando no chat.",
    },
    appealApproved: {
      subject: "Seu acesso à API está liberado",
      greeting: "Olá, {{name}},",
      body: "Aprovamos seu pedido de revisão. Você já pode usar todos os seus créditos pela API.",
    },
    appealRejected: {
      subject: "Seu pedido de revisão não foi aprovado",
      greeting: "Olá, {{name}},",
      body: "Analisamos seu pedido de revisão e não conseguimos liberar seu acesso à API.",
      reason: "Motivo: {{reason}}.",
      next: "Você pode enviar outro pedido a partir de {{date}} na sua página de chaves de API. Seus créditos continuam funcionando no chat.",
    },
    deleted:
      "Depois da decisão, apagamos a foto do seu documento e a selfie da nossa caixa de verificação.",
    link: "Suas chaves de API: {{url}}",
    idReview:
      "Pedimos para confirmar a identidade porque já usaram cartões roubados para comprar créditos. Nossa assistente de IA Thea conferiu o documento e a selfie com os dados do pagamento e do código de uso único.",
    appealReview:
      "Verificamos documentos porque já usaram cartões roubados para comprar créditos. Uma pessoa da nossa equipe analisou seu pedido de revisão.",
    appealPhotoReview:
      "Usamos as novas fotos que você enviou para conferir o pagamento com cartão.",
    deletionUnconfirmed:
      "Não conseguimos confirmar a exclusão da foto do seu documento e da selfie da nossa caixa de verificação.",
  },
};
