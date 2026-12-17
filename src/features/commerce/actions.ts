"use server";

import { siteConfig } from "@/config/site";
import { env } from "@/lib/env";
import { capturePaypalOrder, createPaypalOrder, isPaypalConfigured } from "@/lib/paypal/server";
import { db } from "@/server/db";
import { requireCurrentUser } from "@/server/current-user";
import { validateCoupon } from "@/server/services/coupons";
import { fulfillOrder } from "@/server/services/orders";
import { getVatRatePercent, isPaymentsEnabled } from "@/server/services/settings";
import type { ActionResult } from "@/types";
import { z } from "zod";

const buySchema = z.object({
  id: z.string().min(1),
  waiverConsent: z.boolean().refine((v) => v === true, "You must accept the terms to continue."),
  couponCode: z.string().trim().optional(),
  /** Video only: rent for the configured window instead of buying. */
  rental: z.boolean().optional(),
});

const previewSchema = z.object({
  kind: z.enum(["course", "video", "bundle"]),
  id: z.string().min(1),
  code: z.string().trim().min(1),
});

function fail(error: string, fieldErrors?: Record<string, string[]>): ActionResult<never> {
  return { ok: false, error, fieldErrors };
}

const base = () => env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");

async function startCheckout(opts: {
  kind: "course" | "video" | "bundle";
  id: string;
  title: string;
  subtotal: number;
  finalPrice: number;
  couponId?: string;
  userId: string;
  userEmail: string;
  cancelPath: string;
  entitlementType?: "STREAM" | "RENTAL" | "DOWNLOAD";
  rentalDays?: number;
}): Promise<ActionResult<{ url: string }>> {
  const vatRate = await getVatRatePercent();
  const taxTotal = vatRate > 0 ? Math.round((opts.finalPrice * vatRate) / 100) : 0;
  const grandTotal = opts.finalPrice + taxTotal;

  const order = await db.order.create({
    data: {
      userId: opts.userId,
      status: "PENDING",
      subtotal: opts.subtotal,
      taxTotal,
      total: grandTotal,
      currency: siteConfig.currency,
      couponId: opts.couponId ?? null,
      waiverConsent: true,
      waiverConsentAt: new Date(),
      items: {
        create: {
          type: opts.entitlementType ?? "STREAM",
          rentalDays: opts.rentalDays ?? null,
          unitPrice: opts.subtotal,
          quantity: 1,
          ...(opts.kind === "course"
            ? { courseId: opts.id }
            : opts.kind === "bundle"
              ? { bundleId: opts.id }
              : { videoId: opts.id }),
        },
      },
    },
    select: { id: true },
  });

  // Free after discount → grant immediately, no payment needed.
  if (grandTotal <= 0) {
    await fulfillOrder(order.id);
    return { ok: true, data: { url: `${base()}/order-confirmation?order=${order.id}` } };
  }

  // Paid → send the buyer to the in-app PayPal checkout page for this order.
  return { ok: true, data: { url: `${base()}/checkout?order=${order.id}` } };
}

/**
 * PayPal store checkout — step 1 of 2. Creates a PayPal order for a PENDING
 * Order that belongs to the current user, tagged with `order:<id>` via
 * `custom_id`. Returns the PayPal order id for the PayPal Buttons to approve.
 */
export async function createOrderPaypalPayment(
  orderId: string,
): Promise<ActionResult<{ orderId: string }>> {
  if (!orderId || typeof orderId !== "string") return fail("Missing order.");
  try {
    if (!isPaypalConfigured()) return fail("PayPal isn’t connected yet.");
    const user = await requireCurrentUser();
    const order = await db.order.findUnique({
      where: { id: orderId },
      select: { id: true, userId: true, status: true, total: true },
    });
    if (!order || order.userId !== user.id) return fail("Order not found.");
    if (order.status === "PAID") return fail("This order is already paid.");
    if (order.total <= 0) return fail("Nothing to pay on this order.");

    const { orderId: paypalOrderId } = await createPaypalOrder({
      amountMinor: order.total,
      customId: `order:${order.id}`,
      description: `${siteConfig.name} order #${order.id.slice(0, 8)}`,
    });
    return { ok: true, data: { orderId: paypalOrderId } };
  } catch (e) {
    if (e instanceof Error && e.message === "UNAUTHENTICATED")
      return fail("Please sign in to pay.");
    console.error("createOrderPaypalPayment failed", e);
    return fail("Could not start the PayPal payment. Please try again.");
  }
}

/**
 * PayPal store checkout — step 2 of 2. Captures the approved order, reads our
 * Order id back from `custom_id`, and fulfils it (mark PAID + grant access +
 * send email) right away so it works on localhost. The webhook repeats this in
 * production as an idempotent backup. Returns our Order id for the redirect.
 */
export async function captureOrderPaypalPayment(
  paypalOrderId: string,
): Promise<ActionResult<{ orderId: string }>> {
  if (!paypalOrderId || typeof paypalOrderId !== "string") return fail("Missing PayPal order id.");
  try {
    const result = await capturePaypalOrder(paypalOrderId);
    const customId = result.customId ?? "";
    const orderId = customId.startsWith("order:") ? customId.slice("order:".length) : null;
    // The order status is "COMPLETED" even for a declined card — only the capture
    // status tells us money actually moved, so gate fulfilment on that.
    if (result.captureStatus !== "COMPLETED" || !orderId) {
      return fail(
        "Your card was declined or the payment didn’t go through. Please try another card.",
      );
    }
    await fulfillOrder(orderId);
    return { ok: true, data: { orderId } };
  } catch (e) {
    console.error("captureOrderPaypalPayment failed", e);
    return fail("Could not confirm the PayPal payment. Please try again later.");
  }
}

/** Validate a coupon against a course/video and return the resulting price. */
export async function previewCoupon(
  raw: unknown,
): Promise<ActionResult<{ discount: number; finalPrice: number; originalPrice: number }>> {
  const parsed = previewSchema.safeParse(raw);
  if (!parsed.success) return fail("Enter a coupon code.");
  const { kind, id, code } = parsed.data;
  try {
    const sel = { where: { id }, select: { price: true, salePrice: true } };
    const row =
      kind === "course"
        ? await db.course.findUnique(sel)
        : kind === "bundle"
          ? await db.bundle.findUnique(sel)
          : await db.video.findUnique(sel);
    const price = row ? (row.salePrice ?? row.price) : null;
    if (price == null) return fail("Item not found.");

    const res = await validateCoupon(code, price);
    if (!res.ok) return fail(res.error);
    return {
      ok: true,
      data: { discount: res.discount, finalPrice: res.finalPrice, originalPrice: price },
    };
  } catch {
    return fail("Could not apply the coupon.");
  }
}

async function resolveCoupon(
  code: string | undefined,
  price: number,
): Promise<{ ok: true; couponId?: string; finalPrice: number } | { ok: false; error: string }> {
  if (!code || !code.trim()) return { ok: true, finalPrice: price };
  const res = await validateCoupon(code, price);
  if (!res.ok) return { ok: false, error: res.error };
  return { ok: true, couponId: res.couponId, finalPrice: res.finalPrice };
}

/** Begin purchase of a paid course → returns a URL to redirect to. */
export async function buyCourse(raw: unknown): Promise<ActionResult<{ url: string }>> {
  const parsed = buySchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      "Please accept the terms to continue.",
      z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    );
  }
  try {
    if (!(await isPaymentsEnabled())) return fail("Payments are not enabled yet.");

    const course = await db.course.findUnique({
      where: { id: parsed.data.id },
      select: { id: true, title: true, slug: true, price: true, salePrice: true, status: true },
    });
    if (!course || course.status !== "PUBLISHED") return fail("Course not found.");

    const price = course.salePrice ?? course.price;
    if (price <= 0) return fail("This course is free.");

    const user = await requireCurrentUser();
    const owned = await db.purchase.findFirst({
      where: { userId: user.id, courseId: course.id, revokedAt: null },
      select: { id: true },
    });
    if (owned) return fail("You already own this course.");

    const coupon = await resolveCoupon(parsed.data.couponCode, price);
    if (!coupon.ok) return fail(coupon.error, { couponCode: [coupon.error] });

    return await startCheckout({
      kind: "course",
      id: course.id,
      title: course.title,
      subtotal: price,
      finalPrice: coupon.finalPrice,
      couponId: coupon.couponId,
      userId: user.id,
      userEmail: user.email,
      cancelPath: `/courses/${course.slug}`,
    });
  } catch (e) {
    if (e instanceof Error && e.message === "UNAUTHENTICATED")
      return fail("Please sign in to buy.");
    return fail("Could not start checkout. Please try again.");
  }
}

/** Begin purchase of a paid standalone video. */
export async function buyVideo(raw: unknown): Promise<ActionResult<{ url: string }>> {
  const parsed = buySchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      "Please accept the terms to continue.",
      z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    );
  }
  try {
    if (!(await isPaymentsEnabled())) return fail("Payments are not enabled yet.");

    const video = await db.video.findUnique({
      where: { id: parsed.data.id },
      select: {
        id: true,
        title: true,
        slug: true,
        price: true,
        salePrice: true,
        status: true,
        accessMode: true,
        rentalDays: true,
        rentalPrice: true,
      },
    });
    if (!video || video.status !== "PUBLISHED" || video.accessMode === "FREE") {
      return fail("Video not found.");
    }

    const rental = Boolean(parsed.data.rental);
    if (rental && (!video.rentalDays || !video.rentalPrice)) {
      return fail("This video isn't available to rent.");
    }
    const price = rental ? video.rentalPrice! : (video.salePrice ?? video.price);
    if (price <= 0) return fail("This video is free.");

    const user = await requireCurrentUser();
    const owned = await db.purchase.findFirst({
      where: {
        userId: user.id,
        videoId: video.id,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      select: { id: true },
    });
    if (owned) return fail("You already have access to this video.");

    const coupon = await resolveCoupon(parsed.data.couponCode, price);
    if (!coupon.ok) return fail(coupon.error, { couponCode: [coupon.error] });

    return await startCheckout({
      kind: "video",
      id: video.id,
      title: rental ? `${video.title} (${video.rentalDays}-day rental)` : video.title,
      subtotal: price,
      finalPrice: coupon.finalPrice,
      couponId: coupon.couponId,
      userId: user.id,
      userEmail: user.email,
      cancelPath: `/video/${video.slug}`,
      entitlementType: rental ? "RENTAL" : "STREAM",
      rentalDays: rental ? (video.rentalDays ?? undefined) : undefined,
    });
  } catch (e) {
    if (e instanceof Error && e.message === "UNAUTHENTICATED")
      return fail("Please sign in to buy.");
    return fail("Could not start checkout. Please try again.");
  }
}

/** Begin purchase of a bundle → grants access to every included video. */
export async function buyBundle(raw: unknown): Promise<ActionResult<{ url: string }>> {
  const parsed = buySchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      "Please accept the terms to continue.",
      z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    );
  }
  try {
    if (!(await isPaymentsEnabled())) return fail("Payments are not enabled yet.");

    const bundle = await db.bundle.findUnique({
      where: { id: parsed.data.id },
      select: {
        id: true,
        title: true,
        slug: true,
        price: true,
        salePrice: true,
        status: true,
        _count: { select: { videos: true } },
      },
    });
    if (!bundle || bundle.status !== "PUBLISHED" || bundle._count.videos === 0) {
      return fail("Bundle not found.");
    }

    const price = bundle.salePrice ?? bundle.price;
    if (price <= 0) return fail("This bundle is free.");

    const user = await requireCurrentUser();
    const coupon = await resolveCoupon(parsed.data.couponCode, price);
    if (!coupon.ok) return fail(coupon.error, { couponCode: [coupon.error] });

    return await startCheckout({
      kind: "bundle",
      id: bundle.id,
      title: bundle.title,
      subtotal: price,
      finalPrice: coupon.finalPrice,
      couponId: coupon.couponId,
      userId: user.id,
      userEmail: user.email,
      cancelPath: `/bundles/${bundle.slug}`,
    });
  } catch (e) {
    if (e instanceof Error && e.message === "UNAUTHENTICATED")
      return fail("Please sign in to buy.");
    return fail("Could not start checkout. Please try again.");
  }
}
