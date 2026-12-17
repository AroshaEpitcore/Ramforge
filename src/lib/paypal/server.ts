import "server-only";

import { env } from "@/lib/env";
import { siteConfig } from "@/config/site";

/**
 * Minimal server-side PayPal (Orders v2) client built on the REST API — no SDK
 * dependency. Handles the OAuth client-credentials token, creating + capturing
 * a donation order, and verifying webhook signatures.
 *
 * Switches between Sandbox (test money) and Live (real money) via
 * PAYPAL_ENVIRONMENT. Credentials come from NEXT_PUBLIC_PAYPAL_CLIENT_ID (the
 * client id is public by design) + PAYPAL_CLIENT_SECRET.
 */
const API_BASE =
  env.PAYPAL_ENVIRONMENT === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";

/** True once real (non-placeholder) PayPal credentials are configured. */
export function isPaypalConfigured(): boolean {
  return (
    env.NEXT_PUBLIC_PAYPAL_CLIENT_ID !== "paypal-client-id-not-set" &&
    env.PAYPAL_CLIENT_SECRET !== "paypal-secret-not-set"
  );
}

/** Fetch an OAuth access token (client-credentials grant). */
async function getAccessToken(): Promise<string> {
  const basic = Buffer.from(
    `${env.NEXT_PUBLIC_PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`,
  ).toString("base64");

  const res = await fetch(`${API_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`PayPal auth failed (${res.status})`);
  }
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

/**
 * Create a PayPal order. `amountMinor` is in minor units (cents); PayPal wants
 * major units as a string (e.g. "5.00"). `customId` is echoed back on both the
 * capture response and the webhook via `custom_id`, so we can find the matching
 * record again without storing the PayPal order id.
 *
 * `customId` convention: a donation uses the raw `Donation.id`; a store purchase
 * uses `order:<Order.id>` so the webhook/capture can tell the two apart.
 */
export async function createPaypalOrder(input: {
  amountMinor: number;
  customId: string;
  description?: string;
}): Promise<{ orderId: string }> {
  const token = await getAccessToken();
  const value = (input.amountMinor / 100).toFixed(2);

  const res = await fetch(`${API_BASE}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          custom_id: input.customId,
          description: input.description ?? `${siteConfig.name} purchase`,
          amount: {
            currency_code: siteConfig.currency,
            value,
          },
        },
      ],
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`PayPal create-order failed (${res.status})`);
  }
  const data = (await res.json()) as { id: string };
  return { orderId: data.id };
}

export interface PaypalCaptureResult {
  /** Order-level status. NOTE: this is "COMPLETED" even for a DECLINED card —
   *  always check `captureStatus` to decide if money actually moved. */
  status: string;
  /** The individual capture's status — "COMPLETED" means funds were captured.
   *  A refused card returns "DECLINED" here while `status` is still "COMPLETED". */
  captureStatus: string | null;
  /** The custom_id we set when creating the order (donation id or `order:<id>`). */
  customId: string | null;
  /** PayPal capture transaction id (for audit/logging). */
  captureId: string | null;
}

/** Capture an approved PayPal order. Reads back the custom_id we attached. */
export async function capturePaypalOrder(orderId: string): Promise<PaypalCaptureResult> {
  const token = await getAccessToken();

  const res = await fetch(`${API_BASE}/v2/checkout/orders/${orderId}/capture`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    cache: "no-store",
  });

  if (!res.ok) {
    throw new Error(`PayPal capture failed (${res.status})`);
  }

  const data = (await res.json()) as {
    status: string;
    purchase_units?: Array<{
      custom_id?: string;
      payments?: {
        captures?: Array<{ id?: string; custom_id?: string; status?: string }>;
      };
    }>;
  };

  const unit = data.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];
  return {
    status: data.status,
    captureStatus: capture?.status ?? null,
    customId: unit?.custom_id ?? capture?.custom_id ?? null,
    captureId: capture?.id ?? null,
  };
}

/**
 * Verify an incoming webhook against PayPal's verify-webhook-signature API using
 * the configured PAYPAL_WEBHOOK_ID. Returns false (rather than throwing) so the
 * route can reject with a 400 cleanly.
 */
export async function verifyPaypalWebhook(headers: Headers, rawBody: string): Promise<boolean> {
  const transmissionId = headers.get("paypal-transmission-id");
  const transmissionTime = headers.get("paypal-transmission-time");
  const certUrl = headers.get("paypal-cert-url");
  const authAlgo = headers.get("paypal-auth-algo");
  const transmissionSig = headers.get("paypal-transmission-sig");

  if (!transmissionId || !transmissionTime || !certUrl || !authAlgo || !transmissionSig) {
    return false;
  }

  const token = await getAccessToken();
  const res = await fetch(`${API_BASE}/v1/notifications/verify-webhook-signature`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      transmission_id: transmissionId,
      transmission_time: transmissionTime,
      cert_url: certUrl,
      auth_algo: authAlgo,
      transmission_sig: transmissionSig,
      webhook_id: env.PAYPAL_WEBHOOK_ID,
      // webhook_event must be the parsed JSON body (not re-stringified by us).
      webhook_event: JSON.parse(rawBody),
    }),
    cache: "no-store",
  });

  if (!res.ok) return false;
  const data = (await res.json()) as { verification_status?: string };
  return data.verification_status === "SUCCESS";
}
