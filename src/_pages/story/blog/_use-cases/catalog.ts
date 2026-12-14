import {
  chatModelDefinitions,
  ChatModelId,
} from "next-vibe/agent/ai-stream/models";
import {
  imageGenModelDefinitions,
  ImageGenModelId,
} from "next-vibe/agent/image-generation/models";
import {
  videoGenModelDefinitions,
  VideoGenModelId,
} from "next-vibe/agent/video-generation/models";

export const USE_CASE_SUBJECTS = [
  "assistant",
  "abliterated",
  "leaderboard",
  "seedream55",
  "pricing",
  "unblocked",
  "qwen",
  "kimi",
  "videoGen",
  "spicychat",
  "coding",
  "text",
  "roleplay",
  "image",
  "video",
] as const;
export type UseCase = (typeof USE_CASE_SUBJECTS)[number];

export const USE_CASE_SLUGS = {
  assistant: "uncensored-ai-assistant",
  abliterated: "best-abliterated-models",
  leaderboard: "uncensored-llm-leaderboard",
  seedream55: "seedream-5-5-uncensored",
  pricing: "uncensored-ai-pricing-guide",
  unblocked: "unblocked-ai-chat",
  qwen: "qwen-uncensored-model-guide",
  kimi: "kimi-k3-uncensored-guide",
  videoGen: "uncensored-ai-video-generator",
  spicychat: "spicychat-alternatives",
  coding: "uncensored-models-for-claude-code",
  text: "uncensored-ai-text-generator",
  roleplay: "venice-uncensored-roleplay",
  image: "z-image-turbo-uncensored",
  video: "seedance-2-5-uncensored",
} as const;

export const CHAT_PICKS = {
  assistant: [
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
    ChatModelId.GLM_5_3_UNCENSORED,
    ChatModelId.KIMI_K3_1_PRO_UNCENSORED,
    ChatModelId.VENICE_UNCENSORED,
  ],
  abliterated: [
    ChatModelId.GLM_5_3_UNCENSORED,
    ChatModelId.KIMI_K3_1_PRO_UNCENSORED,
    ChatModelId.VENICE_DEEPSEEK_V4_1_FLASH_UNCENSORED,
    ChatModelId.QWEN4_DEALIGNAI,
    ChatModelId.QWEN_4_35B_UNCENSORED,
  ],
  leaderboard: [
    ChatModelId.GLM_5_3_UNCENSORED,
    ChatModelId.KIMI_K3_1_PRO_UNCENSORED,
    ChatModelId.VENICE_DEEPSEEK_V4_1_FLASH_UNCENSORED,
    ChatModelId.QWEN_4_35B_UNCENSORED,
    ChatModelId.VENICE_UNCENSORED,
  ],
  seedream55: [
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
    ChatModelId.GLM_5_3_UNCENSORED,
  ],
  pricing: [
    ChatModelId.QWEN4_DEALIGNAI,
    ChatModelId.QWEN_4_35B_UNCENSORED,
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
    ChatModelId.VENICE_DEEPSEEK_V4_1_FLASH_UNCENSORED,
  ],
  unblocked: [
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
    ChatModelId.VENICE_UNCENSORED,
    ChatModelId.QWEN_4_35B_UNCENSORED,
    ChatModelId.VENICE_DEEPSEEK_V4_1_FLASH_UNCENSORED,
  ],
  qwen: [
    ChatModelId.QWEN_4_35B_UNCENSORED,
    ChatModelId.QWEN_3_6_PLUS_UNCENSORED,
    ChatModelId.QWEN_3_8_27B_UNCENSORED,
    ChatModelId.QWEN4_DEALIGNAI,
    ChatModelId.QWEN4_UNCENSORED_TEE,
  ],
  kimi: [
    ChatModelId.KIMI_K3_1_PRO_UNCENSORED,
    ChatModelId.GLM_5_3_UNCENSORED,
    ChatModelId.VENICE_DEEPSEEK_V4_1_FLASH_UNCENSORED,
  ],
  videoGen: [
    ChatModelId.GLM_5_3_UNCENSORED,
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
  ],
  spicychat: [
    ChatModelId.VENICE_UNCENSORED_ROLEPLAY,
    ChatModelId.VENICE_DEEPSEEK_V4_1_FLASH_UNCENSORED,
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
    ChatModelId.VENICE_UNCENSORED,
  ],
  coding: [
    ChatModelId.GLM_5_3_UNCENSORED,
    ChatModelId.KIMI_K3_1_PRO_UNCENSORED,
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
  ],
  text: [
    ChatModelId.GLM_5_3_FLASH_UNCENSORED,
    ChatModelId.GLM_5_3_UNCENSORED,
    ChatModelId.KIMI_K3_1_PRO_UNCENSORED,
  ],
  roleplay: [
    ChatModelId.VENICE_UNCENSORED_ROLEPLAY,
    ChatModelId.VENICE_UNCENSORED,
  ],
  image: [ChatModelId.GLM_5_3_FLASH_UNCENSORED, ChatModelId.GLM_5_3_UNCENSORED],
  video: [ChatModelId.GLM_5_3_UNCENSORED, ChatModelId.GLM_5_3_FLASH_UNCENSORED],
} as const;

export const MEDIA_PICKS = {
  seedream55: [
    ImageGenModelId.SEEDREAM_5_5_UNCENSORED,
    ImageGenModelId.SEEDREAM_5_5,
    ImageGenModelId.LUSTIFY_V8,
    ImageGenModelId.CHROMA,
  ],
  image: [
    ImageGenModelId.Z_IMAGE_TURBO,
    ImageGenModelId.Z_IMAGE_BASE,
    ImageGenModelId.LUSTIFY_V8,
  ],
  video: [
    VideoGenModelId.SEEDANCE_2_5_UNCENSORED,
    VideoGenModelId.SEEDANCE_2_5_FLASH_UNCENSORED,
  ],
  videoGen: [
    VideoGenModelId.SEEDANCE_2_5_UNCENSORED,
    VideoGenModelId.SEEDANCE_2_5_FLASH_UNCENSORED,
    VideoGenModelId.WAN_3_0,
    VideoGenModelId.KLING_3_0_T2V,
  ],
} as const;

/** These names identify the subject even when its model is offline. */
export function subjectModelName(subject: UseCase): string {
  switch (subject) {
    case "seedream55":
      return imageGenModelDefinitions[MEDIA_PICKS.seedream55[0]].name;
    case "image":
      return imageGenModelDefinitions[MEDIA_PICKS.image[0]].name;
    case "video":
      return videoGenModelDefinitions[MEDIA_PICKS.video[0]].name;
    case "videoGen":
      return videoGenModelDefinitions[MEDIA_PICKS.videoGen[0]].name;
    default:
      return chatModelDefinitions[CHAT_PICKS[subject][0]].name;
  }
}
