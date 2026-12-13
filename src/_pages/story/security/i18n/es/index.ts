import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  breadcrumb: "Seguridad",
  meta: {
    title: "Seguridad y arquitectura de datos | {{appName}}",
    category: "Seguridad",
    description:
      "Dónde almacena {{appName}} los datos en Alemania, cifrado en tránsito, hash de claves, estado actual del cifrado en reposo y autoalojamiento.",
    imageAlt: "Seguridad y arquitectura de {{appName}}",
    keywords:
      "{{appName}} seguridad, cifrado en reposo, alojamiento Alemania, seguridad RGPD, arquitectura privacidad IA",
  },
  printAriaLabel: "Imprimir resumen de seguridad",
  onThisPage: "En esta página",
  printButton: "Imprimir",
  title: "Seguridad y arquitectura de datos",
  lastUpdated:
    "Verificado en arquitectura de producción: 13 de diciembre de 2026",
  introduction:
    "Esta página documenta cómo {{appName}} almacena, aísla y transmite los datos en el servicio alojado, incluyendo qué está cifrado hoy y qué no lo está.",
  summary: {
    title: "Resumen en lenguaje claro",
    body: "{{appName}} funciona en servidores virtuales en Alemania con TLS en tránsito, WireGuard entre nodos, contraseñas con hash Argon2id y claves API con hash SHA-256. No contamos con certificación propia ISO 27001 ni SOC 2, y los chats sincronizados y archivos en la base de datos y almacenamiento de objetos no están cifrados actualmente en la capa de aplicación ni en el sistema de archivos invitado.",
  },
  sections: {
    location: {
      title: "Dónde viven tus datos",
      intro: "Ubicaciones de almacenamiento del servicio alojado:",
      items: {
        servers:
          "Los datos principales de la plataforma (cuentas, chats privados sincronizados, memorias, archivos subidos y generados, registros de facturación) se alojan en servidores virtuales alquilados a Hostinger en centros de datos en Alemania. Operamos directamente PostgreSQL, MinIO y Redis sin otro proveedor de almacenamiento en la nube.",
        backups:
          "Las copias diarias de la base de datos y del almacenamiento de objetos se transfieren por SSH a hardware controlado por el operador en Alemania (7 copias diarias y 4 semanales). Los datos eliminados salen de las copias en un máximo de 35 días.",
        email:
          "El correo transaccional y de soporte funciona en un servidor de correo propio en Suiza (cubierto por una decisión de adecuación de la Comisión Europea).",
        incognito:
          "El historial de texto en modo incógnito permanece en el almacenamiento local de tu navegador y no se guarda en nuestra base de datos. Los medios generados sin cuenta se guardan para su descarga y se borran automáticamente tras 4 meses.",
        api: "La API /v1 es sin estado: solo almacena el registro de facturación (modelo y créditos cobrados), no tus prompts ni las respuestas del modelo.",
      },
    },
    transit: {
      title: "Cifrado en tránsito",
      intro:
        "Cómo se cifra el tráfico entre los clientes y la infraestructura:",
      items: {
        tls: "Todas las conexiones web, API y WebSocket a la plataforma utilizan HTTPS (TLS).",
        nodes:
          "La replicación de la base de datos y la sincronización de almacenamiento de objetos entre nuestros nodos de alta disponibilidad en Alemania utilizan túneles cifrados WireGuard.",
        admin:
          "Los despliegues, el acceso administrativo y la extracción de copias de seguridad se realizan por SSH con claves Ed25519.",
      },
    },
    atRest: {
      title: "Almacenamiento y cifrado en reposo",
      intro:
        "Estado exacto de credenciales, tablas de base de datos y archivos:",
      items: {
        passwords:
          "Las contraseñas de usuario nunca se guardan en texto plano. Se almacenan con hash Argon2id.",
        apiKeys:
          "Las claves API se muestran una sola vez al crearlas y se guardan únicamente como hashes SHA-256.",
        payments:
          "Los números completos de tarjeta nunca se almacenan en nuestros servidores. Los pagos con tarjeta los procesa Whop (y suscripciones anteriores Stripe).",
        databaseAndFiles:
          "Los chats sincronizados, memorias, registros de cuentas en PostgreSQL, archivos en MinIO y copias de seguridad no están cifrados actualmente en la capa de aplicación, por columna ni en el disco del sistema invitado. La protección en reposo se basa en aislamiento de red, permisos de bucket privado, cortafuegos del host, acceso SSH solo con clave y seguridad física del centro de datos.",
        selfHost:
          "Si tu caso de uso requiere volúmenes cifrados, almacenamiento de objetos con KMS o residencia completa en tu propia infraestructura, puedes autoalojar el código abierto en tus propios volúmenes cifrados.",
      },
      selfHostLink: "Leer la guía de autoalojamiento",
    },
    isolation: {
      title: "Aislamiento de red y control de acceso",
      intro: "Salvaguardas técnicas que protegen la infraestructura alojada:",
      items: {
        firewall:
          "Un cortafuegos en el host expone públicamente solo los puertos web, DNS y SSH. PostgreSQL, MinIO y Redis operan de forma interna y no son accesibles desde internet.",
        storage:
          "El bucket de medios en MinIO desactiva el acceso anónimo. Cada descarga pasa por la aplicación tras comprobar los permisos de la cuenta o sesión.",
        ssh: "La administración de servidores utiliza autenticación por clave SSH con bloqueo automático ante intentos fallidos repetidos.",
        application:
          "Los registros están vinculados a su cuenta, las carpetas privadas solo son visibles para su propietario y los endpoints de administración aplican control de acceso por roles.",
      },
    },
    upstream: {
      title: "Proveedores de modelos y acceso a prompts",
      body: "{{appName}} no entrena modelos de IA con tu contenido ni vende tus conversaciones. Cuando envías un mensaje, generas medios o llamas a la API, la solicitud llega al proveedor del modelo que elegiste (nunca tu correo electrónico ni tu ID de cuenta).",
      routing:
        "El almacenamiento, retención, entrenamiento y salvaguardas de transferencias internacionales varían según el proveedor. Revisa las condiciones publicadas en nuestra Política de privacidad antes de enviar datos sensibles.",
      providersLink:
        "Revisar cada proveedor de IA y búsqueda en la Política de privacidad",
    },
    certifications: {
      title: "Certificaciones y cumplimiento empresarial",
      own: "{{appName}} no posee actualmente una certificación propia ISO 27001, SOC 2 ni certificación independiente equivalente.",
      vendors:
        "Nuestro proveedor de alojamiento indica que Hostinger Operations, UAB cuenta con certificación ISO/IEC 27001:2022, y nuestro subencargado de voz Eden AI SAS indica certificación ISO/IEC 27001.",
      dpa: "Los clientes empresariales que tratan datos personales pueden firmar nuestro contrato de encargo de tratamiento conforme al artículo 28 del RGPD, que documenta medidas técnicas y derechos de auditoría.",
      dpaLink: "Leer el contrato de encargo de tratamiento (art. 28 RGPD)",
    },
    verification: {
      title: "Eliminación, exportación y verificación",
      items: {
        exportDelete:
          "Exporta los datos de tu cuenta como JSON (con enlaces de descarga para archivos subidos y generados) o elimina tu cuenta directamente en Ajustes.",
        retention:
          "Eliminar tu cuenta borra de inmediato tu perfil, chats y memorias, elimina los archivos en 1 hora y los retira de las copias de seguridad en 35 días. Los registros fiscales exigidos por ley se conservan seudonimizados durante 8 años.",
        openSource:
          "La plataforma es de código abierto (MIT, con el núcleo del framework next-vibe bajo GPL-3.0). Cualquiera puede auditar la autenticación, el almacenamiento y el enrutamiento en GitHub.",
        status:
          "La disponibilidad en vivo y el historial de incidentes de 90 días se publican en la página de estado pública.",
      },
      githubLink: "Inspeccionar el código fuente en GitHub",
      statusLink: "Ver página de estado pública",
      supportLink: "Contactar soporte",
      reportPrefix:
        "Para informar de un problema de seguridad o solicitar un DPA firmado, escribe a",
    },
  },
};
