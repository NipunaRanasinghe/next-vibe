import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Acceso a la API",
  enums: {
    unlockSource: {
      noCardPayment: "Sin pago con tarjeta",
      waitingPeriod: "Periodo de espera cumplido",
      verified: "Identidad verificada",
      admin: "Cuenta de administrador",
      locked: "Limitado",
    },
    verificationStatus: {
      pending: "Pendiente de revisión",
      approved: "Aprobada",
      rejected: "Rechazada",
    },
    verificationKind: {
      idCheck: "Verificación de identidad",
      appeal: "Solicitud de revisión",
    },
    unlockHold: {
      paymentRisk: "Pago con tarjeta pendiente de verificación de identidad",
      rejectedCheck: "Verificación rechazada",
      awaitingCardPayment:
        "Tras un reembolso: a la espera de un nuevo pago con tarjeta",
    },
    documentType: {
      passport: "Pasaporte",
      idCard: "Documento de identidad",
      drivingLicence: "Permiso de conducir",
    },
    rejectReason: {
      nameMismatch: "el nombre no coincide con el del pago con tarjeta",
      unreadable: "la foto está demasiado borrosa o cortada para leerla",
      notAnId:
        "el archivo no es un pasaporte, un documento de identidad ni un permiso de conducir",
      expired: "el documento está caducado",
      other: "no pudimos confirmarlo con esta foto",
    },
    decision: {
      approve: "Aprobar",
      reject: "Rechazar",
    },
  },
  errors: {
    validation: {
      title: "Revisa los datos",
      description: "Faltan campos o alguno no es válido.",
    },
    unauthorized: {
      title: "Inicia sesión primero",
      description: "Inicia sesión para ver o desbloquear tu acceso a la API.",
    },
    server: {
      title: "Algo falló por nuestra parte",
      description: "No pudimos terminar. Inténtalo de nuevo en un minuto.",
    },
    unknown: {
      title: "Error inesperado",
      description: "Algo salió mal. Inténtalo de nuevo.",
    },
    network: {
      title: "Sin conexión",
      description: "Revisa tu conexión e inténtalo de nuevo.",
    },
    forbidden: {
      title: "No permitido",
      description: "Tu cuenta no puede hacer esto.",
    },
    notFound: {
      title: "No encontrado",
      description: "No encontramos esta cuenta ni esta verificación.",
    },
    conflict: {
      title: "Ahora no es posible",
      description:
        "Choca con el estado actual. Recarga la página e inténtalo de nuevo.",
    },
    unsaved: {
      title: "Cambios sin guardar",
      description: "Primero envía o descarta tus cambios.",
    },
  },
  status: {
    title: "Desbloqueo de la API",
    titleShort: "Desbloqueo de la API",
    description:
      "Por qué tu uso de la API está limitado, cuándo se desbloquea y cómo desbloquearlo ya con una verificación de identidad.",
    response: {
      status: "Estado del desbloqueo",
    },
    success: {
      title: "Estado cargado",
      description: "Tu estado de desbloqueo de la API está al día.",
    },
    widget: {
      paymentRiskTitle: "Verifica tu identidad para usar la API",
      paymentRiskWhy:
        "Se han usado tarjetas robadas para comprar créditos. Por eso necesitas una verificación de identidad aprobada o una revisión favorable para usar la API, y puedes seguir usando el chat.",
      paymentRiskError:
        "Para evitar compras de créditos con tarjetas robadas, verifica tu identidad en {{url}}.",
      paymentRiskVerify: "Iniciar la verificación de identidad",
      paymentRiskSupport: "Pedir ayuda con la verificación",
      lockedTitle: "Por ahora tu uso de la API está limitado",
      why: "Se han usado tarjetas robadas para comprar créditos, por eso el acceso completo a la API se habilita {{days}} días después de tu primer pago con tarjeta. Puedes habilitarlo antes si se aprueba tu verificación de identidad.",
      meanwhile:
        "Mientras esperas, la API y las instancias conectadas comparten un límite de {{cap}} créditos. Aquí puedes seguir usando tus créditos en el chat.",
      usedInWindow:
        "{{spent}} de {{cap}} créditos usados entre la API y las instancias conectadas",
      trusted:
        "Además, {{credits}} créditos de pagos en cripto o regalos que la API puede usar sin límite.",
      unlocksAt: "Se desbloquea solo el {{date}} (quedan {{remaining}}).",
      remainingDays: "{{count}} días",
      remainingHours: "{{count}} h",
      whyNoId:
        "Se han usado tarjetas robadas para comprar créditos, por eso el acceso completo a la API se habilita {{days}} días después de tu primer pago con tarjeta.",
      afterRefund:
        "Un pago de esta cuenta se reembolsó o se disputó. La API completa se desbloquea {{days}} días después de tu próximo pago con tarjeta. Los pagos en cripto funcionan en la API al instante.",
      rejectedHold:
        "Como tu verificación fue rechazada, esta cuenta no se desbloquea sola. Puedes pedirnos que revisemos esa decisión.",
      appealPending:
        "Pediste una revisión el {{date}}. Una persona de nuestro equipo leerá tu solicitud y te enviará el resultado por correo electrónico.",
      appealRejected: "Revisamos tu solicitud y no podemos desbloquear la API.",
      appealRejectedReason:
        "Revisamos tu solicitud y no podemos desbloquear la API: {{reason}}.",
      appealHint:
        "¿Se nos pasó algo? Cuéntanos qué debemos tener en cuenta y alguien de nuestro equipo revisará tu caso.",
      appealCta: "Pedir una revisión",
      appealLater: "Puedes pedir otra revisión a partir del {{date}}.",
      idCheckSoon: "La verificación de identidad llegará pronto.",
      code: "Tu código para el selfie:",
      codeHow:
        "Escribe este código a mano en un papel. Luego hazte un selfie sosteniendo tu documento y el papel, con tu cara, el documento y el código legibles. Ejemplo: un papel que dice {{example}} junto a tu pasaporte.",
      codeExpires: "Válido hasta el {{date}}. Después recibes un código nuevo.",
      pending:
        "Enviaste tu verificación el {{date}}. Nuestra asistente de IA Thea la revisará y te enviaremos el resultado por correo electrónico.",
      rejected: "Tu verificación de identidad fue rechazada: {{reason}}.",
      verifyCta: "Desbloquear ya verificando tu identidad",
      unlockedTitle: "Acceso completo a la API",
      source: {
        noCardPayment:
          "Esta cuenta no tiene pagos con tarjeta, así que no hay nada que desbloquear.",
        waitingPeriod:
          "Desbloqueado: tu primer pago con tarjeta tiene más de {{days}} días.",
        verified:
          "Desbloqueado gracias a tu verificación de identidad aprobada.",
        appeal: "Desbloqueado tras revisar tu solicitud.",
        admin: "Cuenta de administrador: sin límites.",
      },
      loading: "Cargando tu estado de la API…",
      remoteRiskError:
        "Para evitar compras de créditos con tarjetas robadas, el proveedor conectado te pide que verifiques tu identidad en {{url}}.",
      remoteAllowanceError:
        "El proveedor conectado limita el uso de créditos para evitar compras con tarjetas robadas, y los {{remaining}} créditos que te quedan no alcanzan para esta solicitud ({{url}}).",
      remoteVerify: "Verificar mi identidad",
      remoteReviewPrivacy:
        "La asistente de IA Thea comprueba tu documento y tu selfi con los datos del pago y el código, y la decisión inicia el borrado de las fotos del buzón de revisión.",
      reviewPrivacy:
        "Nuestra asistente de IA Thea comprueba tu documento y tu selfi con los datos del pago y el código de un solo uso. La decisión inicia el borrado de las fotos de nuestro buzón de revisión, y puedes pedir que una persona revise el resultado.",
      remoteErrorWithPrivacy: "{{reason}} {{privacy}}",
    },
  },
  submit: {
    title: "Desbloquea la API verificando tu identidad",
    titleShort: "Verificación",
    description:
      "Verificamos la identidad porque se han usado tarjetas robadas para comprar créditos. Nuestra asistente de IA Thea comprueba el documento y el selfi con el pago y el código, y la decisión inicia el borrado de las fotos del buzón de revisión.",
    intro:
      "Verificamos la identidad porque se han usado tarjetas robadas para comprar créditos. Envía una foto de tu pasaporte, documento de identidad o licencia de conducir y un selfi con el documento y el código.",
    privacy: {
      title: "Qué pasa con tu foto",
      aiReview:
        "Nuestra asistente de IA Thea comprueba el nombre del documento con el del pago, compara tu cara con la foto del documento y verifica el código escrito a mano. Luego decide si aprueba la verificación.",
      provider:
        "Anthropic (EE. UU.) procesa las fotos y los datos necesarios para la revisión con IA, directamente o a través de OpenRouter.",
      human:
        "Si Thea rechaza la verificación, aquí puedes pedir que una persona revise la decisión.",
      noStorage:
        "Las fotos llegan a nuestro buzón de revisión. En la base de datos guardamos el registro de la verificación.",
      deletion:
        "La decisión activa el borrado del correo con las fotos de nuestro buzón de revisión. Conservamos el registro y una huella digital del archivo para detectar si distintas cuentas envían el mismo documento.",
      redact:
        "Puedes tapar el número del documento. Deja a la vista tu nombre, la foto, el tipo de documento y la fecha de vencimiento.",
      linkPrefix: "Todos los detalles:",
      link: "Política de privacidad, verificación de identidad para la API",
    },
    fields: {
      documentType: {
        label: "Documento",
        description: "Qué documento aparece en la foto.",
      },
      document: {
        label: "Foto del documento",
        description:
          "JPG, PNG, WebP, HEIC o PDF, hasta 8 MB. La cara con tu nombre y tu foto.",
        validation: {
          required: "Añade una foto de tu documento.",
          tooLarge: "El archivo pesa más de 8 MB.",
        },
      },
      selfie: {
        label: "Selfie con tu documento y el código",
        description:
          "Tú, sosteniendo el documento junto a un papel con tu código de un solo uso de la página de claves API, escrito a mano. JPG, PNG, WebP o HEIC, hasta 8 MB.",
        validation: {
          required: "Añade el selfie con tu documento y el código.",
        },
      },
      consent: {
        label:
          "Acepto que la asistente de IA Thea compruebe la foto de mi documento y los datos del pago, y decida si habilita mi acceso a la API. Anthropic (EE. UU.) procesa las fotos y los datos de la revisión, y puedo pedir que una persona revise la decisión.",
        description:
          "Consentimiento obligatorio según los artículos 6.1.a y 22.2.c del RGPD. Puedes retirarlo en cualquier momento.",
        validation: {
          required:
            "Marca la casilla para que Thea pueda revisar tu documento.",
        },
      },
      biometricConsent: {
        label:
          "Acepto que Thea compare mi cara en el selfi con la foto de mi documento. La comparación puede implicar el uso de datos biométricos.",
        description:
          "Consentimiento aparte, obligatorio según el artículo 9.2.a del RGPD. La decisión activa el borrado del selfi del buzón de revisión.",
        validation: {
          required:
            "Marca la casilla para que Thea pueda comparar tu selfie con el documento.",
        },
      },
    },
    response: {
      verificationId: "Verificación",
      status: "Estado",
    },
    backButton: "Atrás",
    submitButton: {
      label: "Enviar a revisión",
      loading: "Enviando…",
    },
    success: {
      title: "Verificación enviada",
      description:
        "Nuestra asistente de IA Thea comprobará tus fotos con los datos del pago y el código. Te enviaremos el resultado por correo electrónico.",
    },
    done: "Gracias por enviarnos las fotos. Nuestra asistente de IA Thea las comprobará con los datos del pago y el código, y te enviaremos el resultado por correo electrónico.",
    errors: {
      alreadyUnlocked:
        "Tu acceso a la API ya está desbloqueado. No hace falta verificar nada.",
      alreadyPending:
        "Ya enviaste una verificación. Espera el resultado antes de mandar otra.",
      badDocument:
        "No podemos leer este archivo. Envía un JPG, PNG, WebP, HEIC o PDF de hasta 8 MB.",
      badSelfie:
        "No podemos leer el selfie. Envía un JPG, PNG, WebP o HEIC de hasta 8 MB.",
      mailFailed:
        "No pudimos enviar tus fotos al buzón de revisión. Vuelve a intentarlo en unos minutos.",
      disabled:
        "Ahora mismo no puedes subir un documento de identidad. Consulta qué hacer en «Claves de API».",
      useAppeal:
        "Tu verificación fue rechazada. En lugar de enviar otra, pide una revisión.",
      selfieRequired:
        "Añade el selfie con tu documento y el código escrito a mano. Necesitamos las dos fotos.",
      codeExpired:
        "Tu código caducó. Recarga la página para obtener uno nuevo y vuelve a hacerte el selfie.",
    },
  },
  appeal: {
    title: "Pide una revisión de tu verificación",
    titleShort: "Pedir revisión",
    description:
      "Verificamos la identidad porque se han usado tarjetas robadas para comprar créditos. Si rechazamos tu verificación, puedes pedir que una persona de nuestro equipo revise la decisión.",
    intro:
      "Verificamos la identidad porque se han usado tarjetas robadas para comprar créditos. Cuéntanos qué debemos tener en cuenta y alguien de nuestro equipo revisará tu solicitud.",
    privacy: {
      decision:
        "Una persona de nuestro equipo decide sobre tu solicitud. Si envías fotos nuevas, las usamos para comprobar el pago con tarjeta y nuestra asistente de IA Thea puede ayudar a cotejarlas.",
      deletion:
        "La decisión inicia el borrado de las fotos nuevas de nuestro buzón de revisión. Conservamos tu mensaje y el registro de la revisión, incluida la huella digital del archivo si envías otro documento.",
    },
    fields: {
      message: {
        label: "Tu mensaje",
        description: "De 10 a 1000 caracteres. ¿Qué deberíamos saber?",
        placeholder: "La tarjeta es de mi pareja, compartimos esta cuenta.",
        validation: {
          tooShort: "Escribe al menos 10 caracteres.",
          tooLong: "No pases de 1000 caracteres.",
        },
      },
      documentType: {
        label: "Documento (opcional)",
        description: "Qué documento aparece en la nueva foto.",
      },
      document: {
        label: "Nueva foto de un documento (opcional)",
        description:
          "JPG, PNG, WebP, HEIC o PDF, hasta 8 MB. Solo si una foto nueva ayuda.",
      },
      consent: {
        label:
          "Acepto que unbottled.ai compruebe mis nuevas fotos y los datos del pago para revisar mi caso. Una persona decide y la asistente de IA Thea puede ayudar con el cotejo mediante Anthropic (EE. UU.).",
        description: "Solo es necesario si añades una foto.",
      },
    },
    response: {
      verificationId: "Solicitud de revisión",
      status: "Estado",
    },
    backButton: "Atrás",
    submitButton: {
      label: "Enviar solicitud",
      loading: "Enviando...",
    },
    success: {
      title: "Solicitud enviada",
      description:
        "Una persona de nuestro equipo leerá tu solicitud y te enviará el resultado por correo electrónico.",
    },
    done: "Gracias por contarnos lo ocurrido. Una persona de nuestro equipo revisará tu solicitud y te enviará el resultado por correo electrónico.",
    errors: {
      notRejected:
        "Solo puedes pedir una revisión después de una verificación rechazada.",
      alreadyPending:
        "Ya tienes una solicitud pendiente. Espera el resultado antes de enviar otra.",
      cooldown: "Puedes pedir otra revisión a partir del {{date}}.",
      documentDisabled:
        "Todavía no se pueden subir fotos. Envía tu mensaje sin foto.",
      documentTypeRequired: "Elige qué documento aparece en la foto.",
      mailFailed:
        "No pudimos enviar tu solicitud al buzón de revisión. Vuelve a intentarlo en unos minutos.",
    },
  },
  review: {
    list: {
      title: "Verificaciones por revisar",
      titleShort: "Verificaciones",
      description:
        "Las verificaciones de identidad y las revisiones ayudan a evitar compras con tarjetas robadas. Las fotos y los selfis están en el buzón de revisión.",
      response: {
        pending: "Esperando decisión",
      },
      success: {
        title: "Lista cargada",
        description: "Estas verificaciones esperan una decisión.",
      },
      widget: {
        empty: "No hay verificaciones pendientes.",
        submitted: "Enviada: {{date}}",
        selfie: "selfie adjunto",
        sameDocument: "Mismo archivo desde otras cuentas: {{count}}",
        approve: "Aprobar",
        reject: "Rechazar",
        noDocument: "sin documento",
        message: "Mensaje: {{message}}",
        code: "código {{code}}",
      },
    },
    decide: {
      title: "Decidir una verificación",
      titleShort: "Decidir",
      description:
        "Aprueba o rechaza la verificación o la solicitud de revisión. Al guardar la decisión, el sistema intenta borrar del buzón de revisión el correo y sus archivos adjuntos.",
      fields: {
        verificationId: {
          label: "Verificación",
          description: "El id del asunto del correo de revisión.",
        },
        decision: {
          label: "Decisión",
          description: "Aprobar desbloquea la API al instante.",
        },
        rejectReason: {
          label: "Motivo (si se rechaza)",
          description:
            "Obligatorio en una verificación, opcional en una solicitud de revisión. El usuario lo ve en el email con el resultado.",
        },
      },
      response: {
        status: "Estado",
        decidedAt: "Decidida el",
        documentDeleted: "Correo de revisión borrado",
      },
      backButton: "Atrás",
      submitButton: {
        label: "Guardar decisión",
        loading: "Guardando…",
      },
      success: {
        title: "Decisión guardada",
        description: "El usuario recibe un email con el resultado.",
      },
      widget: {
        deleted:
          "Borramos el correo y sus archivos adjuntos del buzón de revisión.",
        notDeleted:
          "No pudimos confirmar que se borró el correo del buzón de revisión. Bórralo allí manualmente.",
      },
      errors: {
        reasonRequired: "Elige un motivo para el rechazo.",
        notPending: "Esta verificación no existe o ya está decidida.",
      },
    },
  },
  mail: {
    approved: {
      subject: "Tu acceso a la API está desbloqueado",
      greeting: "Hola, {{name}}:",
      body: "Aprobamos tu verificación de identidad. Ya puedes usar todos tus créditos en la API.",
    },
    rejected: {
      subject: "Tu verificación no ha salido adelante",
      greeting: "Hola, {{name}}:",
      body: "No pudimos aprobar tu verificación de identidad porque {{reason}}.",
      next: "En tu página de claves API puedes pedir que revisemos esta decisión. Tus créditos siguen funcionando en el chat.",
    },
    appealApproved: {
      subject: "Tu acceso a la API está desbloqueado",
      greeting: "Hola, {{name}}:",
      body: "Aprobamos tu solicitud de revisión. Ya puedes usar todos tus créditos en la API.",
    },
    appealRejected: {
      subject: "Tu solicitud de revisión no salió adelante",
      greeting: "Hola, {{name}}:",
      body: "Revisamos tu solicitud y no pudimos habilitar tu acceso a la API.",
      reason: "Motivo: {{reason}}.",
      next: "Puedes enviar otra solicitud a partir del {{date}} en tu página de claves API. Tus créditos siguen funcionando en el chat.",
    },
    deleted:
      "Después de la decisión, borramos de nuestro buzón de revisión la foto de tu documento y tu selfi.",
    link: "Tus claves de API: {{url}}",
    idReview:
      "Pedimos verificar la identidad porque se han usado tarjetas robadas para comprar créditos. Nuestra asistente de IA Thea comprobó tu documento y tu selfi con los datos del pago y el código de un solo uso.",
    appealReview:
      "Verificamos la identidad porque se han usado tarjetas robadas para comprar créditos. Una persona de nuestro equipo revisó tu solicitud.",
    appealPhotoReview:
      "Usamos las fotos nuevas que enviaste para comprobar el pago con tarjeta.",
    deletionUnconfirmed:
      "No pudimos confirmar que se borraron la foto de tu documento y tu selfi del buzón de revisión.",
  },
};
