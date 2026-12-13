import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  category: "Conta",
  title: "Confirme seu e-mail",
  titleShort: "Confirmar e-mail",
  description:
    "Confirme seu e-mail com o link que enviamos. Para reenviar o link, faça a solicitação sem token.",
  tag: "confirmar e-mail",
  token: {
    label: "Token de confirmação",
    description:
      "Use o token do link no e-mail de confirmação. Deixe em branco para reenviar o e-mail.",
    placeholder: "Token do e-mail",
  },
  response: {
    verified: "Confirmado",
    message: "Status",
    email: "E-mail",
    emailChanged: "E-mail alterado",
  },
  widget: {
    heroTitle: "Confirme seu e-mail",
    heroDescription: "Confirme seu endereço com um clique.",
    confirmButton: "Confirmar meu e-mail",
    confirming: "Confirmando...",
    doneTitle: "E-mail confirmado",
    doneDescription: "Pronto, seu endereço está confirmado.",
    resend: "Enviar um novo link",
    continue: "Continuar",
    changedTitle: "E-mail alterado",
    changedDescription:
      "Agora você entra com {{email}}. O endereço antigo saiu da sua conta.",
  },
  accountChallenge: {
    settings: "Configurações da conta",
    prompt:
      "Digite o código de seis dígitos que enviamos para {{email}}. Ele vale por 30 minutos. Você também pode confirmar pelo link do e-mail e entrar de novo.",
    mail: "Confirme este e-mail pelo link abaixo. Se estiver entrando na conta, você também pode digitar este código em até 30 minutos.",
    notice:
      "Confirme seu endereço {{email}}. Enquanto isso, você pode continuar usando sua conta.",
    undeliverable:
      "Não conseguimos entregar o e-mail para {{email}}. Se já entrou na conta, confira o endereço nas configurações. Você também pode falar com o suporte.",
    invalid:
      "O código está incorreto ou expirou. Confira o e-mail mais recente ou peça outro código.",
    cooldown: "Espere cinco minutos antes de pedir outro e-mail.",
    dismiss: "Dispensar",
  },
  creditsPrompt: {
    title: "Confirme seu e-mail para receber créditos grátis",
    description:
      "Clique no link que enviamos por e-mail para receber {{credits}} créditos grátis todo mês.",
    resend: "Reenviar link",
    sending: "Enviando...",
    sent: "Enviamos o link para {{email}}. Confira também a pasta de spam.",
  },
  email: {
    subject:
      "Confirme seu e-mail e receba {{credits}} créditos grátis na {{appName}}",
    title: "Confirme seu e-mail",
    previewText: "Um clique confirma seu e-mail e libera seus créditos grátis.",
    greeting: "Oi, {{name}}!",
    body: "Sua conta está pronta. Confirme este e-mail para receber {{credits}} créditos grátis todo mês. Você não precisa de cartão.",
    newsletter:
      "O mesmo clique confirma a assinatura da newsletter. Você recebe mais {{credits}} créditos grátis por mês enquanto a assinatura estiver ativa.",
    button: "Confirmar e receber meus créditos",
    reminder: {
      subject: "Seus {{credits}} créditos grátis esperam sua confirmação",
      previewText: "Clique no link para liberar seus créditos.",
      body: "Você criou sua conta na {{appName}} ontem. Falta só um clique para confirmar seu endereço e receber {{credits}} créditos grátis por mês.",
    },
    expiry:
      "O link vale por {{days}} dias. Se você não criou uma conta, ignore este e-mail.",
    signoff: "Equipe da {{appName}}",
  },
  emailTemplates: {
    name: "Confirmação de e-mail",
    description:
      "E-mail para confirmar o endereço após criar a conta ou sob solicitação",
    category: "Conta",
  },
  errors: {
    emailTaken:
      "Outra conta já usa este endereço. Seu e-mail continua o mesmo.",
    invalidToken:
      "O link de confirmação é inválido ou expirou. Peça outro nas configurações.",
    userNotFound: "Conta não encontrada.",
    failed: "Não foi possível confirmar o e-mail.",
    needLogin: "Entre para reenviar o e-mail de confirmação.",
    validation: {
      title: "Erro de validação",
      description: "Confira os dados e tente novamente",
    },
    unauthorized: {
      title: "Acesso não autorizado",
      description: "Entre para reenviar o e-mail de confirmação",
    },
    server: {
      title: "Erro no servidor",
      description: "Um erro no servidor impediu a confirmação",
    },
    unknown: {
      title: "Erro desconhecido",
      description: "Ocorreu um erro inesperado",
    },
    network: {
      title: "Erro de rede",
      description: "A conexão com a rede falhou",
    },
    forbidden: {
      title: "Acesso negado",
      description: "Você precisa de permissão para fazer isso",
    },
    notFound: {
      title: "Não encontrado",
      description: "Não foi possível encontrar a conta",
    },
    unsavedChanges: {
      title: "Alterações não salvas",
      description: "Você tem alterações não salvas",
    },
    conflict: {
      title: "Conflito",
      description: "Ocorreu um conflito",
    },
  },
  success: {
    title: "Pronto",
    description: "A confirmação do e-mail foi atualizada",
    verified: "Seu e-mail está confirmado.",
    alreadyVerified: "Seu e-mail já estava confirmado.",
    emailChanged: "Pronto. Seu e-mail agora é {{email}}.",
    sent: "Enviamos o e-mail de confirmação. Confira sua caixa de entrada.",
  },
};
