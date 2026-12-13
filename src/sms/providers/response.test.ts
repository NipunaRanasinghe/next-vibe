import { expect, it, mock, spyOn } from "bun:test";
import { defaultLocale } from "next-vibe/core/i18n/core/config";
import { createEndpointLogger } from "next-vibe/logger/server";

void mock.module("../env", () => ({
  smsEnv: {
    TWILIO_ACCOUNT_SID: "test-account",
    TWILIO_AUTH_TOKEN: "test-token",
    MESSAGEBIRD_ACCESS_KEY: "test-key",
    SMS_HTTP_API_URL: "https://example.test/messages",
    SMS_HTTP_RESPONSE_ID_FIELD: "messages.0.id",
  },
}));

const logger = createEndpointLogger(false, defaultLocale);
const message = { to: "+15550100101", from: "+15550100102", message: "Test" };

it("reports queued Twilio messages before pricing is available", async () => {
  const { getTwilioProvider } = await import("./twilio");
  const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json(
      {
        sid: "test-message",
        status: "queued",
        num_segments: "1",
        price: null,
        price_unit: null,
      },
      { status: 201 },
    ),
  );
  try {
    const result = await getTwilioProvider().sendSms(
      message,
      logger,
      defaultLocale,
    );
    expect(result).toMatchObject({
      success: true,
      data: { messageId: "test-message", status: "queued", segments: 1 },
    });
    expect(result.success && result.data.cost).toBeUndefined();
  } finally {
    fetchMock.mockRestore();
  }
});

it("reports MessageBird messages with numeric recipient and gateway fields", async () => {
  const { getMessageBirdProvider } = await import("./messagebird");
  const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json(
      {
        id: "test-message",
        reference: null,
        gateway: 10,
        recipients: { items: [{ recipient: 15550100101 }] },
      },
      { status: 201 },
    ),
  );
  try {
    expect(
      await getMessageBirdProvider().sendSms(message, logger, defaultLocale),
    ).toMatchObject({
      success: true,
      data: {
        messageId: "test-message",
        metadata: { gateway: 10, recipient: 15550100101 },
      },
    });
  } finally {
    fetchMock.mockRestore();
  }
});

it("uses configured message ID paths through arrays in generic SMS responses", async () => {
  const { getHttpProvider } = await import("./http");
  const response = { messages: [{ id: "queued-message" }] };
  const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json(response),
  );
  try {
    expect(
      await getHttpProvider().sendSms(message, logger, defaultLocale),
    ).toMatchObject({
      success: true,
      data: {
        messageId: "queued-message",
        metadata: { responseData: response },
      },
    });
  } finally {
    fetchMock.mockRestore();
  }
});
