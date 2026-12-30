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
