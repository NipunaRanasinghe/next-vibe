import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Privacidade bancária",
  description:
    "Separe as transações pessoais das empresariais antes de enviar os dados à contabilidade.",
  connection: "Conexão bancária",
  empty: "Nenhum item desta conexão aguarda revisão.",
  selectConnection:
    "Escolha uma conexão bancária para ver suas configurações de privacidade.",
  policy: "Configurações de privacidade",
  policyDescription:
    "Escolha quais dados bancários podem seguir para a contabilidade.",
  mode: "Modo",
  retention: "Prazo de retenção em dias",
  rules: "Regras",
  rulesUsed: "{{count}} de {{max}} regras em uso",
  rulesSearch: "Buscar regras",
  rulesPrevious: "Anterior",
  rulesNext: "Próxima",
  rulesPage: "Página {{page}} de {{pages}}",
  suggestions: "Sugestões de fornecedores",
  inbox: "Fila de revisão",
  decision: "Como tratar esta movimentação",
  decisionDescription:
    "Marque como empresarial para importar a movimentação ou como privada para apagar os dados.",
  operation: "Ação da regra",
  ruleField: "Campo a comparar",
  ruleMatch: "Tipo de correspondência",
  literal: "Texto literal",
  outcome: "Resultado",
  ruleSupplier: "Fornecedor para somar os valores (opcional)",
  chooseSupplier: "Escolher fornecedor",
  clearSupplier: "Limpar seleção de fornecedor",
  identity: "Identificação da movimentação",
  always: "Sempre aplicar esta decisão à mesma contraparte",
  apply: "Aplicar",
  saved: "Salvo",
  ruleSaved: "Regra salva",
  ruleFailed: "A movimentação foi salva, mas não foi possível salvar a regra.",
  addSuggestion: "Adicionar regra de movimentação empresarial",
  editPolicy: "Editar política",
  editRule: "Adicionar ou editar regra",
  approving: "Aguardando importação para a contabilidade",
  privateAction: "Pessoal",
  businessAction: "Empresa",
  expires: "Expira em {{date}}",
  businessExplanation:
    "No modo exclusivamente empresarial, novas movimentações sem regra correspondente seguem para a contabilidade.",
  privateExplanation:
    "No modo conta pessoal não há saldo bancário empresarial: pagamentos empresariais aprovados são lançados diretamente como aportes ou retiradas do titular.",
  modes: {
    mixed: "Conta de uso misto",
    business: "Conta de uso exclusivamente empresarial",
    private: "Conta pessoal (aportes/retiradas)",
  },
  outcomes: {
    business: "Empresarial",
    private: "Privada",
  },
  ruleFields: {
    counterparty: "Contraparte",
    iban: "IBAN",
    description: "Descrição",
  },
  matches: {
    equals: "Correspondência exata",
    contains: "Contém",
    startsWith: "Começa com",
  },
  operations: {
    policy: "Alterar política",
    set: "Adicionar ou substituir regra",
    remove: "Remover regra",
  },
  errors: {
    rulesFull:
      "Esta conexão já tem {{max}} regras. Remova as que não usa mais e depois adicione a nova.",
    forbidden: "Você não tem acesso a esta conexão bancária.",
    invalid: "Confira os campos e tente de novo.",
    conflict: "A movimentação mudou ou o comprovante expirou.",
    unavailable:
      "Não foi possível concluir a operação de privacidade bancária.",
    import: "Não foi possível importar a movimentação aprovada.",
  },
  firstSetupHint:
    "O filtro de privacidade está ligado. Movimentações que seguem suas regras de empresa vão para o razão. As desconhecidas esperam 30 dias na caixa de revisão e as pessoais são apagadas.",
  ruleLiteral: "Reconhecer por",
  ruleLiteralHint:
    "Encurte para a parte que sempre aparece, como UAI num pagamento com cartão.",
  autoMatched: "Conciliado com uma conta",
  progress: "{{done}} de {{total}} classificadas",
  sentToBooks: "{{name}} foi para a contabilidade",
  keptPrivate: "{{name}} ficou como pessoal, detalhes apagados",
  matchedBill: "conciliado com uma conta",
  inboxDone: "Nada mais para revisar",
  inboxDoneHint:
    "Novas movimentações desconhecidas chegam aqui após cada importação e ficam 30 dias.",
  unnamed: "Movimentação bancária",
  remember: "Lembrar da próxima vez",
  supplierSuggested: "Sugerido a partir do texto do banco.",
  laterAction: "Depois",
  upNext: "A seguir ({{count}})",
};
