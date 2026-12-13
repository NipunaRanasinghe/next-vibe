import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Apelaciones de reembolsos por seguridad",
  customer: {
    title: "Apelaciones de reembolsos",
    description:
      "Consulta qué pagos se reembolsaron por motivos de seguridad y sigue el estado de tus apelaciones.",
    appeal: "Apelar este reembolso",
    decidedOn: "Decisión del {{date}}",
    identity: "Gestionar la verificación de identidad para la API",
  },
  submit: {
    title: "Apelar un reembolso",
    description:
      "Cuéntanos qué pasó. Omite los números de tarjeta y los documentos de identidad.",
    message: "¿Qué pasó?",
    send: "Enviar apelación",
    done: "Recibimos tu apelación.",
  },
  review: {
    title: "Apelaciones de reembolsos por seguridad",
    description:
      "Revisa las apelaciones de clientes cuyos pagos se reembolsaron por motivos de seguridad.",
    allStatuses: "Todos los estados",
    clearFilters: "Quitar filtros",
    empty: "No hay apelaciones que coincidan con los filtros.",
    customer: "ID de la cuenta",
    identity: "Verificación de identidad para la API",
    noIdentity: "Sin verificación registrada",
    submittedAt: "Recepción de la apelación",
    decidedAt: "Fecha de la decisión",
    reviewer: "ID de quien revisó la apelación",
    deletedReviewer: "Cuenta eliminada",
    decide: "Resolver apelación",
    decideDescription: "Deja constancia de la decisión y de sus motivos.",
    note: "Nota interna",
    noteHint:
      "Resume las pruebas que sustentan la decisión. Esta nota es de uso interno.",
    save: "Guardar decisión",
    saved: "Decisión guardada.",
  },
  fields: {
    transaction: "ID del pago",
    status: "Estado",
    page: "Página",
    more: "Más resultados",
    appealId: "ID de la apelación",
    decision: "Decisión",
  },
  status: {
    pending: "Pendiente de revisión",
    approved: "Aceptada",
    rejected: "Rechazada",
  },
  decision: {
    approve: "Aceptar apelación",
    reject: "Rechazar apelación",
  },
  paging: {
    previous: "Página anterior",
    next: "Página siguiente",
  },
  errors: {
    validation: "Revisa los campos e inténtalo de nuevo.",
    network: "Se perdió la conexión. Inténtalo de nuevo.",
    unauthorized: "Inicia sesión para continuar.",
    forbidden: "Necesitas permisos de administrador para revisar apelaciones.",
    notFound: "No encontramos esta apelación.",
    ineligible: "El reembolso de este pago no admite apelaciones.",
    selfReview: "Otro administrador debe revisar tu apelación.",
    conflict: "Ya hay una decisión registrada para esta apelación.",
    server: "No pudimos completar la solicitud. Inténtalo de nuevo.",
    unsaved: "Tienes cambios sin guardar.",
  },
};
