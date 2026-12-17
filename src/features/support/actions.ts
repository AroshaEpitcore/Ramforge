"use server";

import { donationSchema } from "@/features/support/schemas";
import { siteConfig } from "@/config/site";
import { env } from "@/lib/env";
import { createCheckoutSession } from "@/lib/stripe/server";
import { capturePaypalOrder, createPaypalOrder } from "@/lib/paypal/server";
import { db } from "@/server/db";
import type { ActionResult } from "@/types";
import { z } from "zod";

function fail(error: string, fieldErrors?: Record<string, string[]>): ActionResult<never> {
  return { ok: false, error, fieldErrors };
}

const base = () => env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
const nullify = (v?: string | null) => (v && v.trim() ? v.trim() : null);

/**
 * Start a "buy us a coffee" donation. No account required: creates a PENDING
 * Donation, opens a one-off Stripe Checkout session tagged with the donationId
 * (the webhook flips it to PAID), and returns the hosted-checkout URL.
 */
export async function createDonationCheckout(raw: unknown): Promise<ActionResult<{ url: string }>> {
  const parsed = donationSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      "Please check the amount.",
      z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    );
  }
  const { amountMinor, supporterName, message } = parsed.data;

  try {
    const donation = await db.donation.create({
      data: {
        amount: amountMinor,
        currency: siteConfig.currency,
        supporterName: nullify(supporterName),
        message: nullify(message),
        status: "PENDING",
      },
    });

    const session = await createCheckoutSession({
      lines: [{ name: `Buy ${siteConfig.name} a coffee ☕`, amountMinor, quantity: 1 }],
      successUrl: `${base()}/support?thanks=1`,
      cancelUrl: `${base()}/support`,
      metadata: { donationId: donation.id },
    });

    if (!session.url) return fail("Could not start checkout. Please try again.");
    await db.donation.update({
      where: { id: donation.id },
      data: { stripeCheckoutId: session.id },
    });
    return { ok: true, data: { url: session.url } };
  } catch (e) {
    // Never surface the raw Stripe error (it can echo the API key) to the client.
    console.error("createDonationCheckout failed", e);
    return fail("Could not start checkout right now. Please try again later.");
  }
}

/**
 * PayPal donation — step 1 of 2. Validates the amount, creates a PENDING
 * Donation row, then opens a PayPal order tagged with the donationId (via
 * `custom_id`). Returns the PayPal order id for the PayPal Buttons to approve.
 */
export async function createDonationPaypalOrder(
  raw: unknown,
): Promise<ActionResult<{ orderId: string }>> {
  const parsed = donationSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      "Please check the amount.",
      z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    );
  }
  const { amountMinor, supporterName, message } = parsed.data;

  try {
    const donation = await db.donation.create({
      data: {
        amount: amountMinor,
        currency: siteConfig.currency,
        supporterName: nullify(supporterName),
        message: nullify(message),
        status: "PENDING",
      },
    });

    const { orderId } = await createPaypalOrder({
      amountMinor,
      customId: donation.id,
      description: `Buy ${siteConfig.name} a coffee`,
    });
    return { ok: true, data: { orderId } };
  } catch (e) {
    // Never surface the raw PayPal error to the client.
    console.error("createDonationPaypalOrder failed", e);
    return fail("Could not start the PayPal payment right now. Please try again later.");
  }
}

/**
 * PayPal donation — step 2 of 2. Captures an approved order and flips the
 * matching Donation to PAID right away (so it works on localhost, where the
 * webhook can't reach us). The webhook remains the production source of truth
 * and is idempotent with this update.
 */
export async function capturePaypalDonation(orderId: string): Promise<ActionResult<null>> {
  if (!orderId || typeof orderId !== "string") return fail("Missing PayPal order id.");

  try {
    const result = await capturePaypalOrder(orderId);
    // The order status is "COMPLETED" even for a declined card — only the capture
    // status confirms the money actually moved.
    if (result.captureStatus !== "COMPLETED" || !result.customId) {
      return fail("Your card was declined or the payment didn’t go through. Please try again.");
    }

    const donation = await db.donation.findUnique({
      where: { id: result.customId },
      select: { id: true, status: true },
    });
    if (donation && donation.status !== "PAID") {
      await db.donation.update({
        where: { id: donation.id },
        data: { status: "PAID", paidAt: new Date() },
      });
    }
    return { ok: true, data: null };
  } catch (e) {
    console.error("capturePaypalDonation failed", e);
    return fail("Could not confirm the PayPal payment. Please try again later.");
  }
}
