import type { ChatMessage } from "../../../../db";
import { ChatMessageRole, ThreadStreamingState } from "../../../../enum";

type ProgressMessage = Pick<
  ChatMessage,
  "id" | "role" | "content" | "metadata"
>;

type StreamProgressTarget =
  | { location: "thread" }
  | { location: "message"; messageId: string };

export function getStreamProgressTarget(
  messages: readonly ProgressMessage[],
  streamingState: ThreadStreamingState | undefined,
): StreamProgressTarget | null {
  // An empty assistant row can start a new step after visible tool output.
  // Queued prompts do not start a step until the stream accepts them.
  const latest = messages.findLast(({ role, metadata }) => {
    switch (role) {
      case ChatMessageRole.USER:
        return !metadata?.isQueued;
      case ChatMessageRole.ASSISTANT:
      case ChatMessageRole.ERROR:
        return true;
      case ChatMessageRole.TOOL:
        return Boolean(metadata?.toolCall);
      default:
        return false;
    }
  });

  if (
    streamingState !== ThreadStreamingState.STREAMING &&
    !(
      latest?.role === ChatMessageRole.ASSISTANT && latest.metadata?.isStreaming
    )
  ) {
    return null;
  }

  if (!latest || latest.role === ChatMessageRole.USER) {
    return { location: "thread" };
  }

  // An opening think tag by itself renders no reasoning block.
  return latest.role === ChatMessageRole.ASSISTANT &&
    !latest.metadata?.isCompacting &&
    !latest.metadata?.generatedMedia?.url &&
    /^\s*(?:<think>\s*)?$/i.test(latest.content ?? "")
    ? { location: "message", messageId: latest.id }
    : null;
}
