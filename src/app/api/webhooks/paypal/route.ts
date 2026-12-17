import { verifyPaypalWebhook } from "@/lib/paypal/server";
import { db } from "@/server/db";
import { fulfillOrder } from "@/server/services/orders";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

/**
 * PayPal webhook receiver. Verifies the signature against our PAYPAL_WEBHOOK_ID,
 * dedupes by event id, then on a completed capture flips the matching Donation
 * to PAID. The donation is located via `custom_id` (the Donation.id we attach
 * when creating the order), so no extra column is needed.
 *
 * The raw body is required for signature verification, so it is read as text.
 */
export async function POST(req: NextRequest) {
  const body = await req.text();

  const verified = await verifyPaypalWebhook(req.headers, body);
  if (!verified) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 400 });
  }

  let event: {
    id: string;
    event_type: string;
    resource?: { custom_id?: string };
  };
  try {
    event = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Idempotency: ignore an event id we've already processed.
  const seen = await db.processedWebhookEvent.findUnique({ where: { id: event.id } });
  if (seen) return NextResponse.json({ received: true, duplicate: true });

  try {
    if (event.event_type === "PAYMENT.CAPTURE.COMPLETED") {
      const customId = event.resource?.custom_id;
      if (customId?.startsWith("order:")) {
        // Store purchase — mark the Order PAID and grant access (idempotent).
        await fulfillOrder(customId.slice("order:".length));
      } else if (customId) {
        // "Buy us a coffee" donation — flip the Donation to PAID.
        const donation = await db.donation.findUnique({
          where: { id: customId },
          select: { id: true, status: true },
        });
        if (donation && donation.status !== "PAID") {
          await db.donation.update({
            where: { id: donation.id },
            data: { status: "PAID", paidAt: new Date() },
          });
        }
      }
    }
    // Note: refunds (PAYMENT.CAPTURE.REFUNDED) are acknowledged but not tracked —
    // the DonationStatus enum has no REFUNDED state. Handle refunds in PayPal
    // directly; adding a status here would require a DB migration.

    await db.processedWebhookEvent
      .create({ data: { id: event.id, provider: "paypal", type: event.event_type } })
      .catch(() => {});
  } catch (err) {
    // Log and 500 so PayPal retries (the update is idempotent, so retries are safe).
    console.error("PayPal webhook handler error", err);
    return NextResponse.json({ error: "Handler error" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
