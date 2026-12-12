export const translations = {
  tags: {
    video: "Video",
    concat: "Join",
    ai: "AI",
  },
  post: {
    title: "Join Video Clips",
    titleShort: "Join Videos",
    dynamicTitle: "Join {{count}} clips",
    description:
      "Join 1 to 20 video clips into one MP4 file, in the order given. Use it to turn several generated scenes into one video. Pass videoUrls: the exact videoUrl values of clips made here or uploaded by this user (other people's files and outside links are refused). Clips with the same codecs and size are joined without quality loss; mixed clips are re-encoded to H.264 + AAC at the first clip's size, with black bars instead of stretching. Max 30 minutes in total. Free. Returns videoUrl, durationSeconds, clipCount and reencoded.",
    videoUrls: {
      label: "Clips in playing order",
      description:
        "One video link per line, first clip first. Only your own clips: files made or uploaded in your chats or the studio.",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "Re-encode video",
      description:
        "Rebuild timestamps and encode an H.264 MP4. A single clip is always re-encoded.",
    },
    crf: {
      label: "Video quality (CRF)",
      description:
        "Optional. 0 is lossless, 51 is lowest quality. Default 23. Setting a value re-encodes the video.",
    },
    backButton: {
      label: "Back",
    },
    submitButton: {
      label: "Join clips",
      loadingText: "Joining...",
    },
    response: {
      videoUrl: "Joined file",
      durationSeconds: "Length in seconds",
      clipCount: "Clips joined",
      reencoded: "Re-encoded",
    },
    errors: {
      validation_failed: {
        title: "Check your clips",
        description: "Give between 1 and 20 clip links.",
      },
      network_error: {
        title: "Network error",
        description: "Could not reach the server.",
      },
      unauthorized: {
        title: "Sign in required",
        description: "Sign in to join video clips.",
      },
      forbidden: {
        title: "Not allowed",
        description: "You do not have permission to use this tool.",
      },
      not_found: {
        title: "Clip not found",
        description: "One of the clips does not exist or is not yours.",
      },
      server_error: {
        title: "Server error",
        description: "Something broke while joining the clips.",
      },
      unknown_error: {
        title: "Unknown error",
        description: "The clips could not be joined.",
      },
      unsaved_changes: {
        title: "Unsaved changes",
        description: "Save your changes first.",
      },
      conflict: {
        title: "Conflict",
        description: "Another request changed this at the same time.",
      },
      clipUnavailable:
        "Clip {{position}} could not be opened. Use the exact videoUrl of a clip you made or uploaded here.",
      notVideo:
        "Clip {{position}} is not a video file this tool can read. Use MP4 clips.",
      tooLong:
        "The joined video would be {{minutes}} minutes long. The limit is {{limit}} minutes.",
      tooLarge:
        "The clips add up to more than {{limit}} MB. Join fewer clips at once.",
      ffmpegMissing:
        "Video joining is not set up on this server yet (ffmpeg is missing).",
      joinFailed:
        "The clips could not be joined. Try again, or join fewer clips.",
      storeFailed: "The joined video could not be saved. Try again.",
    },
    success: {
      title: "Video joined",
      description: "Your clips are now one video.",
    },
  },
  widget: {
    clips: "{{count}} clips",
    duration: "{{minutes}}:{{seconds}}",
    free: "Free",
    download: "Download",
    joining: "Joining your clips...",
    copied: "Joined without re-encoding",
    reencoded: "Re-encoded to H.264 + AAC",
  },
};
