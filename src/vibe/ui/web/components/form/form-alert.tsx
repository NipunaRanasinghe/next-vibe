import { AlertCircle } from "next-vibe/ui/components/icons/AlertCircle";
import { AlertTriangle } from "next-vibe/ui/components/icons/AlertTriangle";
import { CheckCircle } from "next-vibe/ui/components/icons/CheckCircle";
import { Info } from "next-vibe/ui/components/icons/Info";
import type { JSX } from "react";

import type { MessageResponseType } from "../../../../core/route/response.schema";
import { cn } from "../../../../unified-ui/_shared/cn";
import type { StyleType } from "../../utils/style-type";
import { Alert, AlertDescription, AlertTitle } from "../alert";

export interface FormAlertState {
  variant: "default" | "destructive" | "success" | "warning";
  title?: MessageResponseType;
  message: MessageResponseType;
}

export type FormAlertProps = {
  alert: FormAlertState | null;
} & StyleType;

/**
 * Central alert component for forms with consistent styling and icons
 * Provides proper dark mode support and semantic variants
 *
 * Can be used with either:
 * 1. New alert prop from useEndpoint: <FormAlert alert={endpoint.alert} />
 * 2. Legacy individual props: <FormAlert variant="success" title="..." message="..." />
 */
export function FormAlert(props: FormAlertProps): JSX.Element | null {
  const { alert, className } = props;

  // Use alert prop if provided, otherwise fall back to legacy props

  // Don't render if no alert data or content is provided
  if (!alert || (!alert.title && !alert.message)) {
    return null;
  }

  const getIcon = (): typeof AlertCircle => {
    switch (alert.variant) {
      case "destructive":
        return AlertCircle;
      case "success":
        return CheckCircle;
      case "warning":
        return AlertTriangle;
      default:
        return Info;
    }
  };

  const Icon = getIcon();

  return (
    <Alert
      variant={alert.variant}
      icon={Icon}
      className={cn("my-4", className)}
    >
      {alert.title && <AlertTitle>{alert.title.message}</AlertTitle>}
      {alert.message.message && (
        <AlertDescription>{alert.message.message}</AlertDescription>
      )}
    </Alert>
  );
}
