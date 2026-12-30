import { apiBaseUrl } from "tests/helper/questionnaireV2";
import { type CDPSession, type JSHandle, type Page } from "tests/test";

/** Whether the backend under test has passkeys (`WEBAUTHN_ENABLED`). */
export async function backendHasPasskeys(): Promise<boolean> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/auth/passkey/status/`);
  if (response.status === 404) return false;
  if (!response.ok) {
    throw new Error(`Passkey status check failed: ${response.status}`);
  }
  const { enabled } = (await response.json()) as { enabled: boolean };
  return enabled;
}

/**
 * Chromium's virtual authenticator: a built-in fingerprint reader that
 * answers every passkey prompt of the page at once. It belongs to the page,
 * so a test that signs out and in again must stay on the same page.
 */
export class VirtualAuthenticator {
  private constructor(
    private readonly cdp: CDPSession,
    private readonly authenticatorId: string,
  ) {}

  static async attach(page: Page): Promise<VirtualAuthenticator> {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send(
      "WebAuthn.addVirtualAuthenticator",
      {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      },
    );
    return new VirtualAuthenticator(cdp, authenticatorId);
  }

  /** With `false`, the fingerprint is not recognised and prompts fail. */
  async setUserVerified(isUserVerified: boolean) {
    await this.cdp.send("WebAuthn.setUserVerified", {
      authenticatorId: this.authenticatorId,
      isUserVerified,
    });
  }
}

/**
 * Runs `trigger` in the page. Returns the passkey prompts, and the passkey and
 * two-factor requests, that the page starts in reaction. Requests that only
 * read (GET) are left out.
 */
function passkeyActivityAfter(trigger: JSHandle<() => void>) {
  return trigger.evaluate(async (trigger) => {
    const { fetch } = window;
    const { credentials } = navigator;
    const { create, get } = credentials;
    const started: string[] = [];
    window.fetch = (...args) => {
      const url = String(args[0]);
      const isRead = args[1]?.method === "GET";
      if (/\/(passkey|mfa)\//.test(url) && !isRead) started.push(url);
      return fetch(...args);
    };
    credentials.create = (options) => {
      started.push("create prompt");
      return create.call(credentials, options);
    };
    credentials.get = (options) => {
      started.push("get prompt");
      return get.call(credentials, options);
    };
    trigger();
    // The page reacts in microtasks, which all run before this timer.
    await new Promise((resolve) => setTimeout(resolve));
    window.fetch = fetch;
    Object.assign(credentials, { create, get });
    return started;
  });
}

/**
 * Tells the page that it is offline. The returned function tells it that it is
 * online again, and returns the prompts and requests that it then starts.
 */
export async function goOffline(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  const online = await page.evaluateHandle(
    () => () => void window.dispatchEvent(new Event("online")),
  );
  return () => passkeyActivityAfter(online);
}

/**
 * Holds back the answer to the page's next passkey prompt, to test an answer
 * that comes just after the user closed the dialog.
 */
export async function holdPasskeyPrompt(page: Page, method: "create" | "get") {
  const held = await page.evaluateHandle((method) => {
    const { credentials } = navigator;
    const prompt = credentials[method].bind(credentials);
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const answered = new Promise<void>((resolve) => {
      credentials[method] = async (options) => {
        credentials[method] = prompt;
        // Without its signal, the prompt answers even if the app closes it.
        const answer = await prompt({ ...options, signal: undefined });
        resolve();
        await released;
        return answer;
      };
    });
    return { answered, release };
  }, method);

  return {
    /** Waits until the authenticator has answered. The app doesn't know yet. */
    answered: () => held.evaluate(({ answered }) => answered),
    /** Gives the app the answer. Returns the requests it then sends. */
    release: async () =>
      passkeyActivityAfter(await held.getProperty("release")),
  };
}
