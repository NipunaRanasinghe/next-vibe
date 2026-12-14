import { z } from "zod";

const httpStatusSchema = z.number().int().min(100).max(599);
const proxyBodyStatusSchema = z.enum(["success", "error", "failed", "failure"]);
const targetNetworkFailureSchema = z.enum(["timeout", "dns", "tls", "reset"]);

export type TargetNetworkFailure = z.infer<typeof targetNetworkFailureSchema>;

/** Use explicit target attribution. Supplier connection failures have their own codes. */
export function targetNetworkFailure(
  error: string | undefined,
): TargetNetworkFailure | undefined {
  if (!error || /\bCODE-(?!0031\b)\d{4}\b|\b(?:proxy|tunnel)\b/i.test(error)) {
    return undefined;
  }
  if (!/\btarget (?:site|host|server|url|connection)\b/i.test(error)) {
    return undefined;
  }
  return networkFailureHint(error);
}

function networkFailureHint(error: string): TargetNetworkFailure | undefined {
  if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND|EAI_AGAIN|\bDNS\b/i.test(error)) {
    return "dns";
  }
  if (/ERR_CERT_|ERR_SSL_|\b(?:TLS|SSL|certificate)\b/i.test(error)) {
    return "tls";
  }
  if (/ERR_CONNECTION_RESET|ECONNRESET|connection reset/i.test(error)) {
    return "reset";
  }
  if (
    /ERR_(?:CONNECTION_)?TIMED_OUT|ETIMEDOUT|timed? out|timeout/i.test(error)
  ) {
    return "timeout";
  }
  return undefined;
}

/** Retain network clues from a supplier error without recording its text. */
export function describeSupplierError(error: string): {
  form: "code-only" | "text";
  networkHint: TargetNetworkFailure | null;
  mentionsProxy: boolean;
  reportsInvalidCommand: boolean;
  /**
   * The supplier could not pass the site's anti-bot challenge in this mode,
   * e.g. "Cloudflare was not solved on requestType request" (live Scrappey
   * answer for a challenge-protected publisher, 2026-12-07).
   */
  reportsUnsolvedChallenge: boolean;
} {
  return {
    form: /^\s*CODE-\d{4}\s*$/i.test(error) ? "code-only" : "text",
    networkHint: networkFailureHint(error) ?? null,
    mentionsProxy: /\b(?:proxy|tunnel)\b/i.test(error),
    reportsInvalidCommand:
      /\b(?:invalid|unsupported|unknown|missing) (?:cmd|command)\b/i.test(
        error,
      ),
    reportsUnsolvedChallenge:
      /\b(?:challenge|captcha|cloudflare|turnstile)\b[^.]{0,40}\bnot (?:been )?solved\b|\bnot (?:been )?solved\b[^.]{0,40}\b(?:challenge|captcha)\b/i.test(
        error,
      ),
  };
}

interface AccessRefusalHeaderEvidence {
  serverVendor: "cloudflare" | "nginx" | "envoy" | "aws" | "other" | null;
  hasCfRay: boolean;
  contentTypeKind: "json" | "text" | "html" | "other" | null;
}

function describeAccessRefusalHeaders(
  headers: Pick<Headers, "get">,
): AccessRefusalHeaderEvidence {
  const server = headers.get("server")?.toLowerCase() ?? "";
  const serverVendor: AccessRefusalHeaderEvidence["serverVendor"] =
    server === ""
      ? null
      : server.includes("cloudflare")
        ? "cloudflare"
        : server.includes("nginx")
          ? "nginx"
          : server.includes("envoy")
            ? "envoy"
            : server.includes("aws") || server.includes("cloudfront")
              ? "aws"
              : "other";
  const contentType = headers.get("content-type")?.toLowerCase() ?? "";
  const contentTypeKind: AccessRefusalHeaderEvidence["contentTypeKind"] =
    contentType === ""
      ? null
      : contentType.includes("json")
        ? "json"
        : contentType.includes("html")
          ? "html"
          : contentType.includes("text/")
            ? "text"
            : "other";
  return {
    serverVendor,
    hasCfRay: Boolean(headers.get("cf-ray")),
    contentTypeKind,
  };
}

/** Small supplier access refusals can arrive outside the JSON envelope. */
export function describeSupplierAccessRefusal(
  raw: string | undefined,
  envelopeMessage: string | undefined,
  headers?: Pick<Headers, "get">,
): {
  bodyKind: "unread" | "empty" | "json" | "markup" | "text";
  reportedReason:
    | "credential"
    | "credits"
    | "ip-restriction"
    | "domain-blocked"
    | "rate-limit"
    | "plan-restriction"
    | "account-suspended"
    | "waf-or-edge"
    | null;
  serverVendor?: AccessRefusalHeaderEvidence["serverVendor"];
  hasCfRay?: boolean;
  contentTypeKind?: AccessRefusalHeaderEvidence["contentTypeKind"];
} {
  const prefix = raw?.slice(0, 512).trimStart();
  const bodyKind =
    prefix === undefined
      ? "unread"
      : prefix === ""
        ? "empty"
        : prefix.startsWith("{") || prefix.startsWith("[")
          ? "json"
          : prefix.startsWith("<")
            ? "markup"
            : "text";
  const headerEvidence: Partial<AccessRefusalHeaderEvidence> = headers
    ? describeAccessRefusalHeaders(headers)
    : {};
  const message =
    envelopeMessage ??
    (bodyKind === "text" && raw && raw.length <= 512 ? raw : "");
  if (
    /\b(?:invalid|expired|revoked|missing) api key\b|\bapi key (?:is )?(?:invalid|expired|revoked|missing|not valid|not found)\b|\b(?:not authorized|unauthorized)\b/iu.test(
      message,
    )
  ) {
    return { bodyKind, reportedReason: "credential", ...headerEvidence };
  }
  if (
    /\binsufficient (?:credits|balance|funds)\b|\b(?:credits|balance|funds) (?:are |is )?(?:exhausted|depleted|too low|empty|zero|below|insufficient)\b|\b(?:out of|no|not enough|low|zero|add|top up|recharge) (?:credits|balance|funds)\b/iu.test(
      message,
    )
  ) {
    return { bodyKind, reportedReason: "credits", ...headerEvidence };
  }
  if (
    /\bip(?: address)? (?:is )?(?:not allowed|not allowlisted|not whitelisted|blocked)\b/iu.test(
      message,
    )
  ) {
    return { bodyKind, reportedReason: "ip-restriction", ...headerEvidence };
  }
  if (
    /\b(?:domain|website|site|url|host|target) (?:is )?(?:blocked|restricted|forbidden|prohibited|blacklisted|not allowed|not supported|disallowed)\b|\b(?:blocked|blacklisted|restricted|prohibited) (?:domain|website|site|url|host)\b/iu.test(
      message,
    )
  ) {
    return { bodyKind, reportedReason: "domain-blocked", ...headerEvidence };
  }
  if (
    /\b(?:rate limit|too many requests|concurrent|concurrency|quota exceeded|daily limit|monthly limit)\b/iu.test(
      message,
    )
  ) {
    return { bodyKind, reportedReason: "rate-limit", ...headerEvidence };
  }
  if (
    /\b(?:subscription|plan|tier|trial)\b[^.]{0,40}\b(?:expired|inactive|required|upgrade|limit|not included)\b|\bupgrade (?:your )?(?:plan|account|subscription)\b/iu.test(
      message,
    )
  ) {
    return { bodyKind, reportedReason: "plan-restriction", ...headerEvidence };
  }
  if (
    /\baccount (?:is |has been )?(?:suspended|disabled|banned|locked|terminated|deactivated)\b/iu.test(
      message,
    )
  ) {
    return { bodyKind, reportedReason: "account-suspended", ...headerEvidence };
  }
  if (
    /\b(?:cloudflare|waf|ray id|attention required|access denied|forbidden)\b/iu.test(
      message,
    ) ||
    headerEvidence.hasCfRay === true
  ) {
    return { bodyKind, reportedReason: "waf-or-edge", ...headerEvidence };
  }
  return { bodyKind, reportedReason: null, ...headerEvidence };
}

// Extract status evidence even when the HTTP status and body disagree.
const proxyStatusSchema = z.object({
  data: proxyBodyStatusSchema.optional().catch(undefined),
  status: proxyBodyStatusSchema.optional().catch(undefined),
  session: z.uuid().optional().catch(undefined),
  error: z.string().max(512).optional().catch(undefined),
  timeElapsed: z.number().nonnegative().optional().catch(undefined),
  solution: z
    .object({
      statusCode: httpStatusSchema.optional().catch(undefined),
      verified: z.boolean().optional().catch(undefined),
      currentUrl: z.string().max(8192).optional().catch(undefined),
      // Anti-bot vendor the supplier detected in front of the target. It names
      // a CDN as well (example.com reports cloudflare), so it attributes time,
      // it does not prove a challenge was solved.
      detectedAntibotProviders: z
        .object({
          primaryProvider: z
            .string()
            .regex(/^[a-z0-9][a-z0-9 ._-]{0,47}$/i)
            .optional()
            .catch(undefined),
        })
        .optional()
        .catch(undefined),
    })
    .optional()
    .catch(undefined),
});

const proxyPageSchema = z.object({
  solution: z.object({
    response: z.string().min(1),
    currentUrl: z.string().min(1).optional().catch(undefined),
    statusCode: httpStatusSchema,
  }),
});

/**
 * A page whose only defect is a missing `solution.statusCode` (prod
 * KJUjRJn0 / yM6fG744: verified browser runs, 200 from Scrappey, full HTML,
 * no target status). The caller decides whether verification lets it count.
 */
const statuslessPageSchema = z.object({
  solution: z.object({
    response: z.string().min(1),
    currentUrl: z.string().min(1).optional().catch(undefined),
  }),
});

export const scrappeyEnvelopeSchema = z.object({
  outcome: z.enum(["decoded", "invalid-json"]),
  status: proxyStatusSchema.optional(),
  page: proxyPageSchema.optional(),
  statuslessPage: statuslessPageSchema.optional(),
  pageIssues: z.array(z.string()).optional(),
  invalidTargetStatusShape: z
    .enum([
      "missing",
      "numeric-string",
      "other-string",
      "number-outside-schema",
      "other-type",
    ])
    .optional(),
});

export type ScrappeyEnvelope = z.infer<typeof scrappeyEnvelopeSchema>;

function statusShape(
  issue: z.core.$ZodIssue,
): ScrappeyEnvelope["invalidTargetStatusShape"] {
  const { input } = issue;
  switch (typeof input) {
    case "undefined":
      return "missing";
    case "string":
      return /^[1-5][0-9]{2}$/.test(input) ? "numeric-string" : "other-string";
    case "number":
      return "number-outside-schema";
    default:
      return "other-type";
  }
}

/** Project the supplier response before any part of it can reach diagnostics. */
export function parseScrappeyBody(
  raw: string,
  upstreamOk: boolean,
): ScrappeyEnvelope {
  try {
    const parsedJson = z.json().safeParse(JSON.parse(raw));
    const body = parsedJson.success ? parsedJson.data : undefined;
    const status = proxyStatusSchema.safeParse(body).data;
    if (!upstreamOk) {
      return { outcome: "decoded", status };
    }
    const parsed = proxyPageSchema.safeParse(body, { reportInput: true });
    if (parsed.success) {
      return { outcome: "decoded", status, page: parsed.data };
    }
    const issue = parsed.error.issues.find(
      ({ path }) => path.join(".") === "solution.statusCode",
    );
    const invalidTargetStatusShape = issue ? statusShape(issue) : undefined;
    const statuslessPage =
      invalidTargetStatusShape === "missing" && parsed.error.issues.length === 1
        ? statuslessPageSchema.safeParse(body).data
        : undefined;
    return {
      outcome: "decoded",
      status,
      statuslessPage,
      pageIssues: parsed.error.issues.map(
        ({ path }) => path.join(".") || "envelope",
      ),
      invalidTargetStatusShape,
    };
  } catch {
    return { outcome: "invalid-json" };
  }
}
