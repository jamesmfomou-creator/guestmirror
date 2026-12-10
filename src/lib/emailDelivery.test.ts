import { afterEach, describe, expect, it, vi } from "vitest";

// Preproduction switch: with EMAIL_DELIVERY_DISABLED=1 no request can reach Resend, even with a key.
async function load(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import("@/lib/email");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("EMAIL_DELIVERY_DISABLED", () => {
  it("with the key and the switch: nothing is sent (no fetch at all)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    const email = await load({ RESEND_API_KEY: "re_test_key", EMAIL_DELIVERY_DISABLED: "1" });
    await email.sendTransactionalEmail({ to: "someone@example.com", subject: "Test", html: "<p>x</p>", idempotencyKey: "k" });
    await email.sendAccessCodeEmail({ to: "someone@example.com", code: "123456" });
    expect(fetchSpy).not.toHaveBeenCalled();
    const env = await import("@/lib/env");
    expect(env.EMAIL_CONFIGURED).toBe(false);
  });
  it("without the switch the key still sends as before (production behaviour unchanged)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
    const email = await load({ RESEND_API_KEY: "re_test_key", EMAIL_DELIVERY_DISABLED: "" });
    await email.sendTransactionalEmail({ to: "someone@example.com", subject: "Test", html: "<p>x</p>" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0][0])).toBe("https://api.resend.com/emails");
  });
});

describe("STAGING_SHOW_ACCESS_CODES", () => {
  it("is on only with both switches (production sets neither)", async () => {
    const cases: [Record<string, string>, boolean][] = [
      [{ EMAIL_DELIVERY_DISABLED: "1", STAGING_SHOW_ACCESS_CODES: "1" }, true],
      [{ EMAIL_DELIVERY_DISABLED: "", STAGING_SHOW_ACCESS_CODES: "1" }, false],
      [{ EMAIL_DELIVERY_DISABLED: "1", STAGING_SHOW_ACCESS_CODES: "" }, false],
    ];
    for (const [env, expected] of cases) {
      vi.resetModules();
      vi.unstubAllEnvs();
      for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
      const mod = await import("@/lib/env");
      expect(mod.STAGING_SHOW_ACCESS_CODES).toBe(expected);
    }
  });
});
