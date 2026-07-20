import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { assertAllowedHost, type ResolvedRouteConfig } from "./config.js";
import type { QaReviewInput } from "./schemas.js";

export interface MaskRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CaptureResult {
  png: Buffer;
  finalUrl: string;
  maskRects: MaskRect[];
}

let browserPromise: Promise<Browser> | undefined;

export async function capturePage(
  target: URL,
  input: QaReviewInput,
  config: ResolvedRouteConfig,
): Promise<CaptureResult> {
  const browser = await getBrowser();
  let context: BrowserContext | undefined;

  try {
    context = await browser.newContext({
      viewport: config.viewport,
      deviceScaleFactor: 1,
      colorScheme: config.colorScheme,
      reducedMotion: config.reducedMotion,
      locale: config.locale,
      timezoneId: config.timezoneId,
      ignoreHTTPSErrors: config.ignoreHTTPSErrors,
      ...(config.userAgent ? { userAgent: config.userAgent } : {}),
      ...(input.httpCredentials
        ? {
            httpCredentials: {
              ...input.httpCredentials,
              origin: target.origin,
            },
          }
        : {}),
    });

    await installScopedHeadersAndNavigationGuard(context, target, input.headers);
    await installStorage(context, target, input);

    if (input.cookies?.length) {
      await context.addCookies(
        input.cookies.map((cookie) => {
          const common = {
            name: cookie.name,
            value: cookie.value,
            expires: cookie.expires ?? -1,
            httpOnly: cookie.httpOnly,
            secure: cookie.secure,
            sameSite: cookie.sameSite,
          };
          return cookie.url
            ? { ...common, url: cookie.url }
            : {
                ...common,
                domain: cookie.domain as string,
                path: cookie.path,
              };
        }),
      );
    }

    const page = await context.newPage();
    page.setDefaultTimeout(config.timeoutMs);
    page.setDefaultNavigationTimeout(config.timeoutMs);

    await page.goto(target.toString(), {
      waitUntil: config.waitUntil,
      timeout: config.timeoutMs,
    });

    const finalUrl = new URL(page.url());
    assertAllowedHost(finalUrl.hostname);

    if (config.waitForSelector) {
      await page.locator(config.waitForSelector).first().waitFor({
        state: "visible",
        timeout: config.timeoutMs,
      });
    }

    await waitForFonts(page);
    if (config.settleMs > 0) await page.waitForTimeout(config.settleMs);
    await page.evaluate(() => window.scrollTo(0, 0));

    const maskRects = await collectMaskRects(page, config.maskSelectors, config.fullPage);
    const png = await page.screenshot({
      type: "png",
      fullPage: config.fullPage,
      animations: "disabled",
      caret: "hide",
      scale: "css",
      style:
        "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}",
    });

    return { png, finalUrl: finalUrl.toString(), maskRects };
  } finally {
    await context?.close().catch(() => undefined);
  }
}

async function installScopedHeadersAndNavigationGuard(
  context: BrowserContext,
  target: URL,
  headers: Record<string, string> | undefined,
): Promise<void> {
  await context.route("**/*", async (route) => {
    const request = route.request();
    const requestUrl = new URL(request.url());

    if (request.isNavigationRequest()) {
      try {
        assertAllowedHost(requestUrl.hostname);
      } catch {
        await route.abort("blockedbyclient");
        return;
      }
    }

    if (headers && requestUrl.origin === target.origin) {
      await route.continue({
        headers: {
          ...request.headers(),
          ...headers,
        },
      });
      return;
    }

    await route.continue();
  });
}

async function installStorage(
  context: BrowserContext,
  target: URL,
  input: QaReviewInput,
): Promise<void> {
  if (!input.localStorage && !input.sessionStorage) return;

  await context.addInitScript(
    ({ origin, localValues, sessionValues }) => {
      if (window.location.origin !== origin) return;
      for (const [key, value] of Object.entries(localValues ?? {})) {
        window.localStorage.setItem(key, value);
      }
      for (const [key, value] of Object.entries(sessionValues ?? {})) {
        window.sessionStorage.setItem(key, value);
      }
    },
    {
      origin: target.origin,
      localValues: input.localStorage,
      sessionValues: input.sessionStorage,
    },
  );
}

async function waitForFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    if (!("fonts" in document)) return;
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => window.setTimeout(resolve, 5_000)),
    ]);
  });
}

async function collectMaskRects(
  page: Page,
  selectors: string[],
  fullPage: boolean,
): Promise<MaskRect[]> {
  const rects: MaskRect[] = [];

  for (const selector of selectors) {
    let selectorRects: MaskRect[];
    try {
      selectorRects = await page.locator(selector).evaluateAll(
        (elements, useDocumentCoordinates) =>
          elements
            .map((element) => {
              const rect = element.getBoundingClientRect();
              return {
                x: rect.left + (useDocumentCoordinates ? window.scrollX : 0),
                y: rect.top + (useDocumentCoordinates ? window.scrollY : 0),
                width: rect.width,
                height: rect.height,
              };
            })
            .filter((rect) => rect.width > 0 && rect.height > 0),
        fullPage,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Invalid mask selector ${JSON.stringify(selector)}: ${message}`);
    }
    rects.push(...selectorRects);
  }

  return rects.map((rect) => ({
    x: Math.floor(rect.x),
    y: Math.floor(rect.y),
    width: Math.ceil(rect.width),
    height: Math.ceil(rect.height),
  }));
}

async function getBrowser(): Promise<Browser> {
  const existing = await browserPromise?.catch(() => undefined);
  if (existing?.isConnected()) return existing;

  browserPromise = launchBrowser();
  return browserPromise;
}

async function launchBrowser(): Promise<Browser> {
  const executablePath = findBrowserExecutable();
  const args = process.env.QA_CHROMIUM_NO_SANDBOX === "1" ? ["--no-sandbox"] : [];

  try {
    return await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      ...(args.length ? { args } : {}),
    });
  } catch (error) {
    browserPromise = undefined;
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `${message}\nInstall Chromium with \"npx playwright install chromium\" or set QA_BROWSER_EXECUTABLE.`,
    );
  }
}

function findBrowserExecutable(): string | undefined {
  const configured = process.env.QA_BROWSER_EXECUTABLE;
  if (configured) {
    if (!existsSync(configured)) {
      throw new Error(`QA_BROWSER_EXECUTABLE does not exist: ${configured}.`);
    }
    return configured;
  }

  const bundled = chromium.executablePath();
  if (existsSync(bundled)) return bundled;

  const commonPaths = [
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
  ];
  return commonPaths.find(existsSync);
}

export async function shutdownBrowser(): Promise<void> {
  const browser = await browserPromise?.catch(() => undefined);
  browserPromise = undefined;
  await browser?.close().catch(() => undefined);
}
