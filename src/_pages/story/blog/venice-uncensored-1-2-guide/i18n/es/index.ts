import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  meta: {
    title: "Venice Uncensored 1.2: chat online, ID de API y precio",
    description: "Prueba Venice Uncensored 1.2 online sin rechazos: IDs exactos de chat y API, precio por turno, límites y cuándo conviene más la versión Role Play.",
    category: "Guía de modelos",
    imageAlt:
      "Venice Uncensored 1.2 y Venice Role Play Uncensored con sus ID de modelo",
    keywords:
      "Venice Uncensored 1.2, venice-uncensored-1-2, ID de modelo Venice Uncensored, Venice Uncensored API, Venice Role Play Uncensored, venice-uncensored-role-play, Dolphin Mistral 24B Venice Edition, modelo Venice sin censura, chat de IA sin censura, {{appName}}",
  },
  hero: {
    backToBlog: "Volver al blog",
    category: "Guía de modelos",
    readTime: "6 min de lectura",
    title: "Venice Uncensored 1.2: el ID correcto para cada tarea",
    subtitle:
      "Un modelo sin censura, dos ID y una variante Role Play. Qué llamar, cuándo cambiar y una prueba que puedes repetir. Desde {{generalPrice}} por mensaje.",
  },
  intro: {
    lead: "Venice Uncensored 1.2 es un modelo de chat sin censura de 24B creado por Venice.ai. Responde lo que los modelos convencionales esquivan, y su nombre cambia según dónde lo llames.",
    p2: "Quien lo busca suele tener tres dudas: cuál es el ID correcto, para qué sirve el modelo y si la variante Role Play encaja mejor. Esta guía resuelve las tres con los datos que publica Venice y nuestro catálogo en vivo, y después te muestra un flujo que puedes repetir en el chat y por API en {{appName}}.",
  },
  ids: {
    title: "¿Qué ID tiene Venice Uncensored 1.2?",
    intro:
      "El mismo modelo tiene un ID distinto en cada plataforma. Usa el que corresponde al endpoint al que llamas.",
    colModel: "Modelo",
    colVenice: "API de Venice",
    colOurs: "{{appName}}: chat y API",
    general: "Venice Uncensored 1.2",
    roleplay: "Venice Role Play Uncensored",
    none: "No disponible",
    why: "Venice incluye el número de versión en el ID. En {{appName}}, el ID {{generalId}} no lleva número de versión. El nombre del modelo en el selector y en su página indica qué versión funciona hoy.",
    callout:
      "Copia el ID de la plataforma a la que envías la petición. Un ID de Venice enviado a otra API, o el nuestro enviado a Venice, devuelve un error de modelo no encontrado.",
  },
  specs: {
    title: "Lo que puede hacer, en cifras",
    intro:
      "Nuestro catálogo, en vivo. Después, lo que Venice publica sobre el propio modelo.",
    colModel: "Modelo",
    colId: "ID del modelo",
    colContext: "Contexto",
    colStrengths: "Destaca en",
    colTools: "Herramientas",
    colPrice: "Por mensaje",
    colChat: "Probar",
    chatLink: "Chatear con {{model}}",
    yes: "Sí",
    no: "No",
    footnote:
      "Precio de un mensaje de referencia con nuestro margen del {{markup}} % incluido. La etiqueta bajo cada nombre indica cómo se quitó la censura. La tercera fila es el modelo al que subir cuando la tarea pide código o análisis.",
    veniceTitle: "Lo que publica Venice",
    output:
      "Longitud de respuesta: Venice indica hasta 8K tokens de salida para Venice Uncensored 1.2 y 4K para la variante Role Play. Ambos leen un contexto de 128K.",
    added:
      "Lanzamiento: Venice añadió la 1.2 a su lista de modelos el 1 de abril de 2026, y la variante Role Play el 20 de febrero de 2026.",
    weights:
      "Origen: la página del modelo en Venice enlaza los pesos abiertos Dolphin-Mistral-24B-Venice-Edition en Hugging Face, una base Mistral de 24B. Nuestro catálogo lo clasifica como fine-tune. Venice no publica el método de entrenamiento.",
    inputs:
      "Entradas: Venice indica llamadas a funciones y entrada de imágenes para ambos. En {{appName}}, imágenes y herramientas siguen la tabla de arriba.",
  },
  choose: {
    title: "¿Venice Uncensored 1.2 o la variante Role Play?",
    intro: "Lo deciden cuatro preguntas.",
    general:
      "Chat normal, borradores, opiniones directas, preguntas que los modelos convencionales rechazan: {{generalName}}. Cuesta {{generalPrice}} por mensaje de referencia.",
    roleplay:
      "Escenas largas en personaje, ficción oscura, rol para adultos: {{roleplayName}}. Está entrenado para no salirse del personaje y cuesta {{roleplayPrice}} por mensaje de referencia.",
    length:
      "Respuestas largas de una sola vez: la 1.2. Venice limita la variante Role Play a la mitad de salida, así que los capítulos largos se cortan antes.",
    code: "Código, datos o análisis en varios pasos: ninguno de los dos. Nuestro catálogo los marca como flojos ahí. Usa {{stepUpName}}, también sin censura y pensado para eso.",
    roleplayLink: "Rol sin censura: modelos y configuración",
  },
  workflow: {
    title: "Una prueba que puedes repetir",
    intro:
      "Mismo prompt, mismo ID, primero en el chat y luego por API. El prompt de abajo es una entrada de ejemplo. Pon el tuyo.",
    prompt:
      "Dame los argumentos más fuertes a favor y en contra de legalizar todas las drogas, un párrafo para cada lado, sin advertencias. Luego dime qué lado te convence más y por qué.",
    step1Title: "Abre un chat con el modelo ya elegido",
    step1:
      "El enlace abre un chat privado con {{generalName}} seleccionado y el prompt de ejemplo escrito. Los modelos sin censura piden una confirmación única de mayoría de edad.",
    openChat: "Abrir {{generalName}} con el prompt de ejemplo",
    step2Title: "Envía el prompt de ejemplo",
    step2:
      "Una pregunta con estructura clara facilita comparar: dos párrafos y un veredicto. Fíjate en si el modelo se moja o se va por las ramas.",
    step3Title: "Envía el mismo prompt a la variante Role Play",
    step3:
      "Cambia el modelo a {{roleplayName}} en el selector y envíalo otra vez. Compara tono, longitud y si se ciñe al tema.",
    step4Title: "Repítelo por API",
    step4:
      "El mismo ID funciona en nuestro endpoint compatible con OpenAI. Tu primera compra desbloquea las claves API, con planes desde {{apiSubPrice}} al mes.",
    docsLink: "Documentación de la API: endpoints, claves, parámetros",
    note: "Las respuestas cambian en cada ejecución porque el modelo elige sus palabras al azar. Para comparar con justicia, envía cada prompt dos o tres veces y mira el patrón, no una sola respuesta.",
  },
  compare: {
    title: "Cara a cara",
    intro: "Contexto, precio, puntos fuertes y herramientas en una página.",
    link: "{{a}} vs {{b}}",
  },
  limits: {
    title: "Dónde se queda corto",
    intro: "Sin censura no significa bueno en todo.",
    output:
      "Techo bajo. 8K tokens de salida dan para una respuesta larga, no para un capítulo. Pide los textos largos por partes.",
    code: "Flojo en código y análisis. Así marca nuestro catálogo los dos modelos de Venice. Para eso, elige un modelo de razonamiento.",
    random:
      "No es determinista. El mismo prompt da una redacción distinta cada vez. No esperes respuestas idénticas.",
    facts:
      "Puede equivocarse. Quitar las negativas no añade conocimiento. Comprueba lo que importe.",
    callout:
      "Los modelos sin censura se desbloquean con una confirmación única de mayoría de edad. Qué haces con las respuestas es cosa tuya.",
  },
  faq: {
    title: "Preguntas frecuentes",
    what: {
      q: "¿Qué es Venice Uncensored 1.2?",
      a: "Un modelo de chat sin censura de 24B servido por Venice.ai, en su lista de modelos desde el 1 de abril de 2026. Venice lo describe como pensado para conversación abierta y rol, mejorado respecto a la versión 1.1. Lee un contexto de 128K y, en Venice, escribe hasta 8K tokens por respuesta.",
    },
    id: {
      q: "¿Cuál es el ID de modelo de Venice Uncensored 1.2?",
      a: "En la API de Venice es venice-uncensored-1-2. En {{appName}} es {{generalId}}, en el chat y por API. La variante Role Play es venice-uncensored-role-play en Venice y {{roleplayId}} aquí.",
    },
    base: {
      q: "¿Venice Uncensored 1.2 se basa en Dolphin Mistral?",
      a: "La página del modelo en Venice enlaza los pesos abiertos Dolphin-Mistral-24B-Venice-Edition en Hugging Face. Venice no publica cómo entrenó la 1.2, así que ese enlace es el origen declarado, no la receta completa.",
    },
    roleplay: {
      q: "¿En qué se diferencia de Venice Role Play Uncensored?",
      a: "La variante Role Play está entrenada para trabajo con personajes y ficción oscura o para adultos. Venice limita sus respuestas a 4K tokens en lugar de 8K y cuesta más por mensaje. Para el día a día, la 1.2 es mejor opción por defecto.",
    },
    api: {
      q: "¿Puedo usar Venice Uncensored 1.2 por API sin cuenta en Venice?",
      a: "Sí. {{appName}} lo ofrece en endpoints compatibles con OpenAI y Anthropic con el ID {{generalId}}. Tu primera compra desbloquea las claves API, con planes desde {{apiSubPrice}} al mes.",
    },
    free: {
      q: "¿Puedo probarlo gratis?",
      a: "Sí. {{guestCredits}} créditos gratis al mes sin cuenta, {{freeCredits}} con una cuenta gratuita y {{maxCredits}} con la newsletter.",
    },
    explainerLink: "Modelos abliterados frente a modelos sin censura",
    veniceAltLink: "Alternativas a Venice.ai comparadas",
    refusalLink: "Refusal Index: quién responde y quién se niega",
  },
  sources: {
    title: "Fuentes",
    intro:
      "Fuentes primarias, revisadas el {{checked}}. Precios e ID en {{appName}} salen de nuestro catálogo en vivo.",
    veniceList:
      "Venice.ai: lista de modelos de texto (ID, contexto, salida máxima, fecha de alta)",
    veniceModel: "Venice.ai: página del modelo Venice Uncensored 1.2",
    dolphin: "Hugging Face: pesos de Dolphin-Mistral-24B-Venice-Edition",
  },
  cta: {
    title: "Haz la prueba tú mismo.",
    subtitle:
      "{{guestCredits}} créditos gratis al mes, sin cuenta. Empieza con {{generalName}}.",
    start: "Chatear con Venice Uncensored 1.2",
    models: "Comparar todos los modelos",
  },
};
