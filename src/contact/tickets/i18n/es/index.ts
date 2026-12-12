import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    supportTickets: "Tickets de soporte",
    bugReports: "Reportes de errores",
    featureRequests: "Sugerencias de funciones",
    supportQueue: "Cola de soporte",
  },

  enums: {
    assignee: {
      me: "Asignados a mí",
      unassigned: "Sin asignar",
    },
    category: {
      bug: "Error",
      featureRequest: "Sugerencia de función",
      question: "Pregunta",
      billing: "Facturación",
      other: "Otro",
    },
    author: {
      user: "Cliente",
      support: "Soporte",
      note: "Nota interna",
    },
    replyKind: {
      reply: "Respuesta al cliente",
      note: "Nota interna",
      userEmail: "Correo del cliente",
    },
  },

  /** Contact status values, labelled in this scope too. */
  status: {
    new: "Abierto",
    inProgress: "En progreso",
    waitingForUser: "Esperando al cliente",
    resolved: "Resuelto",
    closed: "Cerrado",
  },
  /** Contact priority values, labelled in this scope too. */
  priority: {
    low: "Baja",
    medium: "Media",
    high: "Alta",
    urgent: "Urgente",
  },
  /** Contact form subjects, labelled in this scope too. */
  subject: {
    helpSupport: "Ayuda y soporte",
    generalInquiry: "Consulta general",
    technicalSupport: "Problema técnico",
    accountQuestion: "Pregunta sobre la cuenta",
    billingQuestion: "Pregunta sobre facturación",
    salesInquiry: "Consulta comercial",
    featureRequest: "Sugerencia de función",
    bugReport: "Informe de error",
    feedback: "Comentarios",
    complaint: "Reclamación",
    partnership: "Colaboración",
    other: "Otro",
  },

  fields: {
    assignee: "Asignado a",
    supportAgents: "Equipo de soporte",
    accessToken: {
      label: "Token de acceso",
      description:
        "Viene del enlace al ticket en un correo de soporte. Abre solo este ticket sin iniciar sesión.",
    },
    id: "ID",
    ticketId: {
      label: "Ticket",
      description: "Referencia del ticket, como T-42, o el ID del ticket.",
      placeholder: "T-42",
    },
    ticketRef: "Ticket",
    ticketUrl: "Enlace al ticket",
    title: "Título",
    category: "Categoría",
    status: "Estado",
    priority: "Prioridad",
    subject: "Asunto del formulario de contacto",
    messageCount: "Mensajes",
    lastMessagePreview: "Último mensaje",
    lastMessageAuthor: "Último de",
    lastActivityAt: "Última actividad",
    createdAt: "Abierto el",
    authorType: "De",
    authorName: "Nombre",
    body: "Mensaje",
    emailDelivered: "Correo entregado",
    sourceMailbox: "Buzón",
    requesterName: "Cliente",
    requesterEmail: "Correo",
    isGuest: "Invitado",
    waitingOnSupport: "Pendiente de respuesta",
    userId: "ID de usuario",
    leadId: "ID del contacto",
    locale: "Idioma",
    page: "Enviado desde la página",
  },

  list: {
    title: "Mis tickets de soporte",
    titleShort: "Tickets de soporte",
    description:
      "Tus reportes de errores, sugerencias y preguntas a soporte, con su estado y la última respuesta. Mira aquí las respuestas en vez de buscarlas en tu correo.",
    openCount: "Tickets abiertos",
    status: {
      label: "Estado",
      description: "Muestra solo los tickets con estos estados.",
      placeholder: "Todos los estados",
    },
    success: {
      title: "Tickets cargados",
      description: "Tus tickets de soporte están al día.",
    },
  },

  detail: {
    title: "Ticket de soporte",
    titleShort: "Ticket",
    description:
      "Uno de tus tickets de soporte con la conversación completa: tus mensajes y cada respuesta de soporte.",
    success: {
      title: "Ticket cargado",
      description: "Aquí tienes la conversación completa.",
    },
  },

  reply: {
    title: "Responder a un ticket de soporte",
    titleShort: "Responder",
    description:
      "Añade un mensaje a uno de tus tickets. Si estaba resuelto o cerrado, se vuelve a abrir y soporte recibe tu mensaje.",
    message: {
      label: "Mensaje",
      description: "Lo que quieres decirle a soporte.",
      placeholder: "Escribe tu respuesta…",
    },
    response: {
      success:
        "Tu mensaje está en el ticket {{ticketRef}}. Soporte ya lo tiene.",
    },
    success: {
      title: "Mensaje enviado",
      description: "Soporte ya tiene tu mensaje.",
    },
  },

  resolve: {
    title: "Marcar un ticket de soporte como resuelto",
    titleShort: "Marcar como resuelto",
    description:
      "Confirma que uno de tus tickets de soporte está resuelto. Pasa a resuelto; si vuelves a escribir, se abre de nuevo.",
    response: {
      success:
        "El ticket {{ticketRef}} está resuelto. Escribe en él cuando quieras y se vuelve a abrir.",
    },
    success: {
      title: "Ticket resuelto",
      description:
        "Nos alegra que funcione. El ticket queda cerrado como resuelto.",
    },
  },

  autoResolve: {
    title: "Resolver solos los tickets sin respuesta",
    titleShort: "Autorresolver tickets",
    description:
      "Marca como resueltos los tickets que esperan al cliente y llevan 7 días sin respuesta. Si el cliente escribe después, se vuelven a abrir. Se ejecuta a diario.",
    dryRun: {
      label: "Simulación",
      description: "Solo cuenta los tickets pendientes, sin cambiar nada.",
    },
    resolved: "Resueltos",
    due: "Pendientes",
    success: {
      title: "Revisión terminada",
      description: "Los tickets sin respuesta están resueltos.",
    },
    taskName: "Tickets de soporte: resolución automática",
    taskDescription:
      "A diario: resuelve los tickets que llevan 7 días esperando al cliente sin respuesta.",
  },

  notes: {
    feedbackNoAccount:
      "Este ticket no tiene cuenta, así que no se concedieron los 800 créditos por comentarios. Pide el correo de la cuenta y concédelos a mano.",
  },
  mailSync: {
    reviewedMatches:
      "Coincidencias revisadas (un ticket y un Message-ID por línea)",
    title: "Guardar en los tickets las respuestas del buzón",
    titleShort: "Sincronizar correo de tickets",
    description:
      "Lee la carpeta de enviados y la bandeja de entrada de los buzones de soporte y guarda en el ticket cada correo entre soporte y su cliente: respuestas escritas desde un programa de correo y lo que el cliente contesta. Primero busca la referencia [#T-42] o el hilo del correo; si no, la dirección del cliente mientras el ticket sigue abierto. Un ticket nuevo pasa a esperar al cliente. Solo lectura, cada 5 minutos. Sube los días para recuperar tickets antiguos.",
    dryRun: {
      label: "Simulación",
      description: "Solo informa de lo que se guardaría. No cambia nada.",
    },
    days: {
      label: "Días hacia atrás",
      description:
        "Cuántos días hacia atrás se leen ambas carpetas. 2 en la ejecución normal, más para recuperar tickets antiguos.",
    },
    mailboxes: "Buzones",
    listed: "Correos encontrados",
    repliesFiled: "Respuestas guardadas",
    answersFiled: "Respuestas de clientes guardadas",
    alreadyOnTicket: "Ya estaban en el ticket",
    feedbackCreditsGranted: "Créditos por comentarios concedidos",
    ticketRefs: "Tickets",
    failedMailboxes: "Buzones no disponibles",
    success: {
      title: "Buzones sincronizados",
      description: "Cada respuesta al cliente está en su ticket.",
    },
    taskName: "Tickets de soporte: sincronizar respuestas del buzón",
    taskDescription:
      "Cada 5 minutos: guarda en sus tickets las respuestas enviadas desde los buzones de soporte y lo que los clientes contestan.",
    errors: {
      notConfigured: "Esta instancia no tiene buzón de soporte configurado.",
      mailbox:
        "No se pudieron leer los buzones de soporte. Revisa el registro de errores.",
    },
  },
  mailIntake: {
    title: "Guardar en los tickets las respuestas por correo",
    titleShort: "Correo de tickets",
    description:
      "Lee los correos no leídos del buzón de soporte que llevan una referencia de ticket como [#T-42]. Si el remitente es el cliente del ticket, el texto nuevo se guarda como su mensaje, el ticket se reabre y el correo queda como leído. Los demás correos siguen sin leer. Se ejecuta cada 5 minutos.",
    dryRun: {
      label: "Simulación",
      description: "Solo informa de lo que se guardaría. No cambia nada.",
    },
    limit: {
      label: "Correos por ejecución",
      description:
        "Cuántos de los correos de tickets no leídos más recientes lee cada ejecución.",
    },
    scanned: "Correos leídos",
    filed: "Guardados en tickets",
    skipped: "Siguen sin leer",
    ticketRefs: "Tickets",
    success: {
      title: "Buzón revisado",
      description: "Las respuestas de los clientes están en sus tickets.",
    },
    taskName: "Tickets de soporte: guardar respuestas por correo",
    taskDescription:
      "Cada 5 minutos: guarda en sus tickets las respuestas de los clientes que llegan al buzón de soporte.",
    errors: {
      notConfigured: "Esta instancia no tiene buzón de soporte configurado.",
      mailbox:
        "No se pudo leer el buzón de soporte. Revisa el registro de errores.",
    },
  },
  admin: {
    list: {
      title: "Cola de soporte",
      titleShort: "Cola de soporte",
      description:
        "Todos los tickets del formulario de contacto y de la herramienta de contacto de la IA. Filtra por estado, categoría y prioridad; abre uno para responder.",
      countsByStatus: "Tickets por estado",
      summary:
        "{{open}} abiertos · {{waiting}} esperando al cliente · {{done}} cerrados",
      empty: "Ningún ticket coincide con estos filtros.",
      search: {
        label: "Buscar",
        description: "Nombre, correo, texto del mensaje o número de ticket.",
        placeholder: "T-42, nombre o texto…",
      },
      category: {
        label: "Categoría",
        description: "Muestra solo estas categorías.",
        placeholder: "Todas las categorías",
      },
      priority: {
        label: "Prioridad",
        description: "Muestra solo estas prioridades.",
        placeholder: "Todas las prioridades",
      },
      assignee: {
        label: "Responsable",
        description: "Muestra los tickets asignados a ti o a nadie.",
        placeholder: "Cualquiera",
      },
      presets: {
        mine: "Mis tickets",
        unassigned: "Sin asignar",
        needsReply: "Pendientes de respuesta",
        waiting: "Esperando al cliente",
        bugs: "Errores",
        features: "Sugerencias de funciones",
      },
      success: {
        title: "Cola cargada",
        description: "La cola de soporte está al día.",
      },
    },
    detail: {
      title: "Ticket de soporte (vista de soporte)",
      titleShort: "Ticket",
      description:
        "Un ticket tal como lo ve soporte: datos del cliente, la conversación completa y las notas internas.",
      success: {
        title: "Ticket cargado",
        description: "Aquí tienes la conversación y las notas.",
      },
    },
    update: {
      assignee: {
        description:
          "Admin de soporte responsable del ticket. Vacío lo deja sin asignar. La primera respuesta a un ticket sin asignar se lo asigna a quien responde.",
      },
      title: "Actualizar un ticket de soporte",
      titleShort: "Actualizar ticket",
      description:
        "Cambia el estado, la prioridad o la categoría de un ticket.",
      status: {
        description: "Nuevo estado. El cliente lo ve en su ticket.",
      },
      priority: {
        description: "Qué tan urgente es para soporte.",
      },
      category: {
        description: "Error, sugerencia, pregunta, facturación u otro.",
      },
      success: {
        title: "Ticket actualizado",
        description: "Cambio guardado.",
      },
    },
    reply: {
      title: "Responder a un ticket de soporte (soporte)",
      titleShort: "Respuesta de soporte",
      description:
        "Responde al ticket de un cliente: la respuesta se guarda en el ticket y se le envía por correo con un enlace. Usa el tipo 'nota' para una nota interna, o 'correo del cliente' para archivar un correo que envió el cliente. El correo sale del buzón de soporte, así que la respuesta del cliente vuelve a soporte. Soporte responde los tickets con esta herramienta.",
      body: {
        label: "Mensaje",
        description: "Respuesta, nota o el texto del correo del cliente.",
        placeholder: "Escribe la respuesta…",
      },
      kind: {
        label: "Tipo",
        description:
          "La respuesta se envía al cliente por correo. La nota interna se queda en soporte. Correo del cliente archiva un correo que él envió.",
      },
      status: {
        label: "Estado después",
        description:
          "Déjalo vacío: una respuesta pone 'esperando al cliente', un correo del cliente archivado reabre el ticket y una nota mantiene el estado.",
      },
      skipFeedbackCredits: {
        label: "Sin créditos por feedback (spam o duplicado)",
        description:
          "Los informes de errores y las peticiones de funciones de usuarios con cuenta reciben 800 créditos con la primera respuesta. Márcalo si es spam o un duplicado.",
      },
      feedbackCredits: "Créditos por feedback otorgados",
      response: {
        mailed:
          "Respuesta guardada en {{ticketRef}} y enviada al cliente por correo.",
        noAddress:
          "Respuesta guardada en {{ticketRef}}. El cliente no dejó correo, así que solo la verá en el ticket.",
        mailFailed:
          "Respuesta guardada en {{ticketRef}}, pero el correo al cliente falló. Revisa el registro de errores y vuelve a enviarlo.",
        note: "Nota interna guardada en {{ticketRef}}.",
        userEmail: "Correo del cliente archivado en {{ticketRef}}.",
      },
      success: {
        title: "Guardado en el ticket",
        description: "El mensaje está en el ticket.",
      },
    },
  },

  widget: {
    customerSupportActivity: "Consultas de soporte",
    unassigned: "Nadie",
    assigneeMe: "{{name}} (yo)",
    loading: "Cargando ticket…",
    you: "Tú",
    supportBy: "Soporte · {{name}}",
    noteBy: "Nota interna · {{name}}",
    waitingForYou: "Esperando tu respuesta",
    waitingHint:
      "Soporte ya respondió. Si aún no está resuelto, responde abajo y el ticket se vuelve a abrir.",
    markSolved: "Ya está resuelto",
    autoResolveHint:
      "Si no respondes en {{days}} días, se cierra como resuelto.",
    backToList: "Todos los tickets",
    openedOn: "Abierto el {{date}}",
    send: "Enviar",
    sending: "Enviando…",
    save: "Guardar",
    saving: "Guardando…",
    replyHint: "Soporte ve tu respuesta al instante.",
    reopenHint: "Este ticket está cerrado. Si respondes, se vuelve a abrir.",
    filters: {
      all: "Todos",
      open: "Abiertos",
      waiting: "Esperan tu respuesta",
      done: "Cerrados",
    },
    newTicket: "Nuevo ticket",
    emptyTitle: "Aún no tienes tickets de soporte",
    emptyHint:
      "Aquí aparecen los errores, sugerencias y preguntas que envías a soporte, con cada respuesta.",
    openTicket: "Abrir ticket {{ticketRef}}",
    guest: "Invitado",
    noEmail: "Sin correo",
    noPriority: "Sin prioridad",
    account: "Cuenta",
    requester: "Cliente",
    triage: "Clasificación",
    mailDelivered: "Enviado al cliente por correo",
    mailFailed: "Falló el correo al cliente",
    sentByMail: "Enviado por correo desde {{mailbox}}",
    receivedByMail: "Recibido por correo en {{mailbox}}",
    composer: {
      reply: {
        placeholder: "Responde al cliente…",
        send: "Enviar respuesta",
        hint: "Se envía a {{email}} y queda en el ticket.",
        noEmail:
          "No hay correo registrado: el cliente solo lo verá en el ticket.",
      },
      note: {
        placeholder: "Nota para el equipo de soporte…",
        send: "Guardar nota",
      },
      userEmail: {
        placeholder: "Pega el correo del cliente…",
        send: "Archivar correo del cliente",
      },
    },
  },

  email: {
    reply: {
      subject: "{{tag}} Re: {{title}}",
      title: "Soporte respondió al ticket {{ticketRef}}",
      previewText: "Nueva respuesta en: {{title}}",
      greeting: "Hola, {{name}}:",
      intro: "Soporte respondió a tu ticket {{ticketRef}} ({{title}}):",
      cta: "Ver tu ticket",
      answerHint:
        "Responde en la página del ticket o contesta a este correo sin quitar el número de ticket del asunto.",
    },
    userMessage: {
      subject: "{{tag}} Nuevo mensaje de {{name}}: {{title}}",
      title: "Nuevo mensaje en el ticket {{ticketRef}}",
      previewText: "{{name}} escribió en su ticket",
      intro: "{{name}} añadió un mensaje al ticket {{ticketRef}} ({{title}}):",
      cta: "Abrir el ticket",
    },
  },

  emailTemplates: {
    category: "Tickets de soporte",
    reply: {
      name: "Respuesta a ticket de soporte",
      description:
        "La respuesta de soporte a un cliente, con el enlace al ticket y su número en el asunto.",
    },
    userMessage: {
      name: "Ticket de soporte: nuevo mensaje del cliente",
      description:
        "Avisa a soporte de que un cliente añadió un mensaje a su ticket.",
    },
  },

  errors: {
    assigneeNotSupport:
      "Solo un admin de soporte puede ser responsable de un ticket.",
    ticketNotFound: "No hay ningún ticket {{ticketId}} en esta cuenta.",
    database: "No se pudo leer ni guardar el ticket: {{error}}",
    messageNotSaved: "El mensaje no se guardó. Inténtalo de nuevo.",
    nothingToUpdate:
      "Indica un estado, una prioridad o una categoría para cambiar.",
    validation: {
      title: "Revisa los datos",
      description: "Faltan campos o alguno no es válido.",
    },
    network: {
      title: "Problema de conexión",
      description: "La solicitud no llegó al servidor. Inténtalo de nuevo.",
    },
    unauthorized: {
      title: "Inicia sesión",
      description: "Inicia sesión para ver tus tickets de soporte.",
    },
    forbidden: {
      title: "Sin permiso",
      description: "Tu cuenta no puede abrir esto.",
    },
    notFound: {
      title: "Ticket no encontrado",
      description: "Este ticket no existe o es de otra persona.",
    },
    serverError: {
      title: "Error del servidor",
      description: "Algo falló de nuestro lado. Inténtalo en un minuto.",
    },
    unknown: {
      title: "Error inesperado",
      description: "Algo salió mal. Inténtalo de nuevo.",
    },
    unsavedChanges: {
      title: "Cambios sin guardar",
      description: "Primero envía o descarta tu mensaje.",
    },
    conflict: {
      title: "El ticket cambió",
      description:
        "Alguien actualizó este ticket. Recarga e inténtalo de nuevo.",
    },
  },
};
