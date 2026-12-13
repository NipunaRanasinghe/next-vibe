import { Box } from "ink";
import type { JSX } from "react";
import type { FieldPath, FieldValues } from "react-hook-form";

import type { CreateApiEndpointAny } from "../../../../core/definition/endpoint-base";
import type { EndpointFormFieldProps } from "../../../web/components/form/endpoint-form-field";

export type {
  EndpointFormFieldProps,
  FormFieldError,
} from "../../../web/components/form/endpoint-form-field";

export const EndpointFormField: <
  TKey extends string,
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  TEndpoint extends CreateApiEndpointAny,
>(
  props: EndpointFormFieldProps<TKey, TFieldValues, TName, TEndpoint>,
) => JSX.Element = (): JSX.Element => <Box />;
