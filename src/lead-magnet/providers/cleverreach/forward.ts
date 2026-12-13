// oxlint-disable oxlint-plugin-restricted/no-raw-fetch
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { z } from "zod";

import type { ForwardLeadFn } from "../types";

const cleverreachAuthSchema = z.object({
  access_token: z.string(),
});

const apiContactsUrl =
  "https://rest.cleverreach.com/v3/groups.json/{group_id}/receivers";
const apiDOIMailUrl =
  "https://rest.cleverreach.com/v3/forms.json/{form_id}/send/activate";
const oAuthUrl = "https://rest.cleverreach.com/oauth/token.php";

export const forwardLead: ForwardLeadFn = async (credentials, lead, t) => {
  const {
    cleverreachClientId,
    cleverreachClientSecret,
    cleverreachListId,
    cleverreachFormId,
    cleverreachSource,
  } = credentials;
  const { firstName, email } = lead;

  // oxlint-disable-next-line restricted/no-raw-fetch -- external API
  const authResponse = await fetch(oAuthUrl, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${cleverreachClientId}:${cleverreachClientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }),
  });

  const parsedAuth = cleverreachAuthSchema.safeParse(await authResponse.json());

  if (!authResponse.ok || !parsedAuth.success) {
    return fail({
      message: t("errors.providerError"),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }

  const token = parsedAuth.data.access_token;

  // oxlint-disable-next-line restricted/no-raw-fetch -- external API
  const contactResponse = await fetch(
    apiContactsUrl.replace("{group_id}", cleverreachListId),
    {
      method: "post",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        deactivated: "1",
        registered: String(Date.now() / 1000),
        email,
        ...(cleverreachSource ? { source: cleverreachSource } : {}),
        global_attributes: { firstname: firstName },
      }),
    },
  );

  await contactResponse.json();

  if (!contactResponse.ok) {
    return fail({
      message: t("errors.providerError"),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }

  if (!cleverreachFormId) {
    return success(undefined);
  }

  // oxlint-disable-next-line restricted/no-raw-fetch -- external API
  const doiResponse = await fetch(
    apiDOIMailUrl.replace("{form_id}", cleverreachFormId),
    {
      method: "post",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        email,
        doidata: {
          user_ip: "130.0.76.152",
          referer: "unbottled.ai",
          user_agent: "Linux",
        },
      }),
    },
  );

  await doiResponse.json();

  if (!doiResponse.ok) {
    return fail({
      message: t("errors.providerError"),
      errorType: ErrorResponseTypes.EXTERNAL_SERVICE_ERROR,
    });
  }

  return success(undefined);
};
