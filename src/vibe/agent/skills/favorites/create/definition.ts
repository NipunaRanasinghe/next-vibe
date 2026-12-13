/**
 * Favorites Create API Definition
 * Defines endpoint for creating new favorites
 */

import {
  iconSchema,
  translatedValueSchema,
} from "next-vibe/core/definition/common.schema";
import { createEndpoint } from "next-vibe/core/definition/create-i18n";
import {
  EndpointErrorTypes,
  FieldDataType,
  Methods,
  WidgetType,
} from "next-vibe/core/definition/enums";
import { UserRole } from "next-vibe/identity/roles/enum";
import { lazyWidget } from "next-vibe/unified-ui/_shared/lazy-widget";
import { customWidgetObject } from "next-vibe/unified-ui/_shared/utils";
import {
  backButton,
  requestField,
  responseField,
  submitButton,
} from "next-vibe/unified-ui/_shared/utils-i18n";
import { z } from "zod";

import type { ChatModelSelection } from "../../../ai-stream/models";
import {
  chatModelSelectionSchema,
  compactTriggerSchema,
} from "../../../ai-stream/models";
import {
  audioVisionModelSelectionSchema,
  imageVisionModelSelectionSchema,
  videoVisionModelSelectionSchema,
} from "../../../ai-stream/vision-models";
import { parseSkillId } from "../../../chat/slugify";
import { getClientAvailability } from "../../../env-availability-store";
import { imageGenModelSelectionSchema } from "../../../image-generation/models";
import { musicGenModelSelectionSchema } from "../../../music-generation/models";
import { sttModelSelectionSchema } from "../../../speech-to-text/models";
import {
  TtsModelId,
  voiceModelSelectionSchema,
} from "../../../text-to-speech/models";
import { videoGenModelSelectionSchema } from "../../../video-generation/models";
import type {
  FiltersModelSelection,
  ManualModelSelection,
} from "../../create/definition";
import { IntelligenceLevel, ModelSelectionType } from "../../enum";
import { pickSkillVariant } from "../../pick-variant";
import { FAVORITE_CREATE_ALIAS } from "../constants";
import { scopedTranslation } from "./i18n";

const FavoriteCreateContainer = lazyWidget(() =>
  import("./widget").then((m) => ({ default: m.FavoriteCreateContainer })),
);

/**
 * Create Favorite Endpoint (POST)
 * Creates a new favorite for the current user
 */
const { POST } = createEndpoint({
  scopedTranslation,
  method: Methods.POST,
  path: ["vibe", "agent", "skills", "favorites", "create"],
  allowedRoles: [UserRole.CUSTOMER, UserRole.ADMIN] as const,
  allowedClientRoles: [UserRole.PUBLIC] as const, // Allow public users to use client route

  title: "post.title" as const,
  titleShort: "post.titleShort" as const,
  description: "post.description" as const,
  icon: "plus" as const,
  category: "ai",
  subCategory: "chatFavorites",
  tags: ["tags.favorites" as const],

  aliases: [FAVORITE_CREATE_ALIAS],

  options: {
    mutationOptions: {
      onSuccess: async ({
        requestData,
        responseData,
        logger,
        locale,
        user,
      }) => {
        const availability = getClientAvailability();
        const { apiClient } = await import("next-vibe/unified-ui/hooks/store");
        const favoritesDefinition = await import("../definition");
        const charactersDefinition = await import("../../definition");
        const characterSingleDefinitions =
          await import("../../[id]/definition");
        const { ChatFavoritesRepositoryClient } =
          await import("../repository-client");

        const characterIcon = requestData.icon;
        // Parse merged skillId to get base skillId and variantId
        const { skillId: resolvedSkillId, variantId: resolvedVariantId } =
          parseSkillId(requestData.skillId ?? "");

        let character = apiClient.getEndpointData(
          characterSingleDefinitions.default.GET,
          logger,
          { urlPathParams: { id: resolvedSkillId } },
        );

        // If not in cache, fetch from server
        if (!character?.success) {
          character = await apiClient.fetch(
            characterSingleDefinitions.default.GET,
            logger,
            user,
            undefined,
            { id: resolvedSkillId },
            locale,
          );
        }

        let characterName: string | null = null;
        let characterTagline: string | null = null;
        let characterDescription: string | null = null;
        let characterModelSelection: ChatModelSelection | null = null;
        let variantName: string | undefined;
        if (character?.success) {
          characterName = character.data.name ?? null;
          characterTagline = character.data.tagline ?? null;
          characterDescription = character.data.description ?? null;
          const variants = character.data.variants;
          // Same variant resolution as the server list (default variant when
          // the favorite names none), so the optimistic card matches it.
          const variant = pickSkillVariant(variants, resolvedVariantId);
          characterModelSelection = variant?.modelSelection ?? null;
          variantName = variant?.displayName;
        } else {
          logger.error(
            "Failed to fetch character data in create favorite onSuccess",
            { skillId: resolvedSkillId },
          );
          return;
        }

        // Create new favorite config for optimistic update
        const newFavoriteConfig = {
          id: responseData.id,
          skillId: requestData.skillId ?? "default", // merged format
          customVariantName: requestData.customVariantName ?? null,
          customIcon: null,
          voiceModelSelection: requestData.voiceModelSelection ?? null,
          modelSelection: requestData.modelSelection ?? null,
          position: 0, // Will be set correctly by the list
        };

        // Optimistically add the new favorite to the list
        apiClient.updateEndpointData(
          favoritesDefinition.default.GET,
          logger,
          (oldData) => {
            if (!oldData?.success) {
              return oldData;
            }

            const newFavorite =
              ChatFavoritesRepositoryClient.computeFavoriteDisplayFields(
                newFavoriteConfig,
                characterModelSelection,
                characterIcon ?? null,
                characterName,
                characterTagline,
                characterDescription,
                null,
                null,
                locale,
                user,
                availability,
                variantName,
              );

            if (oldData.data.favorites.some((f) => f.id === newFavorite.id)) {
              return oldData;
            }
            return {
              success: true,
              data: {
                ...oldData.data,
                favorites: [...oldData.data.favorites, newFavorite],
              },
            };
          },
        );

        // Guests: the localStorage create also stores the default companion
        // when the set had none (accounts get those cards via the server's
        // `favorite-created` event). Re-read the local list so they show.
        if (user.isPublic) {
          const { isCompanionSkillId } = await import("../default-companion");
          const cachedList = apiClient.getEndpointData(
            favoritesDefinition.default.GET,
            logger,
          );
          const listHasCompanion =
            cachedList?.success === true &&
            cachedList.data.favorites.some((f) =>
              isCompanionSkillId(parseSkillId(f.skillId).skillId),
            );
          if (!listHasCompanion) {
            void apiClient.refetchEndpoint(
              favoritesDefinition.default.GET,
              logger,
            );
          }
        }

        // Optimistically update characters list addedToFav
        apiClient.updateEndpointData(
          charactersDefinition.default.GET,
          logger,
          (oldData) => {
            if (!oldData?.success) {
              return oldData;
            }

            return {
              success: true,
              data: {
                ...oldData.data,
                sections: oldData.data.sections.map((section) => ({
                  ...section,
                  skills: section.skills.map((char) =>
                    parseSkillId(char.skillId).skillId === resolvedSkillId
                      ? { ...char, addedToFav: true }
                      : char,
                  ),
                })),
              },
            };
          },
        );
      },
    },
  },

  fields: customWidgetObject({
    render: FavoriteCreateContainer,
    usage: { request: "data", response: true } as const,
    children: {
      // === RESPONSE ===
      success: responseField(scopedTranslation, {
        type: WidgetType.ALERT,
        schema: translatedValueSchema,
      }),

      // === REQUEST ===
      skillId: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.skillId.label" as const,
        description: "post.skillId.description" as const,
        columns: 6,
        hidden: true,
        schema: z.string(),
      }),

      customVariantName: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.customVariantName.label" as const,
        description: "post.customVariantName.description" as const,
        schema: z.string().nullable().optional(),
      }),

      icon: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.ICON,
        label: "post.icon.label" as const,
        description: "post.icon.description" as const,
        schema: iconSchema.optional(),
        theme: {
          style: "none",
        } as const,
      }),

      voiceModelSelection: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.voice.label" as const,
        description: "post.voice.description" as const,
        columns: 6,
        schema: voiceModelSelectionSchema.nullable().optional(),
      }),
      sttModelSelection: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.sttModel.label" as const,
        description: "post.sttModel.description" as const,
        columns: 6,
        schema: sttModelSelectionSchema.nullable().optional(),
      }),
      imageVisionModelSelection: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.imageVisionModel.label" as const,
        description: "post.imageVisionModel.description" as const,
        columns: 6,
        schema: imageVisionModelSelectionSchema.nullable().optional(),
      }),
      videoVisionModelSelection: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.videoVisionModel.label" as const,
        description: "post.videoVisionModel.description" as const,
        columns: 6,
        schema: videoVisionModelSelectionSchema.nullable().optional(),
      }),
      audioVisionModelSelection: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.audioVisionModel.label" as const,
        description: "post.audioVisionModel.description" as const,
        columns: 6,
        schema: audioVisionModelSelectionSchema.nullable().optional(),
      }),
      imageGenModelSelection: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.imageGenModel.label" as const,
        description: "post.imageGenModel.description" as const,
        columns: 6,
        schema: imageGenModelSelectionSchema.nullable().optional(),
      }),
      musicGenModelSelection: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.musicGenModel.label" as const,
        description: "post.musicGenModel.description" as const,
        columns: 6,
        schema: musicGenModelSelectionSchema.nullable().optional(),
      }),
      videoGenModelSelection: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.videoGenModel.label" as const,
        description: "post.videoGenModel.description" as const,
        columns: 6,
        schema: videoGenModelSelectionSchema.nullable().optional(),
      }),
      modelSelection: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.modelSelection.label" as const,
        description: "post.modelSelection.description" as const,
        schema: chatModelSelectionSchema.nullable().optional(),
      }),

      // Auto-compacting token threshold (null = fall through to character/settings default)
      compactTrigger: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.NUMBER,
        label: "post.compactTrigger.label" as const,
        description: "post.compactTrigger.description" as const,
        columns: 6,
        schema: compactTriggerSchema.nullable().optional(),
      }),

      // Tool configuration - null = fall through to character/settings default
      availableTools: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.availableTools.label" as const,
        description: "post.availableTools.description" as const,
        schema: z
          .array(
            z.object({
              toolId: z.string(),
              requiresConfirmation: z.boolean().default(false),
            }),
          )
          .nullable()
          .optional(),
      }),

      // Pinned tools - always shown in the toolbar for this slot
      pinnedTools: requestField(scopedTranslation, {
        type: WidgetType.FORM_FIELD,
        fieldType: FieldDataType.TEXT,
        label: "post.pinnedTools.label" as const,
        description: "post.pinnedTools.description" as const,
        schema: z
          .array(
            z.object({
              toolId: z.string(),
              requiresConfirmation: z.boolean().default(false),
            }),
          )
          .nullable()
          .optional(),
      }),

      // === RESPONSE ===
      id: responseField(scopedTranslation, {
        type: WidgetType.TEXT,
        schema: z.string(),
        hidden: true,
      }),

      backButton: backButton(scopedTranslation, {
        icon: "arrow-left",
        variant: "outline",
        usage: { request: "data" },
      }),

      submitButton: submitButton(scopedTranslation, {
        label: "post.submitButton.label" as const,
        loadingText: "post.submitButton.loadingText" as const,
        icon: "plus",
        variant: "primary",
        className: "ml-auto",
        usage: { request: "data" },
      }),
    },
  }),

  // Cross-instance relay only — no onEvent here. The GET list endpoint owns the
  // onEvent handler (it's what the favorites page subscribes to). This event on
  // POST exists solely so the emitter relays cross-instance; the peer's POST
  // onRemoteEvent (route.ts) applies the DB insert and then emits on GET for its browser.
  channel: { scope: "user" } as const,
  events: {
    "favorite-created": {
      remoteEvent: true as const,
      syncDomain: "favorites" as const,
      operation: "merge" as const,
      allowedRoles: [UserRole.CUSTOMER, UserRole.ADMIN] as const,
      requestFields: [
        "skillId",
        "customVariantName",
        "icon",
        "voiceModelSelection",
        "sttModelSelection",
        "imageVisionModelSelection",
        "videoVisionModelSelection",
        "audioVisionModelSelection",
        "imageGenModelSelection",
        "musicGenModelSelection",
        "videoGenModelSelection",
        "modelSelection",
        "compactTrigger",
        "availableTools",
        "pinnedTools",
      ] as const,
      responseFields: ["id"] as const,
    },
  },

  errorTypes: {
    [EndpointErrorTypes.VALIDATION_FAILED]: {
      title: "post.errors.validation.title" as const,
      description: "post.errors.validation.description" as const,
    },
    [EndpointErrorTypes.NETWORK_ERROR]: {
      title: "post.errors.network.title" as const,
      description: "post.errors.network.description" as const,
    },
    [EndpointErrorTypes.UNAUTHORIZED]: {
      title: "post.errors.unauthorized.title" as const,
      description: "post.errors.unauthorized.description" as const,
    },
    [EndpointErrorTypes.FORBIDDEN]: {
      title: "post.errors.forbidden.title" as const,
      description: "post.errors.forbidden.description" as const,
    },
    [EndpointErrorTypes.NOT_FOUND]: {
      title: "post.errors.notFound.title" as const,
      description: "post.errors.notFound.description" as const,
    },
    [EndpointErrorTypes.SERVER_ERROR]: {
      title: "post.errors.server.title" as const,
      description: "post.errors.server.description" as const,
    },
    [EndpointErrorTypes.UNKNOWN_ERROR]: {
      title: "post.errors.unknown.title" as const,
      description: "post.errors.unknown.description" as const,
    },
    [EndpointErrorTypes.UNSAVED_CHANGES]: {
      title: "post.errors.unsavedChanges.title" as const,
      description: "post.errors.unsavedChanges.description" as const,
    },
    [EndpointErrorTypes.CONFLICT]: {
      title: "post.errors.conflict.title" as const,
      description: "post.errors.conflict.description" as const,
    },
  },

  successTypes: {
    title: "post.success.title" as const,
    description: "post.success.description" as const,
  },

  examples: {
    requests: {
      // Basic: link a skill using filter-based model selection
      create: {
        skillId: "thea",
        modelSelection: {
          selectionType: ModelSelectionType.FILTERS,
          intelligenceRange: {
            min: IntelligenceLevel.SMART,
            max: IntelligenceLevel.BRILLIANT,
          },
        },
      },
      // With personal overrides: custom voice + boost to brilliant
      createWithVoice: {
        skillId: "technical",
        customVariantName: "My Technical",
        voiceModelSelection: {
          selectionType: ModelSelectionType.MANUAL,
          manualModelId: TtsModelId.OPENAI_ONYX,
        },
        modelSelection: {
          selectionType: ModelSelectionType.FILTERS,
          intelligenceRange: {
            min: IntelligenceLevel.BRILLIANT,
            max: IntelligenceLevel.BRILLIANT,
          },
        },
      },
    },
    responses: {
      create: {
        success: "success.title",
        id: "thea",
      },
      createWithVoice: {
        success: "success.title",
        id: "thea-brilliant",
      },
    },
  },
});

// Type exports for POST endpoint
export type FavoriteCreateRequestInput = typeof POST.types.RequestInput;
export type FavoriteCreateRequestOutput = typeof POST.types.RequestOutput;
export type FavoriteCreateResponseInput = typeof POST.types.ResponseInput;
export type FavoriteCreateResponseOutput = typeof POST.types.ResponseOutput;

/** Inferred payload of the `favorite-created` event (id from responseFields). */
export type FavoriteCreatedEventPayload =
  (typeof POST.types.EventResponsePayloads)["favorite-created"];

// Favorite field type alias for model selection (from POST request)
// This is the full structure with currentSelection and characterModelSelection
export type FavoriteModelSelection =
  FavoriteCreateRequestOutput["modelSelection"];

export type FavoriteFiltersModelSelection = Extract<
  FavoriteModelSelection,
  { selectionType: typeof ModelSelectionType.FILTERS }
>;

export type FavoriteManualModelSelection = Extract<
  FavoriteModelSelection,
  { selectionType: typeof ModelSelectionType.MANUAL }
>;

const definitions = { POST } as const;
export default definitions;

type _AssertAssignable<T, U extends T> = [T, U];

// oxlint-disable-next-line no-unused-vars
type _Test1 = _AssertAssignable<
  FiltersModelSelection,
  FavoriteFiltersModelSelection
>;
// oxlint-disable-next-line no-unused-vars
type _Test2 = _AssertAssignable<
  ManualModelSelection,
  FavoriteManualModelSelection
>;
