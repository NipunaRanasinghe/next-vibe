/**
 * Cron Task Arg Splitter
 * Splits merged flat args (defaultUrlPathParams + defaultConfig) into
 * urlPathParams and data using the endpoint's requestUrlPathParamsSchema.
 */

import "server-only";

import { z } from "zod";

import { getEndpoint } from "@/generated/endpoints/endpoint";

import { type WidgetData, WidgetDataSchema } from "../../core/utils/json";

const widgetRecordSchema = z.record(z.string(), WidgetDataSchema);

/**
 * Split flat merged args into urlPathParams + data using the endpoint's
 * requestUrlPathParamsSchema. Keys that the schema recognises go to urlPathParams;
 * everything else goes to data.
 */
export async function splitTaskArgs(
  path: string,
  mergedArgs: Record<string, WidgetData>,
): Promise<{
  urlPathParams: Record<string, WidgetData>;
  data: Record<string, WidgetData>;
}> {
  const definition = await getEndpoint(path);
  if (!definition) {
    return { urlPathParams: {}, data: mergedArgs };
  }

  const urlParseResult =
    definition.requestUrlPathParamsSchema.safeParse(mergedArgs);
  const parsedRecord = urlParseResult.success
    ? widgetRecordSchema.safeParse(urlParseResult.data)
    : null;
  const urlPathParams: Record<string, WidgetData> = parsedRecord?.success
    ? parsedRecord.data
    : {};

  const urlKeySet = new Set(Object.keys(urlPathParams));
  const data: Record<string, WidgetData> = {};
  for (const [key, value] of Object.entries(mergedArgs)) {
    if (!urlKeySet.has(key)) {
      data[key] = value;
    }
  }

  return { urlPathParams, data };
}
