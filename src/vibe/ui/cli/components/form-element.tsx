import { Box } from "ink";
import type { JSX, RefAttributes } from "react";

import type {
  FormElementProps,
  FormElementRefObject,
} from "../../web/components/form-element";

export type {
  FormElementProps,
  FormElementRefObject,
} from "../../web/components/form-element";

export function FormElement({
  children,
}: FormElementProps & RefAttributes<FormElementRefObject>): JSX.Element {
  return <Box flexDirection="column">{children}</Box>;
}
