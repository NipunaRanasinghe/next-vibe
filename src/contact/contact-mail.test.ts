import { PGlite } from "@electric-sql/pglite";
import { render } from "@react-email/render";
import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import {
  ErrorResponseTypes,
  fail,
  success,
} from "next-vibe/core/route/response.schema";
import { AuthRepository } from "next-vibe/identity/auth/repository";
import type {
  JwtPrivatePayloadType,
  JWTPublicPayloadType,
} from "next-vibe/identity/auth/types";
import { UserPermissionRole } from "next-vibe/identity/roles/enum";
import { createEndpointLogger } from "next-vibe/logger/server";
import { NextRequest } from "next-vibe/ui/lib/request";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

import { CampaignType } from "@/messenger/accounts/enum";
import { createTrackingContext } from "@/messenger/providers/email/smtp-client/components/tracking_context.email";
import { SmtpRepository } from "@/messenger/providers/email/smtp-client/repository";
import { SmtpSendingRepository } from "@/messenger/providers/email/smtp-client/sending/repository";

import { contacts } from "./db";
import definition, { type ContactRequest } from "./definition";
import { adminContactFormEmailTemplate } from "./email";
import { ContactPriority, ContactSubject } from "./enum";
import { scopedTranslation } from "./i18n";
import { ContactRepository } from "./repository";
import { POST } from "./route";

const pg = new PGlite();
const fixtureDb = drizzle(pg);
vi.mock("next-vibe/database", () => ({ db: fixtureDb }));

const user: JWTPublicPayloadType = {
  isPublic: true,
  leadId: "25d33ae5-5be3-4ad2-9147-beff62f30305",
  roles: [UserPermissionRole.PUBLIC],
};
const requestData: ContactRequest = {
  name: "Test User",
  email: "sender@example.org",
  subject: ContactSubject.BUG_REPORT,
  message: "The signup screen is stuck.",
};
const localizedSubjects: [CountryLanguage, string, string][] = [
  ["en-US", "Bug Report", "English (United States)"],
  ["de-DE", "Fehlerbericht", "Deutsch (Deutschland)"],
  ["pl-PL", "Zgłoszenie błędu", "Polski (Polska)"],
  ["fr-FR", "Signaler un bug", "Français (France)"],
  ["it-IT", "Segnalazione di un errore", "Italiano (Italia)"],
  ["es-ES", "Informe de error", "Español (España)"],
  ["sk-SK", "Nahlásenie chyby", "Slovenčina (Slovensko)"],
];

describe("contact mail", () => {
  it.each(localizedSubjects)(
    "renders a localized subject, message and locale display name in %s",
    async (locale, subject, localeLabel) => {
      const { t } = scopedTranslation.scopedT(locale);
      const result = await adminContactFormEmailTemplate.render({
        requestData,
        responseData: {
          success: t("response.success"),
        },
        urlPathParams: undefined,
        user,
        t,
        locale,
        logger: createEndpointLogger(false, locale),
        tracking: createTrackingContext(locale),
      });
      expect(result.success).toBe(true);
      if (!result.success || "skip" in result.data) {
        return expect.fail("Expected a rendered contact notification");
      }
      expect(result.data.subject).toContain(subject);
      const html = await render(result.data.jsx);
      expect(html).toContain(subject);
      expect(html).toContain(localeLabel);
      expect(html).not.toContain(`>${locale}<`);
      expect(html).toContain(requestData.message);
      expect(html).not.toContain(ContactSubject.BUG_REPORT);
    },
  );

  it("formats GLOBAL and unknown locale codes in the admin contact mail", async () => {
    const enT = scopedTranslation.scopedT("en-GLOBAL").t;
    const enGlobalHtml = await render(
      adminContactFormEmailTemplate.component({
        props: {
          ...adminContactFormEmailTemplate.exampleProps,
          locale: "en-GLOBAL",
        },
        t: enT,
        locale: "en-GLOBAL",
        recipientEmail: "hi@unbottled.ai",
        tracking: createTrackingContext("en-GLOBAL"),
      }),
    );
    expect(enGlobalHtml).toContain("English (Global)");

    const deT = scopedTranslation.scopedT("de-DE").t;
    const deGlobalHtml = await render(
      adminContactFormEmailTemplate.component({
        props: {
          ...adminContactFormEmailTemplate.exampleProps,
          locale: "en-GLOBAL",
        },
        t: deT,
        locale: "de-DE",
        recipientEmail: "hi@unbottled.ai",
        tracking: createTrackingContext("de-DE"),
      }),
    );
    expect(deGlobalHtml).toContain("Englisch (Global)");

    const unknownHtml = await render(
      adminContactFormEmailTemplate.component({
        props: {
          ...adminContactFormEmailTemplate.exampleProps,
          locale: "xx-YY",
        },
        t: enT,
        locale: "en-GLOBAL",
        recipientEmail: "hi@unbottled.ai",
        tracking: createTrackingContext("en-GLOBAL"),
      }),
    );
    expect(unknownHtml).toContain("xx-YY");
  });

  it.each(["", "   \t\n", "\u200B\u200C\u200D\uFEFF\u2060".repeat(3)])(
    "rejects invisible-only submissions and logs the rejection",
    async (message) => {
      expect(
        definition.POST.requestSchema.safeParse({ ...requestData, message })
          .success,
      ).toBe(true);
      const locale = "en-US";
      const { t } = scopedTranslation.scopedT(locale);
      const logger = createEndpointLogger(false, locale);
      const warn = vi.spyOn(logger, "warn");
      const result = await ContactRepository.submitContactForm(
        { ...requestData, message },
        user,
        locale,
        logger,
        t,
      );
      expect(result.success).toBe(false);
      expect(!result.success && result.errorType).toBe(
        ErrorResponseTypes.VALIDATION_ERROR,
      );
      expect(!result.success && result.message).toBe(
        t("errors.validation.messageEmpty"),
      );
      expect(warn).toHaveBeenCalledWith(
        "Rejected contact form submission with an empty message",
        {
          leadId: user.leadId,
          subject: requestData.subject,
        },
      );
    },
  );

  it("validates a reply address when a guest provides one", () => {
    expect(
      definition.POST.requestSchema.safeParse({
        ...requestData,
        email: "invalid",
      }).success,
    ).toBe(false);
  });

  it("keeps field validation for visible messages shorter than 10 characters", () => {
    const result = definition.POST.requestSchema.safeParse({
      ...requestData,
      message: "short",
    });
    expect(result.success).toBe(false);
    expect(!result.success && result.error.issues[0]?.code).toBe("too_small");
  });
});

describe("contact submission delivery", () => {
  const locale = "en-US";
  const { t } = scopedTranslation.scopedT(locale);
  const scope = "http://localhost:3000";
  const email = "account@example.org";
  const signedIn: JwtPrivatePayloadType = {
    id: "54b97ee4-9a6a-4cc7-996b-77de3d5ebdbc",
    leadId: "446e02b2-3470-4b54-86a6-5149cc0faff7",
    isPublic: false,
    roles: [UserPermissionRole.CUSTOMER],
  };
  const opsRecipients = ["hi@unbottled.ai", "thea@unbottled.ai"];

  beforeAll(async () => {
    await pg.exec(`
      CREATE TABLE users (id uuid PRIMARY KEY, email text NOT NULL);
      CREATE TABLE contact (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name text NOT NULL, email text, company text,
        subject text NOT NULL, message text NOT NULL,
        status text NOT NULL, user_id uuid,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      );
      INSERT INTO contact (name, subject, message, status)
      VALUES ('Previous sender', 'Previous subject', 'Previous message', 'new');
    `);
    await pg.query("INSERT INTO users (id, email) VALUES ($1, $2)", [
      signedIn.id,
      email,
    ]);
    for (const migration of [
      "20261203014141_contact_submission_context.sql",
      "20261207192249_burly_saracen.sql",
    ]) {
      await pg.exec(
        await Bun.file(
          new URL(`../../drizzle/${migration}`, import.meta.url),
        ).text(),
      );
    }
    await pg.exec(`
      ALTER TABLE "contact" ADD COLUMN IF NOT EXISTS "assigned_to_user_id" uuid;
      ALTER TABLE "contact_ticket_messages" ADD COLUMN IF NOT EXISTS "source_message_id" text;
      ALTER TABLE "contact_ticket_messages" ADD COLUMN IF NOT EXISTS "source_mailbox" text;
    `);
  });

  afterAll(() => pg.close());
  afterEach(() => vi.restoreAllMocks());

  function stubSmtp(
    failFor?: string,
  ): MockInstance<typeof SmtpSendingRepository.sendEmail> {
    return vi
      .spyOn(SmtpSendingRepository, "sendEmail")
      .mockImplementation(async ({ to }) => {
        if (to === failFor) {
          return fail({
            message: t("errors.email_generation_failed"),
            errorType: ErrorResponseTypes.EMAIL_ERROR,
          });
        }
        return success({
          messageId: "fixture",
          accountId: "fixture",
          accountName: "fixture",
          accepted: [to],
          rejected: [],
          response: "",
        });
      });
  }

  async function submit(
    data: ContactRequest,
    submitter: JWTPublicPayloadType | JwtPrivatePayloadType,
    referer?: string,
  ): Promise<Response> {
    vi.spyOn(AuthRepository, "getAuthMinimalUser").mockResolvedValue(submitter);
    const headers = new Headers({ "content-type": "application/json" });
    if (referer) {
      headers.set("referer", referer);
    }
    return POST(
      new NextRequest(`${scope}/api/${locale}/contact`, {
        method: "POST",
        headers,
        body: JSON.stringify(data),
      }),
      { params: Promise.resolve({ locale }) },
    );
  }

  it.each([undefined, "submitted@example.org"])(
    "uses the signed-in account address when the form email is %s",
    async (formEmail) => {
      const smtp = stubSmtp();
      const page = "/en-US/help";
      const result = await submit(
        { ...requestData, email: formEmail, priority: ContactPriority.HIGH },
        signedIn,
        `${scope}${page}?token=fixture-only#contact`,
      );
      expect(result.status).toBe(200);
      const [saved] = await fixtureDb
        .select()
        .from(contacts)
        .where(eq(contacts.userId, signedIn.id))
        .orderBy(desc(contacts.createdAt));
      expect(saved).toMatchObject({
        email,
        userId: signedIn.id,
        leadId: signedIn.leadId,
        locale,
        page,
        priority: ContactPriority.HIGH,
        message: requestData.message,
      });

      const sends = smtp.mock.calls.map(([params]) => params);
      expect(sends.map(({ to }) => to).toSorted()).toEqual(
        [...opsRecipients].toSorted(),
      );
      for (const params of sends) {
        expect(params.singleAttempt?.fromEmail).toBe(opsRecipients[0]);
        expect(params.selectionCriteria.campaignType).toBe(CampaignType.SYSTEM);
        const wire = SmtpRepository.buildMailOptions(params, {
          fromEmail: opsRecipients[0],
          fromName: "unbottled.ai",
        });
        expect(wire.to).toBe(params.to);
        expect(wire.from).toBe("unbottled.ai <hi@unbottled.ai>");
        expect(wire.replyTo).toBe(email);
        expect(wire.subject).toMatch(
          /^\[#T-\d+\] New Contact: Test User - Bug Report$/u,
        );
        expect(wire.html).toContain(requestData.message);
        expect(wire.html).toContain(email);
        expect(wire.html).toContain(signedIn.id);
        expect(wire.html).toContain(signedIn.leadId);
        expect(wire.html).toContain("English (United States)");
        expect(wire.html).toContain(page);
        expect(wire.html).not.toContain("fixture-only");
        expect(wire.html).not.toContain(
          t("email.user_confirmation.confirmation"),
        );
        expect(wire.html).not.toContain("Got something to say?");
        expect(wire.html).not.toContain("800 credits");
      }
    },
  );

  it.each([ContactSubject.COMPLAINT, ContactSubject.GENERAL_INQUIRY])(
    "leaves content complaints for staff review under subject %s",
    async (subject) => {
      const smtp = stubSmtp();
      const result = await submit(
        {
          ...requestData,
          subject,
          message: "I would like to report adult content for moderation.",
        },
        { ...user, leadId: crypto.randomUUID() },
      );
      expect(result.status).toBe(200);
      expect(smtp.mock.calls.map(([params]) => params.to).toSorted()).toEqual(
        [...opsRecipients].toSorted(),
      );
      for (const [params] of smtp.mock.calls) {
        expect(params.html).toContain(t("email.admin_notification.reviewBeforeReply"));
      }
    },
  );

  it("saves a blank guest email and sends only the admin notices", async () => {
    const smtp = stubSmtp();
    const result = await submit(
      { ...requestData, email: "" },
      user,
      "https://other.example.org/en-US/help",
    );
    expect(result.status).toBe(200);
    expect(smtp).toHaveBeenCalledTimes(2);
    for (const [params] of smtp.mock.calls) {
      expect(opsRecipients).toContain(params.to);
      expect(params.replyTo).toBeUndefined();
      expect(params.html).toContain("No email given");
      expect(params.html).toContain("Guest");
      expect(params.html).toContain(user.leadId);
      expect(params.html).toContain("Page unavailable");
      expect(params.html).not.toContain("other.example.org");
    }
    const [saved] = await fixtureDb
      .select()
      .from(contacts)
      .where(eq(contacts.leadId, user.leadId));
    expect(saved).toMatchObject({
      email: null,
      userId: null,
      leadId: user.leadId,
      locale,
      page: null,
    });
  });

  it("attempts both admin deliveries and preserves the submission when one fails", async () => {
    const smtp = stubSmtp(opsRecipients[0]);
    const name = "Delivery failure fixture";
    const result = await submit({ ...requestData, name }, user);
    expect(result.status).toBe(200);
    expect(smtp.mock.calls.map(([params]) => params.to).toSorted()).toEqual(
      [...opsRecipients].toSorted(),
    );
    const [saved] = await fixtureDb
      .select()
      .from(contacts)
      .where(eq(contacts.name, name));
    expect(saved).toMatchObject({
      email: requestData.email,
      leadId: user.leadId,
    });
    const legacy = await fixtureDb
      .select({ leadId: contacts.leadId, page: contacts.page })
      .from(contacts)
      .where(eq(contacts.name, "Previous sender"));
    expect(legacy).toEqual([{ leadId: null, page: null }]);
  });
});
