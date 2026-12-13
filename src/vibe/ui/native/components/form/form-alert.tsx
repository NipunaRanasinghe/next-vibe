/**
 * Native Form Alert Component
 * Production-ready implementation aligned with web version interfaces
 * Imports types from web version using relative paths to ensure type safety
 */

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  Info,
} from "lucide-react-native";
import type { JSX } from "react";

import { cn } from "../../../../unified-ui/_shared/cn";
// Import all public types from web version (web is source of truth)
import type { FormAlertProps } from "../../../web/components/form/form-alert";
import { Alert, AlertDescription, AlertTitle } from "../alert";

/**
 * Central alert component for forms with consistent styling and icons
 * Provides proper dark mode support and semantic variants
 *
 * Can be used with either:
 * 1. New alert prop from useEndpoint: <FormAlert alert={endpoint.alert} />
 * 2. Legacy individual props: <FormAlert variant="success" title="..." message="..." />
 */
export function FormAlert({
  alert,
  className,
}: FormAlertProps): JSX.Element | null {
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
