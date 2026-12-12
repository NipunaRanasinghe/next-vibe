/**
 * Custom Widget for Skills List
 */

"use client";
import { UserRole } from "next-vibe/identity/roles/enum";
import { isCliPlatform } from "next-vibe/platforms/platforms";
import { Button, type ButtonMouseEvent } from "next-vibe/ui/components/button";
import { Div } from "next-vibe/ui/components/div";
import { AlertTriangle } from "next-vibe/ui/components/icons/AlertTriangle";
import { ArrowLeft } from "next-vibe/ui/components/icons/ArrowLeft";
import { ArrowRight } from "next-vibe/ui/components/icons/ArrowRight";
import { CheckCircle2 } from "next-vibe/ui/components/icons/CheckCircle2";
import { ChevronDown } from "next-vibe/ui/components/icons/ChevronDown";
import { Loader2 } from "next-vibe/ui/components/icons/Loader2";
import { LogIn } from "next-vibe/ui/components/icons/LogIn";
import { Maximize } from "next-vibe/ui/components/icons/Maximize";
import { Pencil } from "next-vibe/ui/components/icons/Pencil";
import { Plus } from "next-vibe/ui/components/icons/Plus";
import { Search } from "next-vibe/ui/components/icons/Search";
import { Star } from "next-vibe/ui/components/icons/Star";
import { ThumbsUp } from "next-vibe/ui/components/icons/ThumbsUp";
import { UserPlus } from "next-vibe/ui/components/icons/UserPlus";
import { X } from "next-vibe/ui/components/icons/X";
import { Zap } from "next-vibe/ui/components/icons/Zap";
import { Input } from "next-vibe/ui/components/input";
import { Link } from "next-vibe/ui/components/link";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "next-vibe/ui/components/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "next-vibe/ui/components/select";
import { Span } from "next-vibe/ui/components/span";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "next-vibe/ui/components/tooltip";
import { useSilentHistory } from "next-vibe/ui/hooks/use-navigation";
import { usePathname } from "next-vibe/ui/hooks/use-pathname";
import { useTouchDevice } from "next-vibe/ui/hooks/use-touch-device";
import { getCurrentSearch } from "next-vibe/ui/lib/location";
import { cn } from "next-vibe/unified-ui/_shared/cn";
import { withValue } from "next-vibe/unified-ui/_shared/field-helpers";
import { usePickerCallback } from "next-vibe/unified-ui/_shared/picker-context";
import {
  useWidgetContext,
  useWidgetForm,
  useWidgetNavigation,
  useWidgetPlatform,
  useWidgetTranslation,
  useWidgetValue,
} from "next-vibe/unified-ui/_shared/use-widget-context";
import BadgeWidget from "next-vibe/unified-ui/widgets/display-only/badge/widget";
import IconWidget from "next-vibe/unified-ui/widgets/display-only/icon/widget";
import TextWidget from "next-vibe/unified-ui/widgets/display-only/text/widget";
import { Icon } from "next-vibe/unified-ui/widgets/form-fields/icon-field/icon-component";
import { NavigateButtonWidget } from "next-vibe/unified-ui/widgets/interactive/navigate-button/widget";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useModelSelectorState } from "../chat/model-selector-state";
import { useChatSettings } from "../chat/settings/hooks";
import { parseSkillId } from "../chat/slugify";
import { useProviderAvailability } from "../env-availability-store";
import { getAvailableChatModelCount } from "../models/all-models";
import { ModelCreditDisplay } from "../models/widget/model-credit-display";
import skillDetailDefinitions from "./[id]/definition";
import { useSkillCreateActionRef } from "./create-action-context";
import type definition from "./definition";
import type { SkillListItem } from "./definition";
import { SkillOwnershipType, SkillSourceFilter, SkillTrustLevel } from "./enum";
import { getBestChatModelForFavorite } from "./favorites/[id]/definition";
import { useAddToFavorites, useFavoriteCreate } from "./favorites/create/hooks";
import { useChatFavorites } from "./favorites/hooks/hooks";
import type { SkillsT } from "./i18n";
import { pickSkillVariant } from "./pick-variant";

/**
 * Props for custom widget
 */
interface CustomWidgetProps {
  field: (typeof definition.GET)["fields"];
}

/**
 * Custom container widget for skills list
 */
export function SkillsListContainer({
  field,
}: CustomWidgetProps): React.JSX.Element {
  const children = field.children;
  const { push: navigate } = useWidgetNavigation();
  const context = useWidgetContext();
  const { logger, locale, user } = context;
  const t = useWidgetTranslation<typeof definition.GET>();
  const form = useWidgetForm<typeof definition.GET>();
  const skillsData = useWidgetValue<typeof definition.GET>();
  const platform = useWidgetPlatform();
  const availability = useProviderAvailability();
  // Same availability-aware count the home/pricing pages use - the static
  // count in the definition includes models with no configured provider.
  const isAdmin = !user.isPublic && user.roles.includes(UserRole.ADMIN);
  const pathname = usePathname();
  const isFullPage = pathname.includes("/skills");
  const modelDescriptionField = useMemo(
    () => ({
      ...children.modelDescription,
      // Narrow popover: the title and button say enough. The page has room.
      className: isFullPage ? undefined : "hidden @md:block",
      contentParams: {
        count: getAvailableChatModelCount(isAdmin, availability),
      },
    }),
    [children.modelDescription, isAdmin, availability, isFullPage],
  );
  const onPick = usePickerCallback<{ id: string; name: string }>();
  const isTouch = useTouchDevice();
  const isPublic = user.isPublic;
  const [showSignupPrompt, setShowSignupPrompt] = useState(false);
  const searchQuery = form.watch("query") ?? "";
  const sourceFilter = form.watch("sourceFilter") ?? "";
  const silentHistory = useSilentHistory();
  // Skills page: keep the active tab in the URL (?sourceFilter=my) so refresh,
  // Back and shared links land on the same tab. Built-in is the default.
  const syncSourceFilterToUrl = (value: string): void => {
    const search = new URLSearchParams(getCurrentSearch());
    if (value === SkillSourceFilter.BUILT_IN) {
      search.delete("sourceFilter");
    } else {
      search.set("sourceFilter", value.split(".").pop() ?? value);
    }
    const query = search.toString();
    silentHistory.replaceState(`${pathname}${query ? `?${query}` : ""}`);
  };

  // Read active favorite from settings so activate state reflects correctly
  const { settings } = useChatSettings(user, logger);
  const settingsActiveFavoriteId = settings?.activeFavoriteId ?? null;

  // Fetch favorites to calculate favoriteIds for each skill
  const { favorites } = useChatFavorites(logger, {
    activeFavoriteId: settingsActiveFavoriteId,
  });
  const activeFavoriteId = settingsActiveFavoriteId;

  // Group favorites by base skill ID (for skill-level indicators)
  // fav.skillId is merged format "slug" or "slug__variantId" - extract base slug
  const favoritesBySkill = useMemo(() => {
    const map: Record<string, string[]> = {};
    if (favorites) {
      for (const fav of favorites) {
        const baseSkillId = parseSkillId(fav.skillId).skillId;
        if (!map[baseSkillId]) {
          map[baseSkillId] = [];
        }
        map[baseSkillId].push(fav.id);
      }
    }
    return map;
  }, [favorites]);

  // Per-variant favorites map: merged skillId -> favoriteId[]
  const favoritesByVariant = useMemo(() => {
    const map: Record<string, string[]> = {};
    if (favorites) {
      for (const fav of favorites) {
        if (parseSkillId(fav.skillId).variantId) {
          const key = fav.skillId;
          if (!map[key]) {
            map[key] = [];
          }
          map[key].push(fav.id);
        }
      }
    }
    return map;
  }, [favorites]);

  // When query is active: server already filtered by source - flatten all sections
  // into a single ranked list (VERIFIED first, then by voteCount desc).
  // When no query: return sections as-is (server already applied source filter).
  const filteredSections = useMemo(() => {
    const sections = skillsData?.sections;
    if (!sections) {
      return null;
    }
    if (!searchQuery.trim()) {
      return sections;
    }
    // Server already filtered by source - just flatten and rank
    const allSkills = sections.flatMap((section) => section.skills);
    const ranked = allSkills.toSorted((a, b) => {
      const aVerified = a.trustLevel === SkillTrustLevel.VERIFIED ? 0 : 1;
      const bVerified = b.trustLevel === SkillTrustLevel.VERIFIED ? 0 : 1;
      if (aVerified !== bVerified) {
        return aVerified - bVerified;
      }
      return (b.voteCount ?? 0) - (a.voteCount ?? 0);
    });
    if (ranked.length === 0) {
      return [];
    }
    return [
      {
        sectionIcon: "search" as const,
        sectionTitle: t("get.search.results"),
        // Count unique skills - variants of the same skill are separate items
        sectionCount: new Set(
          ranked.map((s) => parseSkillId(s.skillId).skillId),
        ).size,
        skills: ranked,
      },
    ];
  }, [skillsData?.sections, searchQuery, t]);

  const handleCreateCustomClick = async (): Promise<void> => {
    if (isPublic) {
      // Show signup prompt for public users
      setShowSignupPrompt(true);
    } else {
      // Navigate to skill create for authenticated users
      const createSkillDefinitions = await import("./create/definition");
      navigate(createSkillDefinitions.default.POST, {
        replaceOnSuccess: {
          endpoint: skillDetailDefinitions.GET,
          getUrlPathParams: (responseData) => ({ id: responseData.id }),
          prefillFromGet: true,
          getEndpoint: skillDetailDefinitions.GET,
        },
      });
    }
  };

  // A host page (the /skills hero) can own the create button: hand it our
  // handler so guests still get the signup prompt and members the inline form.
  const hostCreateRef = useSkillCreateActionRef();
  useEffect(() => {
    if (!hostCreateRef) {
      return undefined;
    }
    hostCreateRef.current = (): void => {
      void handleCreateCustomClick();
    };
    return (): void => {
      hostCreateRef.current = null;
    };
  });

  // CLI picker mode: render a keyboard-navigable Select instead of the full card UI.
  // onPick is set when this list was pushed via navigation.push with a pickerCallback.
  if (onPick && platform !== undefined && isCliPlatform(platform)) {
    const allSkills = skillsData?.sections.flatMap((s) => s.skills) ?? [];
    return (
      <Select
        onValueChange={(id) => {
          const skill = allSkills.find(
            (s) => parseSkillId(s.skillId).skillId === id,
          );
          if (skill) {
            onPick({ id, name: skill.name });
          }
        }}
      >
        <SelectTrigger>
          <SelectValue placeholder={t("get.search.placeholder")} />
        </SelectTrigger>
        <SelectContent>
          {allSkills.map((skill) => {
            const id = parseSkillId(skill.skillId).skillId;
            return (
              <SelectItem key={id} value={id}>
                {skill.name}
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>
    );
  }

  // Show signup prompt if public user clicked create
  if (isPublic && showSignupPrompt) {
    return (
      <Div className="flex flex-col gap-0">
        {/* Top Actions: Back */}
        <Div className="flex flex-row gap-2 px-4 py-4">
          <Button
            type="button"
            variant="outline"
            size="default"
            onClick={() => setShowSignupPrompt(false)}
            className="gap-2"
          >
            <ArrowLeft className="h-4 w-4" />
            {t("get.signupPrompt.backButton")}
          </Button>
        </Div>

        {/* Signup Prompt */}
        <Div className="border-t border-border p-6">
          <Div className="max-w-md mx-auto flex flex-col gap-6 text-center">
            <Div className="text-xl font-semibold">
              {t("get.signupPrompt.title")}
            </Div>
            <Div className="text-muted-foreground">
              {t("get.signupPrompt.description")}
            </Div>

            {/* CTA Links */}
            <Div className="flex flex-col gap-3 mt-4">
              <Link href={`/${locale}/user/signup`} className="no-underline">
                <Button
                  type="button"
                  variant="default"
                  size="lg"
                  className="gap-2 w-full"
                >
                  <UserPlus className="h-4 w-4" />
                  {t("get.signupPrompt.signupButton")}
                </Button>
              </Link>
              <Link href={`/${locale}/user/login`} className="no-underline">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  className="gap-2 w-full"
                >
                  <LogIn className="h-4 w-4" />
                  {t("get.signupPrompt.loginButton")}
                </Button>
              </Link>
            </Div>
          </Div>
        </Div>
      </Div>
    );
  }

  // Popover/modal header: Back + title + Create + Fullscreen. Sticky so it
  // stays visible while the popover scrolls. The /skills page has its own
  // hero (title + create CTA), so it gets no header here.
  const popoverHeader = isFullPage ? null : (
    <Div className="flex flex-row items-center gap-2 px-3 py-2">
      <NavigateButtonWidget field={children.backButton} />
      <Span className="truncate text-base font-semibold tracking-tight">
        {t("get.titleShort")}
      </Span>
      <Div className="ml-auto flex items-center gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 gap-1.5"
          title={t("get.createButton.label")}
          onClick={handleCreateCustomClick}
        >
          <Plus className="h-4 w-4" />
          <Span className="hidden @[26rem]:inline">
            {t("get.createButton.label")}
          </Span>
        </Button>
        <Link
          href={`/${locale}/skills`}
          className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title={t("get.openFullPage")}
          aria-label={t("get.openFullPage")}
        >
          <Maximize className="h-4 w-4" />
        </Link>
      </Div>
    </Div>
  );

  // Loading state - show spinner that fills the scrollable area
  if (!skillsData) {
    return (
      <Div className="@container flex flex-col gap-0">
        {popoverHeader !== null && (
          <Div className="sticky top-0 z-10 border-b border-border bg-popover">
            {popoverHeader}
          </Div>
        )}
        <Div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </Div>
      </Div>
    );
  }

  const sections = filteredSections ?? skillsData.sections;

  // Both public and authenticated users see the same skill list.
  // `@container`: the card grid follows the widget's own width (narrow
  // popover = one column, page = two or three), never the viewport.
  return (
    <Div className="@container flex flex-col gap-0">
      {/* Content - scroll is owned by the surrounding container (popover or page) */}
      <Div className={isFullPage ? "" : "px-3 pb-3 sm:px-4 sm:pb-4"}>
        {/* Sticky stack: popover header (popover only) + search + source
            tabs, so filtering stays one move away while the list scrolls.
            Opaque background: cards never show through. */}
        <Div
          className={cn(
            "sticky top-0 z-20 flex flex-col",
            isFullPage
              ? "mb-4 bg-background py-2 @md:py-3"
              : "-mx-3 mb-4 border-b border-border bg-popover sm:-mx-4",
          )}
        >
          {popoverHeader}
          <Div
            className={cn(
              "flex flex-wrap items-center gap-2",
              !isFullPage && "px-3 pb-3 sm:px-4",
            )}
          >
            {/* Search bar */}
            <Div className="relative min-w-0 basis-full @md:min-w-[10rem] @md:flex-1 @md:basis-0">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                type="text"
                value={searchQuery}
                onChange={(e) =>
                  form.setValue("query", e.target.value, {
                    shouldValidate: true,
                    shouldDirty: true,
                    shouldTouch: true,
                  })
                }
                placeholder={t("get.search.placeholder")}
                className="h-10 pl-9 pr-9 text-sm"
              />
              {searchQuery && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 p-0"
                  onClick={() =>
                    form.setValue("query", "", {
                      shouldValidate: true,
                      shouldDirty: true,
                      shouldTouch: true,
                    })
                  }
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </Div>

            {/* Source filter pills */}
            <Div
              className={cn(
                "grid w-full rounded-lg bg-muted p-1 @md:flex @md:w-auto",
                isPublic ? "grid-cols-2" : "grid-cols-3",
              )}
            >
              {(
                [
                  {
                    value: SkillSourceFilter.BUILT_IN,
                    label: "enums.source.builtIn" as const,
                  },
                  {
                    value: SkillSourceFilter.COMMUNITY,
                    label: "enums.source.community" as const,
                  },
                  ...(!isPublic
                    ? [
                        {
                          value: SkillSourceFilter.MY,
                          label: "enums.source.my" as const,
                        },
                      ]
                    : []),
                ] as const
              ).map((filter) => {
                const isActive = sourceFilter === filter.value;
                return (
                  <Button
                    key={filter.value}
                    type="button"
                    variant="ghost"
                    size="unset"
                    onClick={() => {
                      form.setValue("sourceFilter", filter.value, {
                        shouldValidate: true,
                        shouldDirty: true,
                        shouldTouch: true,
                      });
                      if (isFullPage) {
                        syncSourceFilterToUrl(filter.value);
                      }
                    }}
                    className={cn(
                      "h-8 justify-center rounded-md px-3 text-xs font-medium",
                      isActive
                        ? "bg-card text-foreground shadow-sm ring-1 ring-border dark:bg-foreground/10"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {t(filter.label)}
                  </Button>
                );
              })}
            </Div>
          </Div>
        </Div>

        {/* Direct model access - compact row, any model without a skill */}
        {!searchQuery.trim() && (
          <Div className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
            {/* Narrow popover: title row + full-width button, no icon, so
                the title never wraps beside the button */}
            <Div className="hidden @md:block">
              <IconWidget field={children.icon} fieldName="icon" />
            </Div>
            <Div className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
              <TextWidget field={children.name} fieldName="name" />
              <TextWidget
                field={modelDescriptionField}
                fieldName="modelDescription"
              />
            </Div>
            <Div className="w-full shrink-0 @2xl:w-auto [&_button]:w-full @2xl:[&_button]:w-auto">
              <NavigateButtonWidget field={children.selectButton} />
            </Div>
          </Div>
        )}

        {/* Sections */}
        <Div className={cn("flex flex-col", isFullPage ? "gap-10" : "gap-7")}>
          {sections.length === 0 ? (
            <Div className="text-center text-sm text-muted-foreground py-8">
              {t("get.search.noResults")}
            </Div>
          ) : null}
          {sections.map((section, idx) => (
            <Div key={idx} className="flex flex-col gap-3">
              {/* Section Header - count = skills, not model variants */}
              <Div className="flex items-center gap-2 px-0.5">
                <IconWidget
                  field={withValue(
                    children.sections.child.children.sectionIcon,
                    section.sectionIcon,
                    section,
                  )}
                  fieldName={`sections.${idx}.sectionIcon`}
                />
                <TextWidget
                  field={withValue(
                    {
                      ...children.sections.child.children.sectionTitle,
                      // Popover: section titles must not outweigh the cards.
                      size: isFullPage ? ("lg" as const) : ("base" as const),
                    },
                    section.sectionTitle,
                    section,
                  )}
                  fieldName={`sections.${idx}.sectionTitle`}
                />
                <BadgeWidget
                  field={withValue(
                    children.sections.child.children.sectionCount,
                    groupSkillItems(section.skills).length,
                    section,
                  )}
                  fieldName={`sections.${idx}.sectionCount`}
                />
              </Div>

              {/* Skills with Browse All / Show More */}
              {section.skills && section.skills.length > 0 && (
                <CollapsibleSkillSection
                  skills={section.skills}
                  idx={idx}
                  navigate={navigate}
                  logger={logger}
                  user={user}
                  locale={locale}
                  isTouch={isTouch}
                  t={t}
                  favoritesBySkill={favoritesBySkill}
                  favoritesByVariant={favoritesByVariant}
                  activeFavoriteId={activeFavoriteId}
                  pageMode={isFullPage}
                >
                  {children}
                </CollapsibleSkillSection>
              )}
            </Div>
          ))}
        </Div>
      </Div>
    </Div>
  );
}

/**
 * Collapsible Skill Section Component
 *
 * Features:
 * - Shows first 3 skills by default
 * - Elegant "Show X more" button with smooth animation
 * - Gradient fade hint when collapsed
 * - Animated expand/collapse with height transition
 * - Groups variant items (isVariant=true) under a shared card header
 */
export const INITIAL_VISIBLE_COUNT = 4;
/** Page grid shows two full rows of three (or three of two) before "more". */
export const PAGE_INITIAL_VISIBLE_COUNT = 6;

/** Group consecutive variant items by skill id into renderable units */
export type SkillGroup =
  | { type: "single"; item: SkillListItem }
  | { type: "variants"; id: string; items: SkillListItem[] };

export function getSkillReferenceIds(skill: SkillListItem): string[] {
  return [parseSkillId(skill.skillId).skillId];
}

export function getFavoriteIdsForSkill(
  favoritesBySkill: Record<string, string[]>,
  skill: SkillListItem,
): string[] {
  const favoriteIds: string[] = [];
  for (const skillReferenceId of getSkillReferenceIds(skill)) {
    const ids = favoritesBySkill[skillReferenceId];
    if (ids) {
      favoriteIds.push(...ids);
    }
  }
  return favoriteIds;
}

export function getFavoriteIdsForVariant(
  favoritesByVariant: Record<string, string[]>,
  skill: SkillListItem,
): string[] {
  if (!skill.isVariant) {
    return [];
  }

  // favoritesByVariant is keyed by merged skillId (e.g. "thea__brilliant")
  const ids = favoritesByVariant[skill.skillId];
  return ids ?? [];
}

export function groupSkillItems(skills: SkillListItem[]): SkillGroup[] {
  const groups: SkillGroup[] = [];
  const seen = new Set<string>();
  for (const item of skills) {
    const baseId = parseSkillId(item.skillId).skillId;
    if (!item.isVariant) {
      groups.push({ type: "single", item });
      continue;
    }
    if (!seen.has(baseId)) {
      seen.add(baseId);
      const variants = skills.filter(
        (s) => parseSkillId(s.skillId).skillId === baseId && s.isVariant,
      );
      groups.push({ type: "variants", id: baseId, items: variants });
    }
  }
  return groups;
}

export function CollapsibleSkillSection({
  skills,
  idx,

  children,
  navigate,
  logger,
  user,
  locale,
  isTouch,
  t,
  favoritesBySkill,
  favoritesByVariant,
  activeFavoriteId,
  pageMode = false,
}: {
  skills: SkillListItem[];
  idx: number;

  children: (typeof definition.GET)["fields"]["children"];
  navigate: ReturnType<typeof useWidgetNavigation>["push"];
  logger: ReturnType<typeof useWidgetContext>["logger"];
  user: ReturnType<typeof useWidgetContext>["user"];
  locale: ReturnType<typeof useWidgetContext>["locale"];
  isTouch: boolean;
  t: SkillsT;
  favoritesBySkill: Record<string, string[]>;
  favoritesByVariant: Record<string, string[]>;
  activeFavoriteId: string | null;
  /**
   * Full page (/skills): cards become real links to /skill/<id>, sit in a
   * 1-3 column grid (by widget width), and collapsed cards stay in the HTML
   * (hidden) so crawlers see every skill. Popover/modal: inline navigation,
   * one column, collapsed cards are not rendered.
   */
  pageMode?: boolean;
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const groups = useMemo(() => groupSkillItems(skills), [skills]);
  const initialVisible = pageMode
    ? PAGE_INITIAL_VISIBLE_COUNT
    : INITIAL_VISIBLE_COUNT;
  const totalCount = groups.length;
  const hasMore = totalCount > initialVisible;
  const renderedGroups =
    expanded || pageMode ? groups : groups.slice(0, initialVisible);
  const hiddenCount = totalCount - initialVisible;
  const cardHref = (id: string): string | undefined =>
    pageMode ? `/${locale}/skill/${encodeURIComponent(id)}` : undefined;

  return (
    <Div className="flex flex-col gap-3">
      {/* Skill Cards */}
      <Div
        className={cn(
          "grid grid-cols-1 gap-3",
          pageMode && "@2xl:grid-cols-2 @5xl:grid-cols-3",
        )}
      >
        {renderedGroups.map((group, groupIdx) =>
          group.type === "single" ? (
            <SkillCard
              key={group.item.skillId}
              className={
                !expanded && groupIdx >= initialVisible ? "hidden" : undefined
              }
              href={cardHref(parseSkillId(group.item.skillId).skillId)}
              char={group.item}
              idx={idx}
              navigate={navigate}
              logger={logger}
              user={user}
              locale={locale}
              isTouch={isTouch}
              t={t}
              favoriteIds={getFavoriteIdsForSkill(favoritesBySkill, group.item)}
              activeFavoriteId={activeFavoriteId}
            >
              {children}
            </SkillCard>
          ) : (
            <VariantGroupCard
              key={group.id}
              className={
                !expanded && groupIdx >= initialVisible ? "hidden" : undefined
              }
              href={cardHref(group.id)}
              items={group.items}
              idx={idx}
              fieldDefs={children}
              navigate={navigate}
              logger={logger}
              user={user}
              locale={locale}
              isTouch={isTouch}
              t={t}
              favoritesBySkill={favoritesBySkill}
              favoritesByVariant={favoritesByVariant}
              activeFavoriteId={activeFavoriteId}
            />
          ),
        )}
      </Div>

      {/* Show more / Show less */}
      {hasMore && (
        <Button
          variant="ghost"
          size="sm"
          className="h-9 gap-2 self-center rounded-lg px-4 text-sm font-medium text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((v) => !v)}
        >
          <ChevronDown
            className={cn(
              "h-4 w-4 transition-transform",
              expanded && "rotate-180",
            )}
          />
          <Span>
            {expanded
              ? t("get.section.showLess")
              : t("get.section.showMore", { count: hiddenCount })}
          </Span>
        </Button>
      )}
    </Div>
  );
}

/**
 * Shared body of a skill card: icon, name + badges, tagline, description,
 * optional meta row, actions on the right.
 *
 * With `href` (full page) the name is a real link whose `::after` covers the
 * body, so the whole card opens the skill page while crawlers and middle-click
 * get a plain <a>. Without it (popover/modal) the body opens the inline view.
 * Actions sit above the link overlay and never trigger it.
 */
function SkillCardBody({
  href,
  onOpen,
  icon,
  name,
  badges,
  tagline,
  description,
  meta,
  actions,
}: {
  href: string | undefined;
  onOpen: () => void;
  icon: React.ReactNode;
  name: React.ReactNode;
  badges?: React.ReactNode;
  tagline: React.ReactNode;
  description: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
}): React.JSX.Element {
  return (
    <Div
      className={cn(
        "relative flex flex-1 flex-col gap-2 p-3",
        href === undefined && "cursor-pointer",
      )}
      onClick={href === undefined ? onOpen : undefined}
    >
      <Div className="flex items-start gap-3">
        <Div className="shrink-0">{icon}</Div>
        <Div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
          <Div className="flex min-w-0 items-center gap-1.5">
            {href !== undefined ? (
              <Link
                href={href}
                className="min-w-0 break-words no-underline after:absolute after:inset-0 after:rounded-t-xl after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
              >
                {name}
              </Link>
            ) : (
              <Div className="min-w-0 break-words">{name}</Div>
            )}
            {badges}
          </Div>
          <Div className="min-w-0 [&_span]:block [&_span]:truncate">
            {tagline}
          </Div>
        </Div>
        {actions !== undefined && (
          <Div
            className="relative z-[1] flex shrink-0 items-center gap-1"
            onClick={(e) => e.stopPropagation()}
          >
            {actions}
          </Div>
        )}
      </Div>
      {/* TextWidget renders a flex span; clamp that span itself */}
      <Div className="[&_span]:line-clamp-2">{description}</Div>
      {meta !== undefined && (
        <Div className="mt-auto flex flex-col">{meta}</Div>
      )}
    </Div>
  );
}

/**
 * Variant Group Card - renders a skill group header with compact variant rows below.
 * Mirrors the favorites grouping visual pattern.
 */
export function VariantGroupCard({
  items,
  idx,
  href,
  className,
  fieldDefs,
  navigate,
  logger,
  user,
  locale,
  isTouch,
  t,
  favoritesBySkill,
  favoritesByVariant,
  activeFavoriteId,
}: {
  items: SkillListItem[];
  idx: number;
  /** Real page for the skill (full page); undefined = inline navigation. */
  href?: string;
  className?: string;
  fieldDefs: (typeof definition.GET)["fields"]["children"];
  navigate: ReturnType<typeof useWidgetNavigation>["push"];
  logger: ReturnType<typeof useWidgetContext>["logger"];
  user: ReturnType<typeof useWidgetContext>["user"];
  locale: ReturnType<typeof useWidgetContext>["locale"];
  isTouch: boolean;
  t: SkillsT;
  favoritesBySkill: Record<string, string[]>;
  favoritesByVariant: Record<string, string[]>;
  activeFavoriteId: string | null;
}): React.JSX.Element {
  const onPick = usePickerCallback<{ id: string; name: string }>();
  const [variantsExpanded, setVariantsExpanded] = useState(false);
  const { addFavorite, isLoading: isAddingMissing } = useFavoriteCreate(
    user,
    logger,
  );

  const handleAddMissingVariants = useCallback((): void => {
    void (async (): Promise<void> => {
      const firstItem = items[0];
      if (!firstItem) {
        return;
      }
      const baseAllFavIds = getFavoriteIdsForSkill(favoritesBySkill, firstItem);
      for (const v of items) {
        const vFavIds = v.isVariant
          ? getFavoriteIdsForVariant(favoritesByVariant, v)
          : baseAllFavIds;
        if (vFavIds.length > 0) {
          continue;
        }
        await addFavorite({
          skillId: v.skillId,
          icon: v.icon,
          modelSelection: null,
          voiceModelSelection: null,
          sttModelSelection: null,
          imageVisionModelSelection: null,
          videoVisionModelSelection: null,
          audioVisionModelSelection: null,
          imageGenModelSelection: null,
          musicGenModelSelection: null,
          videoGenModelSelection: null,
        });
      }
    })();
  }, [items, favoritesByVariant, favoritesBySkill, addFavorite]);

  const first = items[0];
  if (!first) {
    return <></>;
  }
  const skillId = parseSkillId(first.skillId).skillId;
  const allFavoriteIds = getFavoriteIdsForSkill(favoritesBySkill, first);
  const isInCollection = allFavoriteIds.length > 0;
  const isActive =
    activeFavoriteId !== null && allFavoriteIds.includes(activeFavoriteId);

  const missingVariantCount = items.filter((v) => {
    const vFavIds = v.isVariant
      ? getFavoriteIdsForVariant(favoritesByVariant, v)
      : allFavoriteIds;
    return vFavIds.length === 0;
  }).length;
  const allVariantsFavorited = items.length > 0 && missingVariantCount === 0;

  const openDetail = (): void => {
    if (onPick) {
      onPick({ id: skillId, name: first.name });
    } else {
      navigate(skillDetailDefinitions.GET, {
        urlPathParams: { id: skillId },
      });
    }
  };

  return (
    <Div
      className={cn(
        "@container group/card flex flex-col overflow-hidden rounded-xl border bg-card transition-colors",
        isActive
          ? "border-primary/50 ring-1 ring-primary/30"
          : isInCollection
            ? "border-primary/25"
            : "border-border hover:border-foreground/20",
        className,
      )}
    >
      {/* Group header - whole area opens the skill (a real link on the page) */}
      <SkillCardBody
        href={href}
        onOpen={openDetail}
        icon={
          <IconWidget
            field={withValue(
              fieldDefs.sections.child.children.skills.child.children.icon,
              first.icon,
              first,
            )}
            fieldName={`sections.${idx}.skills.${skillId}.icon`}
          />
        }
        name={
          <TextWidget
            field={withValue(
              fieldDefs.sections.child.children.skills.child.children.name,
              first.name,
              first,
            )}
            fieldName={`sections.${idx}.skills.${skillId}.name`}
          />
        }
        badges={
          isInCollection ? (
            <Star
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-primary",
                isActive && "fill-primary",
              )}
            />
          ) : null
        }
        tagline={
          <TextWidget
            field={withValue(
              fieldDefs.sections.child.children.skills.child.children.tagline,
              first.tagline,
              first,
            )}
            fieldName={`sections.${idx}.skills.${skillId}.tagline`}
          />
        }
        description={
          <TextWidget
            field={withValue(
              fieldDefs.sections.child.children.skills.child.children
                .description,
              first.description,
              first,
            )}
            fieldName={`sections.${idx}.skills.${skillId}.description`}
          />
        }
        meta={
          /* Variants toggle - rows are collapsed by default */
          <Button
            type="button"
            variant="ghost"
            size="unset"
            className="relative z-[1] -ml-1 inline-flex h-7 items-center gap-1 self-start rounded-md px-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            aria-expanded={variantsExpanded}
            onClick={(e) => {
              e.stopPropagation();
              setVariantsExpanded((v) => !v);
            }}
          >
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 transition-transform",
                variantsExpanded && "rotate-180",
              )}
            />
            <Span>{t("get.card.showVariants", { count: items.length })}</Span>
          </Button>
        }
        actions={
          <>
            {/* Primary action: add every variant to favorites, or show it's added */}
            {!onPick &&
              (allVariantsFavorited ? (
                <Span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <Span className="hidden @[20rem]:inline">
                    {t("get.card.actions.added")}
                  </Span>
                </Span>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 shrink-0 gap-1 px-2.5 text-xs text-primary hover:bg-primary/10 hover:text-primary"
                  onClick={(e): void => {
                    e.stopPropagation();
                    handleAddMissingVariants();
                  }}
                  disabled={isAddingMissing}
                  title={t("get.card.actions.addMissing")}
                >
                  {isAddingMissing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  {/* Partly added: offer the rest, in words */}
                  {isInCollection
                    ? t("get.card.actions.addMore", {
                        count: missingVariantCount,
                      })
                    : t("get.card.actions.add")}
                </Button>
              ))}
            {/* Owner-only: Add Variant button */}
            {first.ownershipType === SkillOwnershipType.USER && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 flex-shrink-0"
                title={t("get.card.actions.addVariant")}
                onClick={(e): void => {
                  e.stopPropagation();
                  void (async (): Promise<void> => {
                    const def = await import("./[id]/definition");
                    navigate(def.default.PATCH, {
                      urlPathParams: { id: skillId },
                      prefillFromGet: true,
                      getEndpoint: def.default.GET,
                    });
                  })();
                }}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            )}
          </>
        }
      />

      {/* Variant rows - one per variant */}
      {variantsExpanded &&
        items.map((variant, vIdx) => {
          const variantFavoriteIds = variant.isVariant
            ? getFavoriteIdsForVariant(favoritesByVariant, variant)
            : allFavoriteIds;
          return (
            <VariantRow
              key={`${variant.skillId}-${vIdx}`}
              char={variant}
              skillId={skillId}
              idx={idx}
              vIdx={vIdx}
              fieldDefs={fieldDefs}
              navigate={navigate}
              logger={logger}
              user={user}
              locale={locale}
              isTouch={isTouch}
              t={t}
              favoriteIds={variantFavoriteIds}
              activeFavoriteId={activeFavoriteId}
            />
          );
        })}
    </Div>
  );
}

/**
 * Compact variant row - model icon + variantName + modelInfo + provider + credits + actions
 */
export function VariantRow({
  char,
  skillId,
  idx,
  vIdx,
  fieldDefs,
  navigate,
  logger,
  user,
  locale,
  isTouch,
  t,
  favoriteIds,
  activeFavoriteId,
}: {
  char: SkillListItem;
  skillId: string;
  idx: number;
  vIdx: number;
  fieldDefs: (typeof definition.GET)["fields"]["children"];
  navigate: ReturnType<typeof useWidgetNavigation>["push"];
  logger: ReturnType<typeof useWidgetContext>["logger"];
  user: ReturnType<typeof useWidgetContext>["user"];
  locale: ReturnType<typeof useWidgetContext>["locale"];
  isTouch: boolean;
  t: SkillsT;
  favoriteIds: string[];
  activeFavoriteId: string | null;
}): React.JSX.Element {
  const isInCollection = favoriteIds.length > 0;
  const isActive =
    activeFavoriteId !== null && favoriteIds.includes(activeFavoriteId);
  const [showActions, setShowActions] = useState(false);
  const onPick = usePickerCallback<{ id: string; name: string }>();

  return (
    <Div
      className="group/row border-t border-border/40"
      onMouseEnter={() => !isTouch && setShowActions(true)}
      onMouseLeave={() => !isTouch && setShowActions(false)}
    >
      {/* Row content */}
      <Div
        className="flex cursor-pointer items-start gap-2 px-3 py-2 transition-colors hover:bg-muted/30"
        onClick={() => {
          if (onPick) {
            onPick({ id: skillId, name: char.name });
          } else {
            navigate(skillDetailDefinitions.GET, {
              urlPathParams: { id: skillId },
            });
          }
        }}
      >
        {/* Two lines, so narrow cards (popover, 3-column grid) never squeeze:
            variant name, then model + provider + price */}
        <Div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {char.variantName && (
            <Span className="text-sm font-medium text-foreground">
              {char.variantName}
            </Span>
          )}
          <Div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            {/* Model icon */}
            <IconWidget
              field={withValue(
                fieldDefs.sections.child.children.skills.child.children
                  .modelIcon,
                char.modelIcon,
                char,
              )}
              fieldName={`sections.${idx}.skills.${skillId}.${vIdx}.modelIcon`}
            />

            {/* Model info */}
            <TextWidget
              field={withValue(
                fieldDefs.sections.child.children.skills.child.children
                  .modelInfo,
                char.modelInfo,
                char,
              )}
              fieldName={`sections.${idx}.skills.${skillId}.${vIdx}.modelInfo`}
            />

            <Span className="hidden @sm:inline text-xs text-muted-foreground">
              {t("get.response.skills.skill.separator.content")}
            </Span>

            {/* Provider */}
            <TextWidget
              field={withValue(
                fieldDefs.sections.child.children.skills.child.children
                  .modelProvider,
                char.modelProvider,
                char,
              )}
              fieldName={`sections.${idx}.skills.${skillId}.${vIdx}.modelProvider`}
            />

            {/* Credits */}
            {char.modelId && (
              <ModelCreditDisplay
                modelId={char.modelId}
                variant="text"
                className="text-xs text-muted-foreground"
                locale={locale}
              />
            )}
          </Div>
        </Div>

        {/* Active indicator */}
        {isActive && (
          <Div className="ml-auto flex-shrink-0">
            <Star className="h-3 w-3 fill-primary text-primary" />
          </Div>
        )}

        {/* Touch toggle */}
        {isTouch && (
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0 ml-auto flex-shrink-0"
            onClick={(e) => {
              e.stopPropagation();
              setShowActions(!showActions);
            }}
          >
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 transition-transform",
                showActions && "rotate-180",
              )}
            />
          </Button>
        )}
      </Div>

      {/* Hover action bar */}
      <Div
        className={cn(
          "transition-all duration-200 ease-out overflow-hidden",
          showActions || (isTouch && showActions) ? "max-h-20" : "max-h-0",
          !isTouch && "group-hover/row:max-h-20",
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <Div className="flex min-h-[2.5rem] flex-wrap items-center gap-2 border-t bg-muted/50 px-3 py-1.5">
          {isInCollection ? (
            <SkillFavoriteActions
              char={char}
              favoriteCount={favoriteIds.length}
              favoriteIds={favoriteIds}
              activeFavoriteId={activeFavoriteId}
              navigate={navigate}
              logger={logger}
              user={user}
              locale={locale}
              t={t}
            />
          ) : (
            <>
              <Span className="text-xs text-muted-foreground flex-shrink-0">
                {t("get.card.actions.addToCollection")}
              </Span>
              <Div className="flex items-center gap-1.5 ml-auto flex-shrink-0">
                <EditFavBeforeAddButton
                  char={char}
                  navigate={navigate}
                  logger={logger}
                  user={user}
                  locale={locale}
                  variant="ghost"
                  className="h-6 gap-1 text-xs px-2"
                >
                  <Pencil className="h-3 w-3" />
                  {t("get.card.actions.customize")}
                </EditFavBeforeAddButton>
                <AddToFavoritesButton
                  char={char}
                  logger={logger}
                  user={user}
                  locale={locale}
                  variant="default"
                  className="h-6 gap-1 text-xs px-2"
                >
                  <Zap className="h-3 w-3" />
                  {t("get.card.actions.quick")}
                </AddToFavoritesButton>
              </Div>
            </>
          )}
        </Div>
      </Div>
    </Div>
  );
}

/** Icon-only secondary card action with a tooltip (vote, report, edit). */
function SkillCardIconAction({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn(
              "h-7 w-7 p-0 text-muted-foreground hover:text-foreground",
              className,
            )}
            aria-label={label}
            onClick={(e): void => {
              e.stopPropagation();
              onClick();
            }}
          >
            {children}
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          <Span>{label}</Span>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * Skill Card Component
 *
 * Split Actions Bar design:
 * - Compact main content area (same as original height)
 * - Small action bar appears below on hover/touch
 * - Clear visual state with left border accent
 * - Actions slide in smoothly
 * - Status shown in action bar text
 */
export function SkillCard({
  char,
  idx,
  href,
  className,
  children,
  navigate,
  logger,
  user,
  locale,
  isTouch,
  t,
  favoriteIds,
  activeFavoriteId,
}: {
  char: SkillListItem;
  idx: number;
  /** Real page for the skill (full page); undefined = inline navigation. */
  href?: string;
  className?: string;
  children: (typeof definition.GET)["fields"]["children"];
  navigate: ReturnType<typeof useWidgetNavigation>["push"];
  logger: ReturnType<typeof useWidgetContext>["logger"];
  user: ReturnType<typeof useWidgetContext>["user"];
  locale: ReturnType<typeof useWidgetContext>["locale"];
  isTouch: boolean;
  t: SkillsT;
  favoriteIds: string[];
  activeFavoriteId: string | null;
}): React.JSX.Element {
  const charBaseId = parseSkillId(char.skillId).skillId;
  const isInCollection = favoriteIds.length > 0;
  const isActive =
    activeFavoriteId !== null && favoriteIds.includes(activeFavoriteId);
  const [showActions, setShowActions] = useState(false);
  const onPick = usePickerCallback<{ id: string; name: string }>();

  const openDetail = (): void => {
    if (onPick) {
      onPick({ id: charBaseId, name: char.name });
    } else {
      navigate(skillDetailDefinitions.GET, {
        urlPathParams: { id: charBaseId },
      });
    }
  };
  const skillFields = children.sections.child.children.skills.child.children;

  return (
    <Div
      key={char.skillId}
      className={cn(
        "@container group/card relative flex flex-col overflow-hidden rounded-xl border bg-card transition-colors",
        isActive
          ? "border-primary/50 ring-1 ring-primary/30"
          : isInCollection
            ? "border-primary/25"
            : "border-border hover:border-foreground/20",
        className,
      )}
      onMouseEnter={() => !isTouch && setShowActions(true)}
      onMouseLeave={() => !isTouch && setShowActions(false)}
    >
      {/* Main content - always visible, opens the skill */}
      <SkillCardBody
        href={href}
        onOpen={openDetail}
        icon={
          <IconWidget
            field={withValue(skillFields.icon, char.icon, char)}
            fieldName={`sections.${idx}.skills.${charBaseId}.icon`}
          />
        }
        name={
          <TextWidget
            field={withValue(skillFields.name, char.name, char)}
            fieldName={`sections.${idx}.skills.${charBaseId}.name`}
          />
        }
        badges={
          <>
            {char.trustLevel === SkillTrustLevel.VERIFIED && (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
            )}
            {isInCollection && (
              <Star
                className={cn(
                  "h-3.5 w-3.5 shrink-0 text-primary",
                  isActive && "fill-primary",
                )}
              />
            )}
          </>
        }
        tagline={
          <TextWidget
            field={withValue(skillFields.tagline, char.tagline, char)}
            fieldName={`sections.${idx}.skills.${charBaseId}.tagline`}
          />
        }
        description={
          <TextWidget
            field={withValue(skillFields.description, char.description, char)}
            fieldName={`sections.${idx}.skills.${charBaseId}.description`}
          />
        }
        meta={
          <Div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            {char.ownershipType === SkillOwnershipType.PUBLIC &&
              char.trustLevel !== SkillTrustLevel.VERIFIED && (
                <Span className="mr-1 shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                  {t("enums.ownershipType.public")}
                </Span>
              )}
            <IconWidget
              field={withValue(skillFields.modelIcon, char.modelIcon, char)}
              fieldName={`sections.${idx}.skills.${charBaseId}.modelIcon`}
            />
            <TextWidget
              field={withValue(skillFields.modelInfo, char.modelInfo, char)}
              fieldName={`sections.${idx}.skills.${charBaseId}.modelInfo`}
            />
            {char.modelProvider && (
              <Span className="hidden @sm:inline text-xs text-muted-foreground">
                {t("get.response.skills.skill.separator.content")}
              </Span>
            )}
            <TextWidget
              field={withValue(
                skillFields.modelProvider,
                char.modelProvider,
                char,
              )}
              fieldName={`sections.${idx}.skills.${charBaseId}.modelProvider`}
            />
            {/* Separator travels with its value, never dangles at a line end */}
            {char.modelId && (
              <Span className="inline-flex items-center gap-1 whitespace-nowrap">
                <Span className="text-xs text-muted-foreground">
                  {t("get.response.skills.skill.separator.content")}
                </Span>
                <ModelCreditDisplay
                  modelId={char.modelId}
                  variant="text"
                  className="text-xs text-muted-foreground"
                  locale={locale}
                />
              </Span>
            )}
            {char.ownershipType !== SkillOwnershipType.SYSTEM &&
              char.voteCount !== null &&
              char.voteCount > 0 && (
                <Span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-muted-foreground">
                  <Span>
                    {t("get.response.skills.skill.separator.content")}
                  </Span>
                  <ThumbsUp className="h-3 w-3" />
                  {char.voteCount}
                </Span>
              )}
          </Div>
        }
        actions={
          <>
            {!onPick &&
              (isInCollection ? (
                <Span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-primary">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <Span className="hidden @[20rem]:inline">
                    {t("get.card.actions.added")}
                  </Span>
                </Span>
              ) : (
                <AddToFavoritesButton
                  char={char}
                  logger={logger}
                  user={user}
                  locale={locale}
                  variant="ghost"
                  className="h-8 shrink-0 gap-1 px-2.5 text-xs text-primary hover:bg-primary/10 hover:text-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("get.card.actions.add")}
                </AddToFavoritesButton>
              ))}
            {isTouch && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0 flex-shrink-0"
                onClick={(e) => {
                  e.stopPropagation();
                  setShowActions(!showActions);
                }}
              >
                <ChevronDown
                  className={cn(
                    "h-4 w-4 transition-transform",
                    showActions && "rotate-180",
                  )}
                />
              </Button>
            )}
          </>
        }
      />

      {/* Action bar - slides in on hover/tap. Secondary actions live here
          (never over the header, where the primary Add button sits). */}
      <Div
        className={cn(
          "mt-auto transition-all duration-200 ease-out",
          showActions || isTouch ? "max-h-20" : "max-h-0 overflow-hidden",
          !isTouch && "group-hover/card:max-h-20",
        )}
        onClick={(e) => {
          e.stopPropagation();
        }}
      >
        <Div className="flex min-h-[2.75rem] items-center gap-1.5 border-t bg-muted/50 px-2 py-1.5">
          {isInCollection ? (
            <SkillFavoriteActions
              char={char}
              favoriteCount={favoriteIds.length}
              favoriteIds={favoriteIds}
              activeFavoriteId={activeFavoriteId}
              navigate={navigate}
              logger={logger}
              user={user}
              locale={locale}
              t={t}
            />
          ) : (
            <>
              <Div className="flex items-center gap-0.5">
                {char.ownershipType === SkillOwnershipType.USER && (
                  <SkillCardIconAction
                    label={t("get.card.actions.edit")}
                    onClick={(): void => {
                      void (async (): Promise<void> => {
                        const def = await import("./[id]/definition");
                        navigate(def.default.PATCH, {
                          urlPathParams: { id: charBaseId },
                          prefillFromGet: true,
                          getEndpoint: def.default.GET,
                        });
                      })();
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </SkillCardIconAction>
                )}
                {char.ownershipType !== SkillOwnershipType.SYSTEM && (
                  <>
                    <SkillCardIconAction
                      label={t("get.card.actions.vote")}
                      onClick={(): void => {
                        void (async (): Promise<void> => {
                          const def = await import("./[id]/vote/definition");
                          navigate(def.default.POST, {
                            urlPathParams: { id: charBaseId },
                            renderInModal: true,
                          });
                        })();
                      }}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" />
                    </SkillCardIconAction>
                    <SkillCardIconAction
                      label={t("get.card.actions.report")}
                      className="hover:text-destructive"
                      onClick={(): void => {
                        void (async (): Promise<void> => {
                          const def = await import("./[id]/report/definition");
                          navigate(def.default.POST, {
                            urlPathParams: { id: charBaseId },
                            renderInModal: true,
                          });
                        })();
                      }}
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                    </SkillCardIconAction>
                  </>
                )}
              </Div>
              <Div className="ml-auto flex shrink-0 items-center gap-1">
                <EditFavBeforeAddButton
                  char={char}
                  navigate={navigate}
                  logger={logger}
                  user={user}
                  locale={locale}
                  variant="ghost"
                  className="h-7 gap-1.5 px-2 text-xs"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {t("get.card.actions.customize")}
                </EditFavBeforeAddButton>
                {char.ownershipType === SkillOwnershipType.USER && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1.5 px-2 text-xs"
                    onClick={(e): void => {
                      e.stopPropagation();
                      void (async (): Promise<void> => {
                        const def = await import("./[id]/definition");
                        navigate(def.default.PATCH, {
                          urlPathParams: { id: charBaseId },
                          prefillFromGet: true,
                          getEndpoint: def.default.GET,
                        });
                      })();
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <Span className="hidden @[22rem]:inline">
                      {t("get.card.actions.addVariant")}
                    </Span>
                  </Button>
                )}
              </Div>
            </>
          )}
        </Div>
      </Div>
    </Div>
  );
}

/**
 * Edit Skill Button - navigates to create favorite with skill data
 * Isolated component for loading state
 */
export function EditFavBeforeAddButton({
  char,
  navigate,
  logger,
  user,
  locale,
  variant = "ghost",
  className = "",
  children,
}: {
  char: SkillListItem;
  navigate: ReturnType<typeof useWidgetNavigation>["push"];
  logger: ReturnType<typeof useWidgetContext>["logger"];
  user: ReturnType<typeof useWidgetContext>["user"];
  locale: ReturnType<typeof useWidgetContext>["locale"];
  variant?: "ghost" | "outline" | "default";
  className?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const [isLoading, setIsLoading] = useState(false);

  const handleClick = async (e: ButtonMouseEvent): Promise<void> => {
    e.stopPropagation();
    setIsLoading(true);

    try {
      const { apiClient } = await import("next-vibe/unified-ui/hooks/store");
      const skillSingleDefinitions = await import("./[id]/definition");
      const createFavoriteDefinitions =
        await import("./favorites/create/definition");

      // Fetch full skill data
      const skillResponse = await apiClient.fetch(
        skillSingleDefinitions.default.GET,
        logger,
        user,
        undefined,
        { id: parseSkillId(char.skillId).skillId },
        locale,
      );

      if (!skillResponse.success) {
        logger.error("Failed to fetch skill data");
        return;
      }

      const fullChar = skillResponse.data;

      // Resolve model selections from the user's selected variant
      const { variantId } = parseSkillId(char.skillId);
      const selectedVariant = pickSkillVariant(fullChar.variants, variantId);

      const modelSelection = selectedVariant?.modelSelection;
      const imageVisionModelSelection =
        selectedVariant?.imageVisionModelSelection ?? undefined;
      const videoVisionModelSelection =
        selectedVariant?.videoVisionModelSelection ?? undefined;
      const audioVisionModelSelection =
        selectedVariant?.audioVisionModelSelection ?? undefined;

      // Navigate to create favorite with skill data
      const editFavoriteDefinitions =
        await import("./favorites/[id]/definition");

      navigate(createFavoriteDefinitions.default.POST, {
        data: {
          skillId: char.skillId,
          icon: fullChar.icon ?? undefined,
          customVariantName: selectedVariant?.displayName ?? null,
          modelSelection,
          imageVisionModelSelection,
          videoVisionModelSelection,
          audioVisionModelSelection,
        },
        replaceOnSuccess: {
          endpoint: editFavoriteDefinitions.default.PATCH,
          getUrlPathParams: (responseData) => ({ id: responseData.id }),
          prefillFromGet: true,
          getEndpoint: editFavoriteDefinitions.default.GET,
        },
      });
    } catch (error) {
      logger.error("Failed to edit skill", {
        error: error instanceof Error ? error.message : String(error),
        component: "SkillsWidget",
        operation: "editSkill",
        skillId: char.skillId,
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Button
      type="button"
      variant={variant}
      size="sm"
      onClick={handleClick}
      disabled={isLoading}
      className={className}
    >
      {isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : children ? (
        children
      ) : (
        <Pencil className="h-4 w-4" />
      )}
    </Button>
  );
}

/**
 * Add to Favorites Button - adds skill to favorites
 * Uses shared hook for consistent behavior across views
 */
export function AddToFavoritesButton({
  char,
  logger,
  user,
  locale,
  variant = "ghost",
  className = "",
  children,
  disabled = false,
}: {
  char: SkillListItem;
  logger: ReturnType<typeof useWidgetContext>["logger"];
  user: ReturnType<typeof useWidgetContext>["user"];
  locale: ReturnType<typeof useWidgetContext>["locale"];
  variant?: "ghost" | "outline" | "default";
  className?: string;
  children?: React.ReactNode;
  disabled?: boolean;
}): React.JSX.Element {
  const { isLoading, addToFavorites } = useAddToFavorites({
    skillId: char.skillId,
    logger,
    user,
    locale,
    characterData: {
      id: parseSkillId(char.skillId).skillId,
      icon: char.icon,
      name: char.name,
      tagline: char.tagline,
      description: char.description,
      voiceModelSelection: null,
      modelSelection: null,
      preComputedModel: {
        modelId: char.modelId,
        modelIcon: char.modelIcon,
        modelInfo: char.modelInfo,
        modelProvider: char.modelProvider,
      },
    },
  });

  return (
    <Button
      type="button"
      variant={variant}
      size="sm"
      onClick={addToFavorites}
      disabled={isLoading || disabled}
      className={className}
    >
      {isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : children ? (
        children
      ) : (
        <Star className="h-4 w-4" />
      )}
    </Button>
  );
}

/**
 * Skill Favorite Actions - shows different UI based on how many favorites exist
 */
export function SkillFavoriteActions({
  char,
  favoriteCount,
  favoriteIds,
  activeFavoriteId,
  navigate,
  logger,
  user,
  locale,
  t,
}: {
  char: SkillListItem;
  favoriteCount: number;
  favoriteIds: string[];
  activeFavoriteId: string | null;
  navigate: ReturnType<typeof useWidgetNavigation>["push"];
  logger: ReturnType<typeof useWidgetContext>["logger"];
  user: ReturnType<typeof useWidgetContext>["user"];
  locale: ReturnType<typeof useWidgetContext>["locale"];
  t: SkillsT;
}): React.JSX.Element {
  const [isActivating, setIsActivating] = useState(false);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const isCurrentlyActive =
    activeFavoriteId !== null && favoriteIds.includes(activeFavoriteId);
  const pathname = usePathname();
  const isOnThreads = pathname?.includes("/threads/") ?? false;
  const setModelSelectorOpen = useModelSelectorState(
    (state) => state.setModelSelectorOpen,
  );
  const availability = useProviderAvailability();

  const handleActivateSingleFavorite = async (
    e: ButtonMouseEvent,
  ): Promise<void> => {
    e.stopPropagation();
    if (favoriteIds.length !== 1) {
      return;
    }

    setIsActivating(true);
    try {
      const { ChatSettingsRepositoryClient } =
        await import("../chat/settings/repository-client");
      const { apiClient } = await import("next-vibe/unified-ui/hooks/store");
      const favoritesDefinition = await import("./favorites/[id]/definition");

      // Fetch the favorite to get its data
      const favoriteResponse = await apiClient.fetch(
        favoritesDefinition.default.GET,
        logger,
        user,
        undefined,
        { id: favoriteIds[0] },
        locale,
      );

      if (!favoriteResponse.success) {
        logger.error("Failed to fetch favorite");
        return;
      }

      const favorite = favoriteResponse.data;

      // Determine the model to use (favorite override → variant → skill default)
      const bestModel = getBestChatModelForFavorite(
        favorite.modelSelection,
        favorite.characterModelSelection ?? undefined,
        user,
        availability,
      );
      const modelId = bestModel?.id || null;

      // Activate this favorite
      await ChatSettingsRepositoryClient.selectFavorite({
        favoriteId: favoriteIds[0],
        modelId,
        skillId: favorite.skillId,
        logger,
        locale,
        user,
      });
    } catch (error) {
      logger.error("Failed to activate favorite", {
        error: error instanceof Error ? error.message : String(error),
        component: "SkillsWidget",
        operation: "activateSingleFavorite",
        favoriteId: favoriteIds[0],
        skillId: char.skillId,
      });
    } finally {
      setIsActivating(false);
    }
  };

  const handleActivateFavorite = async (
    e: ButtonMouseEvent,
    favoriteId: string,
  ): Promise<void> => {
    e.stopPropagation();
    setIsActivating(true);
    setPopoverOpen(false);

    try {
      const { ChatSettingsRepositoryClient } =
        await import("../chat/settings/repository-client");
      const { apiClient } = await import("next-vibe/unified-ui/hooks/store");
      const favoritesDefinition = await import("./favorites/[id]/definition");

      // Fetch the favorite to get its data
      const favoriteResponse = await apiClient.fetch(
        favoritesDefinition.default.GET,
        logger,
        user,
        undefined,
        { id: favoriteId },
        locale,
      );

      if (!favoriteResponse.success) {
        logger.error("Failed to fetch favorite");
        return;
      }

      const favorite = favoriteResponse.data;

      // Determine the model to use (favorite override → variant → skill default)
      const bestModel = getBestChatModelForFavorite(
        favorite.modelSelection,
        favorite.characterModelSelection ?? undefined,
        user,
        availability,
      );
      const modelId = bestModel?.id || null;

      // Activate this favorite
      await ChatSettingsRepositoryClient.selectFavorite({
        favoriteId,
        modelId,
        skillId: favorite.skillId,
        logger,
        locale,
        user,
      });
    } catch (error) {
      logger.error("Failed to activate favorite", {
        error: error instanceof Error ? error.message : String(error),
        component: "SkillsWidget",
        operation: "activateFavorite",
        favoriteId,
        skillId: char.skillId,
      });
    } finally {
      setIsActivating(false);
    }
  };

  const handleAddAnother = async (e: ButtonMouseEvent): Promise<void> => {
    e.stopPropagation();
    const { apiClient } = await import("next-vibe/unified-ui/hooks/store");
    const skillSingleDefinitions = await import("./[id]/definition");
    const createFavoriteDefinitions =
      await import("./favorites/create/definition");

    const baseId = parseSkillId(char.skillId).skillId;
    const cachedData = apiClient.getEndpointData(
      skillSingleDefinitions.default.GET,
      logger,
      {
        urlPathParams: { id: baseId },
      },
    );
    let fullChar = cachedData?.success ? cachedData.data : undefined;

    if (!fullChar) {
      const skillResponse = await apiClient.fetch(
        skillSingleDefinitions.default.GET,
        logger,
        user,
        undefined,
        { id: baseId },
        locale,
      );
      if (!skillResponse.success) {
        return;
      }
      fullChar = skillResponse.data;
    }

    const editFavoriteDefinitions = await import("./favorites/[id]/definition");

    const { variantId: addVarId } = parseSkillId(char.skillId);
    const addSelectedVariant = pickSkillVariant(fullChar.variants, addVarId);

    navigate(createFavoriteDefinitions.default.POST, {
      data: {
        skillId: char.skillId,
        icon: fullChar.icon ?? undefined,
        customVariantName: addSelectedVariant?.displayName ?? null,
        modelSelection: addSelectedVariant?.modelSelection,
        imageVisionModelSelection:
          addSelectedVariant?.imageVisionModelSelection ?? undefined,
        videoVisionModelSelection:
          addSelectedVariant?.videoVisionModelSelection ?? undefined,
        audioVisionModelSelection:
          addSelectedVariant?.audioVisionModelSelection ?? undefined,
      },
      replaceOnSuccess: {
        endpoint: editFavoriteDefinitions.default.PATCH,
        getUrlPathParams: (responseData) => ({
          id: responseData.id,
        }),
        prefillFromGet: true,
        getEndpoint: editFavoriteDefinitions.default.GET,
      },
    });
  };

  if (favoriteCount === 1) {
    // Single favorite - show "Activate" or "Go to Chat" button
    return (
      <>
        <Div className="text-xs text-muted-foreground flex-shrink-0">
          {t("get.card.actions.inCollection")}
        </Div>
        <Div className="flex items-center gap-2 ml-auto flex-shrink-0">
          {isCurrentlyActive ? (
            isOnThreads ? (
              <Button
                variant="default"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  setModelSelectorOpen(false);
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {t("get.card.actions.useThis")}
              </Button>
            ) : (
              <Button
                variant="default"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                asChild
              >
                <Link
                  href={`/${locale}/threads/private/new`}
                  className="no-underline"
                >
                  <ArrowRight className="h-3.5 w-3.5" />
                  {t("get.card.actions.goToChat")}
                </Link>
              </Button>
            )
          ) : (
            <Button
              variant="default"
              size="sm"
              className="h-7 gap-1.5 text-xs"
              onClick={handleActivateSingleFavorite}
              disabled={isActivating}
            >
              {isActivating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              {t("get.card.actions.useNow")}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1.5 text-xs"
            onClick={handleAddAnother}
          >
            <Plus className="h-3.5 w-3.5" />
            {t("get.card.actions.addAnother")}
          </Button>
        </Div>
      </>
    );
  }

  // Multiple favorites - show popover with list
  return (
    <>
      <Div className="text-xs text-muted-foreground flex-shrink-0">
        {t("get.card.actions.inCollection")}
      </Div>
      <Div className="flex items-center gap-2 ml-auto flex-shrink-0">
        {isCurrentlyActive &&
          (isOnThreads ? (
            <Button
              variant="default"
              size="sm"
              className="h-7 gap-1.5 text-xs"
              onClick={(e) => {
                e.stopPropagation();
                setModelSelectorOpen(false);
              }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t("get.card.actions.useThis")}
            </Button>
          ) : (
            <Button
              variant="default"
              size="sm"
              className="h-7 gap-1.5 text-xs"
              asChild
            >
              <Link
                href={`/${locale}/threads/private/new`}
                className="no-underline"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                {t("get.card.actions.goToChat")}
              </Link>
            </Button>
          ))}
        <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
          <PopoverTrigger asChild>
            <Button
              variant={isCurrentlyActive ? "ghost" : "default"}
              size="sm"
              className="h-7 gap-1.5 text-xs"
              onClick={(e) => {
                e.stopPropagation();
                setPopoverOpen(!popoverOpen);
              }}
            >
              <Star className="h-3.5 w-3.5" />
              {t("get.card.actions.chooseFavorite")} ({favoriteCount})
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-80 p-2">
            <Div className="flex flex-col gap-2">
              <Div className="text-xs font-medium px-2 py-1 text-muted-foreground">
                {t("get.card.actions.selectFavorite")}
              </Div>
              <FavoritesList
                favoriteIds={favoriteIds}
                activeFavoriteId={activeFavoriteId}
                handleActivateFavorite={handleActivateFavorite}
                isActivating={isActivating}
                logger={logger}
                locale={locale}
              />
            </Div>
          </PopoverContent>
        </Popover>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 gap-1.5 text-xs"
          onClick={handleAddAnother}
        >
          <Plus className="h-3.5 w-3.5" />
          {t("get.card.actions.addAnother")}
        </Button>
      </Div>
    </>
  );
}

/**
 * Favorites List Component - displays favorite cards in popover
 */
export function FavoritesList({
  favoriteIds,
  activeFavoriteId,
  handleActivateFavorite,
  isActivating,
  logger,
  locale,
}: {
  favoriteIds: string[];
  activeFavoriteId: string | null;
  handleActivateFavorite: (
    e: ButtonMouseEvent,
    favoriteId: string,
  ) => Promise<void>;
  isActivating: boolean;
  logger: ReturnType<typeof useWidgetContext>["logger"];
  locale: ReturnType<typeof useWidgetContext>["locale"];
}): React.JSX.Element {
  const { favorites } = useChatFavorites(logger, {
    activeFavoriteId: null,
  });

  // Get favorite cards for the IDs we have
  const favoriteCards = useMemo(() => {
    if (!favorites) {
      return [];
    }
    return favoriteIds
      .map((id) => favorites.find((fav) => fav.id === id))
      .filter((fav): fav is NonNullable<typeof fav> => fav !== undefined);
  }, [favorites, favoriteIds]);

  if (favoriteCards.length === 0) {
    return (
      <Div className="flex items-center justify-center py-4">
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      </Div>
    );
  }

  // Detect duplicate names so we can show a disambiguating index
  const nameCounts = favoriteCards.reduce<Record<string, number>>(
    (acc, fav) => {
      acc[fav.name] = (acc[fav.name] ?? 0) + 1;
      return acc;
    },
    {},
  );
  const nameSeenSoFar: Record<string, number> = {};

  return (
    <>
      {favoriteCards.map((fav) => {
        const isActive = fav.id === activeFavoriteId;
        const isDuplicateName = (nameCounts[fav.name] ?? 0) > 1;
        nameSeenSoFar[fav.name] = (nameSeenSoFar[fav.name] ?? 0) + 1;
        const index = nameSeenSoFar[fav.name] ?? 1;

        return (
          <Div
            key={fav.id}
            className={cn(
              "flex items-center gap-2 p-2 rounded-md transition-colors cursor-pointer",
              isActive ? "bg-primary/10 text-primary" : "hover:bg-muted",
            )}
            onClick={(e) => {
              if (!isActive && !isActivating) {
                void handleActivateFavorite(e, fav.id);
              }
            }}
          >
            {/* Favorite icon */}
            <Div
              className={cn(
                "flex items-center justify-center rounded-md w-7 h-7 flex-shrink-0",
                isActive ? "bg-primary/20" : "bg-muted",
              )}
            >
              <Icon icon={fav.icon} className="h-4 w-4" />
            </Div>
            {/* Name + model info */}
            <Div className="flex-1 min-w-0">
              <Div className="flex items-center gap-1">
                <Span
                  className={cn(
                    "text-sm font-medium truncate",
                    isActive ? "text-primary" : "",
                  )}
                >
                  {fav.name}
                </Span>
                {isDuplicateName && (
                  <Span className="text-xs text-muted-foreground flex-shrink-0">
                    #{index}
                  </Span>
                )}
              </Div>
              <Div className="flex items-center gap-1 text-xs text-muted-foreground">
                <Icon icon={fav.modelIcon} className="h-3 w-3 flex-shrink-0" />
                <Span className="truncate">{fav.modelInfo}</Span>
                {fav.modelId && (
                  <>
                    <ModelCreditDisplay
                      modelId={fav.modelId}
                      variant="text"
                      className="text-xs"
                      locale={locale}
                    />
                  </>
                )}
              </Div>
            </Div>
            {isActivating ? (
              <Loader2 className="h-4 w-4 animate-spin flex-shrink-0" />
            ) : isActive ? (
              <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-primary" />
            ) : null}
          </Div>
        );
      })}
    </>
  );
}
