import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    video: "Vídeo",
    concat: "Unir",
    ai: "IA",
  },
  post: {
    title: "Unir clips de vídeo",
    titleShort: "Unir vídeos",
    dynamicTitle: "Unir {{count}} clips",
    description:
      "Procesa de 1 a 20 clips de vídeo en un solo archivo MP4, en el orden indicado. Sirve para convertir varias escenas generadas en un único vídeo. Pasa videoUrls: los valores videoUrl exactos de clips creados aquí o subidos por este usuario (se rechazan archivos de otras personas y enlaces externos). Los clips con los mismos códecs y tamaño se unen sin perder calidad; los clips distintos se recodifican a H.264 + AAC al tamaño del primer clip, con franjas negras en lugar de estirar la imagen. Máximo 30 minutos en total. Gratis. Devuelve videoUrl, durationSeconds, clipCount y reencoded.",
    videoUrls: {
      label: "Clips en orden de reproducción",
      description:
        "Un enlace de vídeo por línea, el primer clip arriba. Solo tus clips: archivos creados o subidos en tus chats o en el estudio.",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "Recodificar el vídeo",
      description:
        "Regenera las marcas de tiempo y crea un MP4 en H.264. Si envías un solo clip, siempre se recodifica.",
    },
    crf: {
      label: "Calidad de vídeo (CRF)",
      description:
        "Opcional. 0 conserva la calidad original y 51 es la calidad mínima. El valor predeterminado es 23. Al fijar un valor, se recodifica el vídeo.",
    },
    backButton: {
      label: "Atrás",
    },
    submitButton: {
      label: "Unir clips",
      loadingText: "Uniendo...",
    },
    response: {
      videoUrl: "Archivo final",
      durationSeconds: "Duración en segundos",
      clipCount: "Clips unidos",
      reencoded: "Recodificado",
    },
    errors: {
      validation_failed: {
        title: "Revisa tus clips",
        description: "Indica entre 1 y 20 enlaces de clips.",
      },
      network_error: {
        title: "Error de red",
        description: "No se pudo conectar con el servidor.",
      },
      unauthorized: {
        title: "Inicia sesión",
        description: "Inicia sesión para unir clips de vídeo.",
      },
      forbidden: {
        title: "No permitido",
        description: "No tienes permiso para usar esta herramienta.",
      },
      not_found: {
        title: "Clip no encontrado",
        description: "Uno de los clips no existe o no es tuyo.",
      },
      server_error: {
        title: "Error del servidor",
        description: "Algo falló al unir los clips.",
      },
      unknown_error: {
        title: "Error desconocido",
        description: "No se pudieron unir los clips.",
      },
      unsaved_changes: {
        title: "Cambios sin guardar",
        description: "Guarda primero tus cambios.",
      },
      conflict: {
        title: "Conflicto",
        description: "Otra solicitud cambió esto al mismo tiempo.",
      },
      clipUnavailable:
        "No se pudo abrir el clip {{position}}. Usa la videoUrl exacta de un clip que hayas creado o subido aquí.",
      notVideo:
        "El clip {{position}} no es un archivo de vídeo que esta herramienta pueda leer. Usa clips MP4.",
      tooLong:
        "El vídeo final duraría {{minutes}} minutos. El límite es de {{limit}} minutos.",
      tooLarge:
        "Los clips suman más de {{limit}} MB. Une menos clips a la vez.",
      ffmpegMissing:
        "La unión de vídeos aún no está configurada en este servidor (falta ffmpeg).",
      joinFailed:
        "No se pudieron unir los clips. Inténtalo de nuevo o une menos clips.",
      storeFailed: "No se pudo guardar el vídeo final. Inténtalo de nuevo.",
    },
    success: {
      title: "Vídeo unido",
      description: "Tus clips ya son un solo vídeo.",
    },
  },
  widget: {
    clips: "{{count}} clips",
    duration: "{{minutes}}:{{seconds}}",
    free: "Gratis",
    download: "Descargar",
    joining: "Uniendo tus clips...",
    copied: "Unido sin recodificar",
    reencoded: "Recodificado a H.264 + AAC",
  },
};
