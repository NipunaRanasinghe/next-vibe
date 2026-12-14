import { describe, expect, it, spyOn } from "bun:test";
import { MailParser } from "mailparser";

import { parseCustomerMail } from "./parse";

describe("parseCustomerMail", () => {
  it("extracts customer reply text without running mailparser updateImageLinks on cid images", async () => {
    const boundary = "----cid-boundary-test";
    const raw = Buffer.from(
      [
        "From: Customer <customer@example.com>",
        "To: Support <support@example.com>",
        "Subject: Re: Question with inline image",
        "Message-ID: <cid-test-1@example.com>",
        "MIME-Version: 1.0",
        `Content-Type: multipart/related; boundary="${boundary}"`,
        "",
        `--${boundary}`,
        'Content-Type: text/html; charset="utf-8"',
        "",
        '<html><body><p>Hello support team</p><img src="cid:logo1"><p>On Mon, 14 Dec 2026 Support wrote:</p><blockquote>Old text</blockquote></body></html>',
        `--${boundary}`,
        "Content-Type: image/png; name=\"logo.png\"",
        "Content-ID: <logo1>",
        "Content-Transfer-Encoding: base64",
        "",
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
        `--${boundary}--`,
        "",
      ].join("\r\n"),
    );

    const updateSpy = spyOn(MailParser.prototype, "updateImageLinks");
    try {
      const parsed = await parseCustomerMail(raw);
      expect(updateSpy).not.toHaveBeenCalled();
      expect(parsed).toEqual({
        messageId: "<cid-test-1@example.com>",
        fromAddress: "customer@example.com",
        subject: "Re: Question with inline image",
        automated: false,
        body: "Hello support team",
      });
    } finally {
      updateSpy.mockRestore();
    }
  });
});
