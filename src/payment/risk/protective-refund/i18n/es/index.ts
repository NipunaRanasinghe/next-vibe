import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Reembolso de protección",
  description:
    "Reembolsa los pagos de una cuenta o una selección. Cancela las suscripciones afectadas y retira los créditos restantes de esas compras.",
  account: "ID de la cuenta",
  payments: "ID de los pagos",
  resume: "ID del caso para continuar",
  validation:
    "Indica una cuenta, una lista de pagos o el caso que quieras retomar.",
  confirm: "Confirmar el reembolso",
  case: "Caso de reembolso",
  complete: "Reembolso completado",
  pending: "Quedan acciones pendientes",
  mailSent: "Correo al cliente enviado",
  mailPending: "Correo al cliente pendiente",
  mailUnconfirmed: "Entrega del correo sin confirmar",
  email: {
    subject: "Hemos reembolsado tus pagos",
    refunded:
      "No pudimos verificar el pago con tarjeta, así que devolvimos {{amount}} en su totalidad.",
    free: "Puedes seguir usando el plan gratuito.",
    crypto: "Pagar con criptomonedas",
    reply:
      "Si la tarjeta era tuya, responde a este correo y revisaremos el caso.",
  },
};
