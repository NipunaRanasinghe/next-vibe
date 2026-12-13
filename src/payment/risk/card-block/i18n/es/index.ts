import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Bloqueo de pagos con tarjeta",
  description:
    "Bloquea los pagos con tarjeta de una cuenta o levanta el bloqueo.",
  account: "ID de la cuenta",
  block: "Bloquear pagos con tarjeta",
  reason: "Motivo interno",
  save: "Guardar decisión",
  saved: "Decisión guardada.",
  audit: "ID de registro",
  state: "Pagos con tarjeta",
  blocked: "Bloqueados",
  cleared: "Permitidos",
  errors: {
    forbidden: "Se requiere acceso de administrador.",
    missing: "No se encontró la cuenta.",
    validation:
      "Introduce el ID de la cuenta, elige el estado e indica el motivo.",
    failed: "No se pudo guardar la decisión.",
    checkoutBlocked: "Los pagos con tarjeta están bloqueados en esta cuenta.",
  },
};
