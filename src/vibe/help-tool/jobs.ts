import {
  CompanyMemberRole,
  type CompanyMemberRoleValue,
} from "@/companies/enum";

import { isToolDiscoverable } from "../agent/chat/settings/tool-preferences";
import type { EndpointMeta, UiJobId } from "../core/definition/endpoints-meta";
import type { CountryLanguage } from "../core/i18n/core/config";
import { permissionsRegistry } from "../core/permissions/registry";
import type { JwtPayloadType } from "../identity/auth/types";
import {
  filterUserPermissionRoles,
  UserPermissionRole,
} from "../identity/roles/enum";
import { Platform } from "../platforms/platforms";
import type { IconKey } from "../unified-ui/widgets/form-fields/icon-field/icons";
import { getAdminToolRole, hasUiPathParameter } from "./admin-classification";
import type { CategoryDefinitionSerialized } from "./category-types";
import { scopedTranslation } from "./jobs/i18n";
import { type ResolvedUiMeta, resolveUiMeta } from "./ui-meta";

const jobIcons: Record<UiJobId, IconKey> = {
  operations: "settings",
  "help-customer": "users",
  "close-month": "book-open",
  "get-paid": "wallet",
  grow: "trending-up",
  "ai-media": "sparkles",
  "pay-bills": "receipt",
  "my-account": "user",
};

export function isCatalogJob(value: string): value is UiJobId {
  return Object.hasOwn(jobIcons, value);
}

export const CATALOG_JOB_IDS = Object.keys(jobIcons).filter(isCatalogJob);

export function catalogJobs(locale: CountryLanguage): {
  id: UiJobId;
  icon: IconKey;
  name: string;
  question: string;
}[] {
  const { t } = scopedTranslation.scopedT(locale);
  return CATALOG_JOB_IDS.map((id) => ({
    id,
    icon: jobIcons[id],
    name: t(`${id}.name`),
    question: t(`${id}.question`),
  }));
}

export function countCatalogJobs(
  entries: readonly { job?: UiJobId }[],
): ReadonlyMap<UiJobId, number> {
  const counts = new Map<UiJobId, number>(CATALOG_JOB_IDS.map((id) => [id, 0]));
  for (const { job } of entries) {
    if (job) {
      counts.set(job, (counts.get(job) ?? 0) + 1);
    }
  }
  return counts;
}

export function isSelfCatalogActor(
  user: JwtPayloadType,
  hasCompany = false,
): boolean {
  return (
    !hasCompany &&
    !user.isPublic &&
    !user.roles.includes(UserPermissionRole.ADMIN) &&
    !user.roles.includes(UserPermissionRole.PARTNER_ADMIN) &&
    !user.roles.includes(UserPermissionRole.PARTNER_EMPLOYEE)
  );
}

export function isPublicPlatformRead(
  endpoint: EndpointMeta,
  user: JwtPayloadType,
  navigation?: CategoryDefinitionSerialized["navigation"],
): boolean {
  return (
    endpoint.method === "GET" &&
    endpoint.ui?.scope === "platform" &&
    endpoint.ui.kind !== "action" &&
    !endpoint.uiHints?.companyInput &&
    !endpoint.credits &&
    !endpoint.requiresConfirmation &&
    !hasUiPathParameter(endpoint.path) &&
    getAdminToolRole(endpoint) === "destination" &&
    endpoint.allowedRoles.includes(UserPermissionRole.PUBLIC) &&
    isToolDiscoverable(endpoint, navigation, "web") &&
    permissionsRegistry.checkPlatformAccess(
      endpoint.allowedRoles,
      Platform.NEXT_PAGE,
    ).allowed &&
    permissionsRegistry.checkRolePermission(
      endpoint.allowedRoles,
      undefined,
      user,
      Platform.NEXT_PAGE,
    )
  );
}

/** Only the PUBLIC permission role: the endpoint serves signed-out visitors. */
function isSignedOutOnly(entry: EndpointMeta): boolean {
  const roles = filterUserPermissionRoles(entry.allowedRoles);
  return roles.length === 1 && roles[0] === UserPermissionRole.PUBLIC;
}

/** Scope the Tools page before applying its pinned, hidden and detail filters. */
export function scopeToolsPageCatalog(
  entries: EndpointMeta[],
  user: JwtPayloadType,
  companyRole?: typeof CompanyMemberRoleValue,
): EndpointMeta[] {
  if (user.isPublic || !user.id) {
    return [];
  }
  // Signed-out flows (sign in, sign-up options) answer a signed-in user as a
  // guest, so they never belong in a signed-in user's menus.
  const signedIn = entries.filter((entry) => !isSignedOutOnly(entry));
  if (!isSelfCatalogActor(user)) {
    return signedIn;
  }
  return signedIn.filter((entry) => {
    const { scope } = resolveUiMeta(entry);
    return (
      scope === "self" ||
      isPublicPlatformRead(entry, user) ||
      (scope === "company" &&
        companyRole !== undefined &&
        (entry.method === "GET" ||
          (companyRole !== CompanyMemberRole.VIEWER &&
            (companyRole !== CompanyMemberRole.MEMBER ||
              entry.category === "pos"))))
    );
  });
}

/** Call on endpoints already authorized for the current web actor. */
export function catalogJobMeta(
  endpoint: EndpointMeta,
  category:
    | Pick<CategoryDefinitionSerialized, "job" | "space" | "navigation">
    | undefined,
  user: JwtPayloadType,
  hasAuthorizedCompany: boolean,
): ResolvedUiMeta | undefined {
  if (user.isPublic || !user.id) {
    return undefined;
  }
  const meta = resolveUiMeta(
    endpoint,
    category?.job ? { job: category.job, space: category.space } : undefined,
  );
  if (meta.scope === "company" && !hasAuthorizedCompany) {
    return undefined;
  }
  if (meta.scope === "self") {
    const job = meta.job === "ai-media" ? meta.job : "my-account";
    return { ...meta, job, space: undefined };
  }
  const placement: ResolvedUiMeta =
    meta.job === "my-account"
      ? { ...meta, job: "operations", space: undefined }
      : meta;
  if (
    user.roles.includes(UserPermissionRole.ADMIN) ||
    isPublicPlatformRead(endpoint, user, category?.navigation)
  ) {
    return placement;
  }
  if (meta.scope === "company" && hasAuthorizedCompany) {
    return placement;
  }
  return undefined;
}
