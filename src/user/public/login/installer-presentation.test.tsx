/// <reference path="../../../vibe/unified-ui/hooks/jsdom.d.ts" />

import { beforeAll, describe, expect, it, mock } from "bun:test";
import { JSDOM } from "jsdom";
import type { CountryLanguage } from "next-vibe/core/i18n/core/config";
import { Environment, VibeMode } from "next-vibe/env/env-util";
import {
  isInstallerManagedLocalCopy,
  SETUP_STATE,
} from "next-vibe/identity/setup-state";
import { createEndpointLogger } from "next-vibe/logger/server";
import { Platform } from "next-vibe/platforms/platforms";
import { act, type JSX } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToStaticMarkup, renderToString } from "react-dom/server";

import { scopedTranslation as authShellTranslation } from "@/_pages/user/(auth)/i18n";
import { AuthShell } from "@/_pages/user/_components/auth-shell";

import definition from "./definition";
import { scopedTranslation as loginTranslation } from "./i18n";
import { LoginPresentationProvider } from "./presentation-context";

const locale: CountryLanguage = "en-US";
const logger = createEndpointLogger(false, locale);

let LoginFormContainer: typeof import("./widget").LoginFormContainer;

beforeAll(async () => {
  const context = {
    ...(await import("next-vibe/unified-ui/_shared/use-widget-context")),
  };
  mock.module("next-vibe/unified-ui/_shared/use-widget-context", () => ({
    ...context,
    useWidgetContext: () => ({
      t: loginTranslation.scopedT(locale).t,
      endpoint: definition.POST,
    }),
    useWidgetTranslation: () => loginTranslation.scopedT(locale).t,
    useWidgetLocale: () => locale,
    useWidgetLogger: () => logger,
    useWidgetValue: () => undefined,
    useWidgetDisabled: () => false,
    useWidgetPlatform: () => Platform.NEXT_PAGE,
    useWidgetOnSubmit: () => () => undefined,
    useWidgetIsSubmitting: () => false,
    useWidgetForm: () => ({
      watch: () => "",
      setValue: () => undefined,
    }),
    useWidgetResponse: () => undefined,
  }));
  const navigation = { ...(await import("next-vibe/ui/hooks/use-navigation")) };
  mock.module("next-vibe/ui/hooks/use-navigation", () => ({
    ...navigation,
    useSearchParams: () => new URLSearchParams(),
  }));
  mock.module("next-vibe/ui/hooks/use-logger", () => ({
    useLogger: () => logger,
  }));
  mock.module(
    "next-vibe/unified-ui/widgets/form-fields/email-field/widget",
    () => ({
      EmailFieldWidget: (): JSX.Element => <div data-mock="email" />,
    }),
  );
  mock.module(
    "next-vibe/unified-ui/widgets/form-fields/password-field/widget",
    () => ({
      PasswordFieldWidget: (): JSX.Element => <div data-mock="password" />,
    }),
  );
  mock.module(
    "next-vibe/unified-ui/widgets/form-fields/boolean-field/widget",
    () => ({
      BooleanFieldWidget: (): JSX.Element => <div data-mock="rememberMe" />,
    }),
  );
  mock.module(
    "next-vibe/unified-ui/widgets/interactive/form-alert/widget",
    () => ({
      FormAlertWidget: (): JSX.Element => <div data-mock="formAlert" />,
    }),
  );
  ({ LoginFormContainer } = await import("./widget"));
});

describe("isInstallerManagedLocalCopy", () => {
  it("returns true only for completed non-cloud dev copies with dev quick login disabled", () => {
    expect(
      isInstallerManagedLocalCopy({
        nodeEnv: Environment.DEVELOPMENT,
        vibeMode: VibeMode.DEV,
        setupState: SETUP_STATE.COMPLETE,
        devQuickLogin: false,
      }),
    ).toBe(true);
  });

  it("returns false for production, cloud, standard dev and manual /setup instances", () => {
    // Production cloud site (unbottled.ai)
    expect(
      isInstallerManagedLocalCopy({
        nodeEnv: Environment.PRODUCTION,
        vibeMode: VibeMode.CLOUD,
        setupState: undefined,
        devQuickLogin: true,
      }),
    ).toBe(false);

    // Production deployment even if setup completed and quick login off
    expect(
      isInstallerManagedLocalCopy({
        nodeEnv: Environment.PRODUCTION,
        vibeMode: VibeMode.DEV,
        setupState: SETUP_STATE.COMPLETE,
        devQuickLogin: false,
      }),
    ).toBe(false);

    // Cloud mode even under development NODE_ENV
    expect(
      isInstallerManagedLocalCopy({
        nodeEnv: Environment.DEVELOPMENT,
        vibeMode: VibeMode.CLOUD,
        setupState: SETUP_STATE.COMPLETE,
        devQuickLogin: false,
      }),
    ).toBe(false);

    // Standard Atlas dev server
    expect(
      isInstallerManagedLocalCopy({
        nodeEnv: Environment.DEVELOPMENT,
        vibeMode: VibeMode.DEV,
        setupState: undefined,
        devQuickLogin: true,
      }),
    ).toBe(false);

    // Manual /setup completion without installer VIBE_DEV_QUICK_LOGIN=false
    expect(
      isInstallerManagedLocalCopy({
        nodeEnv: Environment.DEVELOPMENT,
        vibeMode: VibeMode.DEV,
        setupState: SETUP_STATE.COMPLETE,
        devQuickLogin: true,
      }),
    ).toBe(false);

    // Quick login disabled before setup completed
    expect(
      isInstallerManagedLocalCopy({
        nodeEnv: Environment.DEVELOPMENT,
        vibeMode: VibeMode.DEV,
        setupState: SETUP_STATE.IN_PROGRESS,
        devQuickLogin: false,
      }),
    ).toBe(false);
  });
});

describe("AuthShell installer-managed navigation gating", () => {
  const { t } = authShellTranslation.scopedT(locale);

  it("shows Back to chat by default for normal sites", () => {
    const html = renderToStaticMarkup(
      <AuthShell locale={locale}>
        <div>card</div>
      </AuthShell>,
    );
    expect(html).toContain(t("backToHome"));
    expect(html).toContain(`/${locale}/threads`);
    expect(html).toContain(t("terms"));
    expect(html.match(/translate="no"/g)).toHaveLength(3);
  });

  it("hides Back to chat only when hideBackToHome is true", () => {
    const html = renderToStaticMarkup(
      <AuthShell locale={locale} hideBackToHome={true}>
        <div>card</div>
      </AuthShell>,
    );
    expect(html).not.toContain(t("backToHome"));
    expect(html).not.toContain(`/${locale}/threads`);
    expect(html).toContain(t("terms"));
  });

  it("allows auth navigation translation as soon as the server links hydrate", async () => {
    const shell = <AuthShell locale={locale}><div>card</div></AuthShell>;
    const dom = new JSDOM("<!doctype html><body></body>", {
      url: "https://example.com/en-US/user/signup",
    });
    const container = dom.window.document.createElement("div");
    container.innerHTML = renderToString(shell);
    dom.window.document.body.append(container);
    const legalLink = container.querySelector("a[href$='/story/privacy-policy']");
    expect(legalLink?.closest('[translate="no"]')).not.toBeNull();
    expect(container.querySelectorAll('[translate="no"]')).toHaveLength(3);

    const globals = {
      window: dom.window,
      document: dom.window.document,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const previous = Object.keys(globals).map(
      (key): [string, PropertyDescriptor | undefined] =>
        [key, Object.getOwnPropertyDescriptor(globalThis, key)],
    );
    const errors: string[] = [];
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      Object.assign(globalThis, globals);
      await act(async () => {
        root = hydrateRoot(container, shell, {
          onRecoverableError: (error) => { errors.push(String(error)); },
        });
      });
      expect(container.querySelector("a[href$='/story/privacy-policy']")).toBe(legalLink);
      expect(container.querySelectorAll('[translate="no"]')).toHaveLength(0);
      expect(errors).toEqual([]);
    } finally {
      await act(async () => { root?.unmount(); });
      for (const [key, descriptor] of previous) {
        if (descriptor) {
          Object.defineProperty(globalThis, key, descriptor);
        } else {
          Reflect.deleteProperty(globalThis, key);
        }
      }
    }
  });
});

describe("LoginFormContainer installer-managed Sign up gating", () => {
  const { t } = loginTranslation.scopedT(locale);
  const createAccountHtmlText = t("footer.createAccount").replaceAll(
    "'",
    "&#x27;",
  );

  it("keeps Sign up visible by default and when hideSignUp is false", () => {
    const defaultHtml = renderToStaticMarkup(
      <LoginFormContainer field={definition.POST.fields} />,
    );
    expect(defaultHtml).toContain(createAccountHtmlText);
    expect(defaultHtml).toContain(`/${locale}/user/signup`);
    expect(defaultHtml).toContain(t("footer.forgotPassword"));

    const explicitFalseHtml = renderToStaticMarkup(
      <LoginPresentationProvider hideSignUp={false}>
        <LoginFormContainer field={definition.POST.fields} />
      </LoginPresentationProvider>,
    );
    expect(explicitFalseHtml).toContain(createAccountHtmlText);
    expect(explicitFalseHtml).toContain(`/${locale}/user/signup`);
  });

  it("hides Sign up while preserving Forgot password when hideSignUp is true", () => {
    const hiddenHtml = renderToStaticMarkup(
      <LoginPresentationProvider hideSignUp={true}>
        <LoginFormContainer field={definition.POST.fields} />
      </LoginPresentationProvider>,
    );
    expect(hiddenHtml).not.toContain(createAccountHtmlText);
    expect(hiddenHtml).not.toContain(`/${locale}/user/signup`);
    expect(hiddenHtml).toContain(t("footer.forgotPassword"));
  });
});
