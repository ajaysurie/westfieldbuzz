import { render } from "@react-email/render";
import { Resend } from "resend";
import { SITE_ORIGIN } from "@/lib/site";
import {
  FridayDigest,
  fridayDigestText,
  type FridayDigestProps,
} from "../../../emails/FridayDigest";

function resendClient(): Resend {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error("RESEND_API_KEY is required");
  return new Resend(apiKey);
}

function senderAddress(): string {
  return process.env.EMAIL_FROM ?? "Westfield Buzz <hello@westfieldbuzz.com>";
}

/** Digest replies are the main reader feedback channel; they must reach a person. */
export function replyToAddress(): string {
  return process.env.EMAIL_REPLY_TO ?? "hello@westfieldbuzz.com";
}

export class EmailProviderTimeoutError extends Error {
  constructor() {
    super("EMAIL_PROVIDER_TIMEOUT");
    this.name = "EmailProviderTimeoutError";
  }
}

async function withDeadline<T>(promise: Promise<T>, timeoutMs = 12_000): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeout = setTimeout(() => reject(new EmailProviderTimeoutError()), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export async function sendSubscriptionConfirmation(input: {
  email: string;
  confirmationUrl: string;
  idempotencyKey: string;
  confirmationDeliveryId: string;
}): Promise<string> {
  const response = await withDeadline(resendClient().emails.send(
    {
      from: senderAddress(),
      to: input.email,
      subject: "Confirm your Westfield Buzz Friday list",
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;padding:32px;color:#12233f"><h1 style="font-family:Georgia,serif">One quick confirmation</h1><p>Confirm that you want the Friday list of fresh events around Westfield.</p><p><a href="${input.confirmationUrl}" style="display:inline-block;background:#12233f;color:white;padding:13px 18px;text-decoration:none">Confirm my Friday list</a></p><p style="color:#5f6672;font-size:13px">If you did not request this, you can ignore this email.</p></div>`,
      text: `Confirm your Westfield Buzz Friday list: ${input.confirmationUrl}\n\nIf you did not request this, ignore this email.`,
      tags: [{ name: "confirmation_delivery_id", value: input.confirmationDeliveryId }],
    },
    { idempotencyKey: input.idempotencyKey }
  ));
  if (response.error || !response.data?.id) {
    throw new Error(response.error?.message ?? "Resend did not return an email id");
  }
  return response.data.id;
}

export async function sendFridayDigest(input: {
  email: string;
  props: FridayDigestProps;
  deliveryKey: string;
  deliveryId: string;
}): Promise<string> {
  const html = await render(<FridayDigest {...input.props} />);
  const response = await withDeadline(resendClient().emails.send(
    {
      from: senderAddress(),
      to: input.email,
      subject: `${input.props.issueLabel}: Your Westfield Buzz Friday list`,
      replyTo: replyToAddress(),
      html,
      text: fridayDigestText(input.props),
      headers: {
        "List-Unsubscribe": `<${input.props.oneClickUnsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      tags: [{ name: "delivery_id", value: input.deliveryId }],
    },
    { idempotencyKey: input.deliveryKey }
  ));
  if (response.error || !response.data?.id) {
    throw new Error(response.error?.message ?? "Resend did not return an email id");
  }
  return response.data.id;
}

export async function sendSignupNotification(input: {
  email: string;
  event: "requested" | "confirmed";
  idempotencyKey: string;
}): Promise<string> {
  const adminUrl = `${SITE_ORIGIN}/admin/subscribers`;
  const subject = input.event === "confirmed"
    ? `New Westfield Buzz subscriber confirmed: ${input.email}`
    : `New Westfield Buzz signup (pending): ${input.email}`;
  const text = input.event === "confirmed"
    ? `${input.email} confirmed their subscription to the Westfield Buzz Friday list.\n\nSubscribers: ${adminUrl}`
    : `${input.email} just requested the Westfield Buzz Friday list (awaiting confirmation).\n\nSubscribers: ${adminUrl}`;
  const response = await withDeadline(resendClient().emails.send(
    {
      from: senderAddress(),
      to: replyToAddress(),
      subject,
      text,
    },
    { idempotencyKey: input.idempotencyKey }
  ), 4_000);
  if (response.error || !response.data?.id) {
    throw new Error(response.error?.message ?? "Resend did not return an email id");
  }
  return response.data.id;
}
