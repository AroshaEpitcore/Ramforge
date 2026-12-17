import "server-only";

import { db } from "@/server/db";
import { redeemCoupon } from "@/server/services/coupons";
import { grantOrderAccess } from "@/server/services/entitlements";
import { sendPurchaseConfirmation } from "@/server/services/order-notifications";

/**
 * Mark a PENDING order PAID and fulfil it: grant entitlements, redeem any
 * coupon, and send the purchase confirmation email.
 *
 * Idempotent — safe to call more than once for the same order (e.g. the PayPal
 * capture action calls it immediately so it works on localhost, and the webhook
 * calls it again in production as a backup). Returns `true` if this call was the
 * one that transitioned the order, `false` if it was already paid / not found.
 */
export async function fulfillOrder(
  orderId: string,
  opts?: { paymentIntentId?: string | null },
): Promise<boolean> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: { id: true, status: true, couponId: true },
  });
  if (!order || order.status === "PAID") return false;

  await db.order.update({
    where: { id: order.id },
    data: {
      status: "PAID",
      ...(opts?.paymentIntentId ? { stripePaymentIntentId: opts.paymentIntentId } : {}),
    },
  });
  await grantOrderAccess(order.id);
  if (order.couponId) await redeemCoupon(order.couponId);
  await sendPurchaseConfirmation(order.id);
  return true;
}
