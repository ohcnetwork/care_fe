import { apiBaseUrl } from "tests/helper/questionnaireV2";
import { type CDPSession, type Page } from "tests/test";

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
    /** Gives the app the answer. Returns the passkey requests it then sends. */
    release: () =>
      held.evaluate(async ({ release }) => {
        const { fetch } = window;
        const sent: string[] = [];
        window.fetch = (...args) => {
          sent.push(String(args[0]));
          return fetch(...args);
        };
        release();
        // The app reacts in microtasks, which all run before this timer.
        await new Promise((resolve) => setTimeout(resolve));
        window.fetch = fetch;
        return sent.filter((url) => url.includes("/passkey/"));
      }),
  };
}
