// oxlint-disable oxlint-plugin-restricted/no-raw-fetch
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { z } from "zod";

import type { ForwardLeadFn } from "../types";

const datanextAuthSchema = z.object({
  access_token: z.string(),
});

const apiContactsUrl = "https://dpn-api-core.datanext.nl/api/subscription";
const oAuthUrl = "https://dpn-api-core.datanext.nl/api/authorization/";

export const forwardLead: ForwardLeadFn = async (credentials, lead, t) => {
  const {
    datanextApiKey,
    datanextApiSecret,
    datanextFormId,
    datanextCampaignId,
  } = credentials;
  const { firstName, email } = lead;

  // oxlint-disable-next-line restricted/no-raw-fetch -- external API
  const authResponse = await fetch(oAuthUrl, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${datanextApiKey}:${datanextApiSecret}`).toString("base64")}`,
    },
  });

  const parsedAuth = datanextAuthSchema.safeParse(await authResponse.json());

  if (!authResponse.ok || !parsedAuth.success) {
    return fail({
      message: t("errors.providerError"),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }

  const token = parsedAuth.data.access_token;

  // oxlint-disable-next-line restricted/no-raw-fetch -- external API
  const response = await fetch(apiContactsUrl, {
    method: "post",
    headers: {
      "Content-type": "application/json",
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      formId: datanextFormId,
      campaignId: datanextCampaignId,
      formStep: 0,
      lead: {
        firstName,
        contact: { email },
      },
    }),
  });

  await response.json();

  if (response.ok) {
    return success(undefined);
  }

  return fail({
    message: t("errors.providerError"),
    errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
  });
};
