import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Exigir verificación de identidad",
  description: "Exige una nueva aprobación de identidad para acceder a la API.",
  account: "ID de la cuenta",
  require: "Exigir verificación",
  releaseHint:
    "Desactiva esta opción para levantar el bloqueo manual. Las reglas de riesgo de pago siguen vigentes.",
  reason: "Motivo interno",
  save: "Guardar decisión",
  audit: "ID de auditoría",
  required: "Verificación requerida",
  released: "Bloqueo manual levantado",
  errors: {
    forbidden: "Se necesita acceso de administrador.",
    missing: "No se encontró la cuenta.",
    validation: "Introduce el ID de la cuenta y el motivo.",
    failed: "No se pudo guardar la decisión.",
  },
};
