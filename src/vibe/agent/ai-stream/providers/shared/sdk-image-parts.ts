import type { ModelMessage } from "ai";

/** Use the AI SDK's file part for image inputs, preserving media and cache options. */
export function withSdkImageFileParts(
  messages: ModelMessage[],
): ModelMessage[] {
  return messages.map((message): ModelMessage => {
    if (message.role !== "user" || typeof message.content === "string") {
      return message;
    }
    if (!message.content.some((part) => part.type === "image")) {
      return message;
    }
    return {
      ...message,
      content: message.content.map((part) =>
        part.type === "image"
          ? {
              type: "file",
              data: part.image,
              mediaType: part.mediaType ?? "image",
              providerOptions: part.providerOptions,
            }
          : part,
      ),
    };
  });
}
