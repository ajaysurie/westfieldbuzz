import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSubscriberDoc: vi.fn(),
  confirmSubscription: vi.fn(),
  verifyEmailToken: vi.fn(),
  sendSignupNotification: vi.fn(),
}));

vi.mock("@/lib/server/firebase-admin", () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        get: mocks.getSubscriberDoc,
      }),
    }),
  }),
}));
vi.mock("@/lib/server/email/subscribers", () => ({
  confirmSubscription: mocks.confirmSubscription,
}));
vi.mock("@/lib/server/email/tokens", () => ({
  verifyEmailToken: mocks.verifyEmailToken,
}));
vi.mock("@/lib/server/email/sender", () => ({
  sendSignupNotification: mocks.sendSignupNotification,
}));

import { POST } from "./route";

function confirmRequest() {
  return new Request("https://westfieldbuzz.com/api/subscriptions/confirm", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: "valid-token" }),
  });
}

describe("POST /api/subscriptions/confirm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyEmailToken.mockReturnValue({
      subscriberId: "sub-1",
      purpose: "confirm",
      version: 1,
    });
    mocks.getSubscriberDoc.mockResolvedValue({
      data: () => ({ email: "neighbor@example.com" }),
    });
    mocks.sendSignupNotification.mockResolvedValue("notify-confirmed-1");
  });

  it("sends a confirmation alert once when a subscriber transitions to confirmed", async () => {
    mocks.confirmSubscription.mockResolvedValue("confirmed");

    const response = await POST(confirmRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, status: "confirmed" });
    expect(mocks.sendSignupNotification).toHaveBeenCalledWith({
      email: "neighbor@example.com",
      event: "confirmed",
      idempotencyKey: "notify-confirmed/sub-1/1",
    });
  });

  it("does not re-send an alert when the confirmation link is clicked again", async () => {
    mocks.confirmSubscription.mockResolvedValue("already-confirmed");

    const response = await POST(confirmRequest());

    expect(response.status).toBe(200);
    expect(mocks.sendSignupNotification).not.toHaveBeenCalled();
  });

  it("still confirms the subscriber if the alert email fails", async () => {
    mocks.confirmSubscription.mockResolvedValue("confirmed");
    mocks.sendSignupNotification.mockRejectedValue(new Error("Resend timeout"));

    const response = await POST(confirmRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, status: "confirmed" });
  });
});
