import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  confirm: {
    category: "Usuários",

    title: "Confirmar redefinição de senha",
    titleShort: "Confirmar redefinição",
    description: "Defina uma nova senha para confirmar a redefinição",
    tag: "Redefinição de senha",
    email: {
      title: "Senha redefinida",
      subject: "Senha redefinida no {{appName}}",
      previewText:
        "Sua senha no {{appName}} mudou. Entre na sua conta e converse com {{modelCount}} modelos de IA.",
      greeting: "Oi, {{name}}!",
      successMessage:
        "Sua senha foi redefinida. Agora é só entrar e continuar de onde parou.",
      loginButton: "Entrar no {{appName}}",
      promoText: "{{modelCount}} modelos de IA. Sem censura. Sem sermão.",
      securityWarning:
        "Não redefiniu sua senha? Fale com o suporte agora. Sua conta pode estar em risco.",
    },
    groups: {
      verification: {
        title: "Verificação",
        description: "Verifique o pedido de redefinição de senha",
      },
      newPassword: {
        title: "Nova senha",
        description: "Defina sua nova senha",
      },
    },
    fields: {
      token: {
        label: "Token de redefinição",
        description:
          "Token de redefinição de senha que você recebeu por e-mail",
        placeholder: "Digite o token de redefinição",
        help: "Procure o token de redefinição de senha no seu e-mail e digite aqui",
        validation: {
          required: "Informe o token de redefinição",
        },
      },
      email: {
        label: "Endereço de e-mail",
        description: "Seu endereço de e-mail",
        placeholder: "Digite seu endereço de e-mail",
        validation: {
          invalid: "Informe um endereço de e-mail válido",
        },
      },
      password: {
        label: "Nova senha",
        description: "Sua nova senha",
        placeholder: "Digite a nova senha",
        help: "Escolha uma senha forte com pelo menos 8 caracteres, incluindo letras, números e símbolos",
        validation: {
          minLength: "A senha precisa ter pelo menos 8 caracteres",
        },
      },
      confirmPassword: {
        label: "Confirmar senha",
        description: "Confirme sua nova senha",
        placeholder: "Digite a nova senha de novo",
        validation: {
          minLength: "A senha precisa ter pelo menos 8 caracteres",
        },
      },
    },
    validation: {
      passwords: {
        mismatch: "As senhas não coincidem",
      },
    },
    response: {
      title: "Resposta da redefinição de senha",
      description: "Resposta da confirmação de redefinição de senha",
      message: {
        label: "Mensagem",
        description: "Mensagem da resposta",
      },
      securityTip:
        "Para proteger melhor sua conta, vale ativar a autenticação de dois fatores",
      nextSteps: [
        "Entre com sua nova senha",
        "Atualize a senha salva no navegador",
        "Para aumentar a segurança, vale ativar a autenticação de dois fatores (2FA)",
      ],
    },
    errors: {
      title: "Erro na redefinição de senha",
      no_email: "Não encontramos nenhuma conta com esse e-mail",
      validation: {
        title: "Erro de validação",
        description: "Confira os dados e tente de novo",
        passwordsDoNotMatch: "As senhas não coincidem",
      },
      unauthorized: {
        title: "Autenticação necessária",
        description: "Token de redefinição inválido ou expirado",
      },
      internal: {
        title: "Erro no servidor",
        description: "Ocorreu um erro interno no servidor",
      },
      unknown: {
        title: "Erro desconhecido",
        description: "Ocorreu um erro desconhecido",
      },
      network: {
        title: "Erro de rede",
        description: "Erro de conexão com a rede",
      },
      forbidden: {
        title: "Acesso negado",
        description: "Você não tem permissão para realizar esta ação",
      },
      notFound: {
        title: "Não encontrado",
        description: "O token de redefinição expirou ou não foi encontrado",
      },
      unsaved: {
        title: "Alterações não salvas",
        description: "Há alterações não salvas",
      },
      conflict: {
        title: "Conflito",
        description: "Houve um conflito ao processar sua solicitação",
      },
    },
    success: {
      title: "Senha redefinida",
      description: "Sua senha foi redefinida",
      message: "Senha redefinida com sucesso",
      password_reset: "Sua senha foi redefinida",
    },
    actions: {
      requestNewLink: "Pedir um novo link",
    },
    emailTemplates: {
      confirm: {
        name: "E-mail de confirmação da redefinição de senha",
        description: "E-mail que o usuário recebe depois de redefinir a senha",
        category: "Autenticação",
        preview: {
          publicName: {
            label: "Nome público",
            description: "Nome do usuário que aparece publicamente",
          },
          userId: {
            label: "ID do usuário",
            description: "Identificador único do usuário",
          },
        },
      },
    },
  },
  request: {
    category: "Usuários",
    title: "Pedido de redefinição de senha",
    titleShort: "Redefinir senha",
    description: "Solicite a redefinição da senha",
    tag: "Redefinição de senha",
    ui: {
      title: "Redefina sua senha",
      subtitle:
        "Informe seu e-mail. Vamos enviar um link para você redefinir a senha.",
      sendResetLink: "Enviar link de redefinição",
      microsoftDelivery:
        "O e-mail para redefinir a senha pode não chegar ao Outlook ou Hotmail neste momento. Se não receber o link, escreva para {{email}}.",
      alreadyHaveAccount: "Já tem conta? Entre",
    },
    actions: {
      submitting: "Enviando...",
    },
    email: {
      title: "Redefina sua senha no {{appName}}",
      subject: "Pedido de redefinição de senha no {{appName}}",
      previewText:
        "Redefina sua senha do {{appName}}. O link vale por {{hours}} horas.",
      greeting: "Oi, {{name}}!",
      requestInfo:
        "Alguém pediu para redefinir a senha da sua conta no {{appName}}. Se foi você, clique no botão abaixo.",
      buttonText: "Redefinir minha senha",
      expirationInfo:
        "O link expira em {{hours}} horas. Se você não fez esse pedido, ignore o e-mail. Sua senha continua a mesma.",
      signoff: "Equipe do {{appName}}",
      promoText: "{{modelCount}} modelos de IA. Sem censura. Sem sermão.",
    },
    groups: {
      emailInput: {
        title: "Campo de e-mail",
        description:
          "Informe seu endereço de e-mail para receber as instruções de redefinição",
      },
    },
    fields: {
      email: {
        label: "E-mail",
        description: "Digite seu endereço de e-mail",
        placeholder: "you@example.com",
        help: "Digite o endereço de e-mail da sua conta",
        validation: {
          invalid: "Informe um endereço de e-mail válido",
        },
      },
    },
    response: {
      title: "Resposta do pedido de redefinição",
      description: "Resposta ao pedido de redefinição de senha",
      success: {
        message: "Link de redefinição de senha enviado",
      },
      deliveryInfo: {
        estimatedTime: "em até 5 minutos",
        expiresAt: "daqui a 4 horas",
      },
      nextSteps: {
        checkEmail: "Confira sua caixa de entrada e a pasta de spam",
        clickLink: "Clique no link de redefinição recebido por e-mail",
        createPassword: "Crie uma senha nova e segura",
      },
    },
    errors: {
      title: "Erro",
      validation: {
        title: "Erro de validação",
        description: "Os dados informados são inválidos",
      },
      unauthorized: {
        title: "Autenticação necessária",
        description: "Solicitação sem autorização",
      },
      internal: {
        title: "Erro interno",
        description: "Erro interno no servidor",
      },
      unknown: {
        title: "Erro desconhecido",
        description: "Ocorreu um erro desconhecido",
      },
      network: {
        title: "Erro de rede",
        description: "Erro de conexão com a rede",
      },
      forbidden: {
        title: "Acesso negado",
        description: "Você não tem acesso",
      },
      notFound: {
        title: "Não encontrado",
        description: "Recurso não encontrado",
      },
      unsaved: {
        title: "Alterações não salvas",
        description: "As alterações não foram salvas",
      },
      conflict: {
        title: "Conflito",
        description: "Houve um conflito de dados",
      },
      no_email: "Não encontramos nenhuma conta com esse e-mail",
      email_generation_failed: "Não foi possível gerar o e-mail",
    },
    success: {
      title: "Pedido enviado",
      description: "Pedido de redefinição de senha enviado",
    },
    post: {
      title: "Solicitação",
      description: "Endpoint da solicitação",
      form: {
        title: "Configuração da solicitação",
        description: "Configure os parâmetros da solicitação",
      },
      response: {
        title: "Resposta",
        description: "Dados retornados pela solicitação",
      },
      errors: {
        unauthorized: {
          title: "Autenticação necessária",
          description: "Você precisa se autenticar",
        },
        validation: {
          title: "Erro de validação",
          description: "Os parâmetros da solicitação são inválidos",
        },
        server: {
          title: "Erro no servidor",
          description: "Ocorreu um erro interno no servidor",
        },
        unknown: {
          title: "Erro desconhecido",
          description: "Ocorreu um erro desconhecido",
        },
        network: {
          title: "Erro de rede",
          description: "Ocorreu um erro de rede",
        },
        forbidden: {
          title: "Acesso negado",
          description: "Você não tem acesso",
        },
        notFound: {
          title: "Não encontrado",
          description: "Recurso não encontrado",
        },
        conflict: {
          title: "Conflito",
          description: "Houve um conflito de dados",
        },
      },
      success: {
        title: "Sucesso",
        description: "Operação concluída",
      },
    },
    emailTemplates: {
      request: {
        name: "E-mail com o pedido de redefinição de senha",
        description:
          "E-mail que o usuário recebe com o link para redefinir a senha",
        category: "Autenticação",
        preview: {
          publicName: {
            label: "Nome público",
            description: "Nome do usuário que aparece publicamente",
          },
          userId: {
            label: "ID do usuário",
            description: "Identificador único do usuário",
          },
          passwordResetUrl: {
            label: "URL de redefinição de senha",
            description: "URL para redefinir a senha",
          },
        },
      },
    },
  },
  validate: {
    category: "Usuários",

    title: "Validar token de redefinição de senha",
    titleShort: "Validar token",
    description: "Endpoint que valida o token de redefinição de senha",
    tag: "Validação da redefinição de senha",
    groups: {
      tokenInput: {
        title: "Validação do token",
        description: "Digite o token de redefinição de senha para validar",
      },
    },
    fields: {
      token: {
        label: "Token de redefinição",
        description: "Token de redefinição de senha recebido por e-mail",
        placeholder: "Digite o token de redefinição",
        help: "Digite o token que você recebeu por e-mail",
        validation: {
          required: "Informe o token de redefinição",
        },
      },
    },
    response: {
      title: "Resultado da validação",
      description: "Resposta da validação do token",
      valid: "Token válido",
      message: "Mensagem da validação",
      validationMessage: "Validação do token de redefinição concluída",
      userId: "ID do usuário",
      expiresAt: "Expiração do token",
      nextSteps: {
        item: "Próximas etapas após a validação",
        setPassword: "Agora você pode definir sua nova senha",
        choosePassword:
          "Escolha uma senha forte que você não use em outra conta",
      },
    },
    errors: {
      title: "Erro",
      validation: {
        title: "Erro de validação",
        description: "Falha na validação do token",
      },
      unauthorized: {
        title: "Autenticação necessária",
        description: "Token inválido ou expirado",
      },
      internal: {
        title: "Erro interno",
        description: "Ocorreu um erro interno no servidor",
      },
      unknown: {
        title: "Erro desconhecido",
        description: "Ocorreu um erro desconhecido",
      },
      network: {
        title: "Erro de rede",
        description: "Ocorreu um erro de rede",
      },
      forbidden: {
        title: "Acesso negado",
        description: "Você não tem acesso",
      },
      notFound: {
        title: "Não encontrado",
        description: "Token não encontrado",
      },
      unsaved: {
        title: "Alterações não salvas",
        description: "Há alterações não salvas",
      },
      conflict: {
        title: "Conflito",
        description: "Houve um conflito de dados",
      },
    },
    success: {
      title: "Token válido",
      description: "O token de redefinição de senha é válido",
    },
    post: {
      title: "Validar",
      description: "Endpoint de validação",
      form: {
        title: "Configuração da validação",
        description: "Configure os parâmetros de validação",
      },
      response: {
        title: "Resposta",
        description: "Dados retornados pela validação",
      },
      errors: {
        unauthorized: {
          title: "Autenticação necessária",
          description: "Você precisa se autenticar",
        },
        validation: {
          title: "Erro de validação",
          description: "Os parâmetros da solicitação são inválidos",
        },
        server: {
          title: "Erro no servidor",
          description: "Ocorreu um erro interno no servidor",
        },
        unknown: {
          title: "Erro desconhecido",
          description: "Ocorreu um erro desconhecido",
        },
        network: {
          title: "Erro de rede",
          description: "Ocorreu um erro de rede",
        },
        forbidden: {
          title: "Acesso negado",
          description: "Você não tem acesso",
        },
        notFound: {
          title: "Não encontrado",
          description: "Recurso não encontrado",
        },
        conflict: {
          title: "Conflito",
          description: "Houve um conflito de dados",
        },
      },
      success: {
        title: "Sucesso",
        description: "Operação concluída",
      },
    },
  },
  actions: {
    back: "Voltar",
    submit: "Enviar",
    submitting: "Enviando...",
  },
  success: {
    password_reset: "Sua senha foi redefinida.",
  },
  errors: {
    tokenValidationFailed: "Falha na validação do token",
    userLookupFailed: "Não foi possível consultar o usuário",
    tokenDeletionFailed: "Não foi possível excluir o token",
    userDeletionFailed: "Não foi possível excluir o usuário",
    resetFailed: "Não foi possível redefinir a senha",
    tokenCreationFailed: "Não foi possível criar o token de redefinição",
    noDataReturned: "O banco de dados não retornou dados",
    tokenInvalid: "O token de redefinição é inválido",
    tokenExpired: "O token de redefinição expirou",
    tokenVerificationFailed: "Falha na verificação do token",
    userNotFound: "Usuário não encontrado",
    passwordUpdateFailed: "Não foi possível atualizar a senha",
    passwordResetFailed: "Não foi possível redefinir a senha",
    requestFailed: "Falha no pedido de redefinição",
    emailMismatch: "O e-mail não corresponde",
    confirmationFailed: "Não foi possível confirmar a redefinição da senha",
  },
};
