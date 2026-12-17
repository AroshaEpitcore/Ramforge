import { Container } from "@/components/layout/container";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { OrderPaypalCheckout } from "@/features/commerce/components/order-paypal-checkout";
import { isPaypalConfigured } from "@/lib/paypal/server";
import { formatCurrency } from "@/lib/formatters";
import { buildMetadata } from "@/lib/seo";
import { getCurrentUser } from "@/server/current-user";
import { db } from "@/server/db";
import { Info, Lock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

export const metadata: Metadata = buildMetadata({ title: "Checkout" });
export const dynamic = "force-dynamic";

function itemLabel(item: {
  course: { title: string } | null;
  bundle: { title: string } | null;
  video: { title: string } | null;
  type: string;
  rentalDays: number | null;
}): string {
  const base = item.course?.title ?? item.bundle?.title ?? item.video?.title ?? "Item";
  if (item.type === "RENTAL" && item.rentalDays) return `${base} (${item.rentalDays}-day rental)`;
  return base;
}

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: Promise<{ order?: string }>;
}) {
  const { order: orderId } = await searchParams;

  if (!orderId) {
    return (
      <Container className="max-w-xl py-12">
        <EmptyState />
      </Container>
    );
  }

  const user = await getCurrentUser();
  if (!user) redirect(`/login?callbackUrl=${encodeURIComponent(`/checkout?order=${orderId}`)}`);

  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      userId: true,
      status: true,
      subtotal: true,
      taxTotal: true,
      total: true,
      items: {
        select: {
          id: true,
          type: true,
          rentalDays: true,
          unitPrice: true,
          course: { select: { title: true } },
          bundle: { select: { title: true } },
          video: { select: { title: true } },
        },
      },
    },
  });

  if (!order || order.userId !== user.id) {
    return (
      <Container className="max-w-xl py-12">
        <EmptyState />
      </Container>
    );
  }

  // Already paid → straight to the confirmation page.
  if (order.status === "PAID") redirect(`/order-confirmation?order=${order.id}`);

  const paypalReady = isPaypalConfigured();

  return (
    <Container className="max-w-xl py-10">
      <div className="mb-6 space-y-1">
        <p className="text-xs font-semibold tracking-[0.2em] text-primary uppercase">Checkout</p>
        <h1 className="text-2xl font-semibold tracking-tight">Complete your purchase</h1>
      </div>

      <Card>
        <CardContent className="space-y-5">
          {/* Order summary */}
          <ul className="divide-y">
            {order.items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-3 first:pt-0">
                <span className="min-w-0 text-sm font-medium">{itemLabel(item)}</span>
                <span className="shrink-0 text-sm tabular-nums">
                  {formatCurrency(item.unitPrice)}
                </span>
              </li>
            ))}
          </ul>

          <div className="space-y-1.5 border-t pt-4 text-sm">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatCurrency(order.subtotal)}</span>
            </div>
            {order.taxTotal > 0 && (
              <div className="flex justify-between text-muted-foreground">
                <span>VAT</span>
                <span className="tabular-nums">{formatCurrency(order.taxTotal)}</span>
              </div>
            )}
            <div className="flex justify-between pt-1 text-base font-semibold">
              <span>Total</span>
              <span className="tabular-nums">{formatCurrency(order.total)}</span>
            </div>
          </div>

          {/* Payment */}
          <div className="border-t pt-5">
            {paypalReady ? (
              <>
                <OrderPaypalCheckout orderId={order.id} />
                <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
                  <Lock className="size-3.5" /> Secure payment via PayPal · pay with PayPal or a
                  card
                </p>
              </>
            ) : (
              <Alert variant="info">
                <Info />
                <AlertTitle>Payments aren’t connected yet</AlertTitle>
                <AlertDescription>
                  PayPal isn’t configured on this site yet, so checkout can’t be completed. Please
                  try again later.
                </AlertDescription>
              </Alert>
            )}
          </div>

          <p className="text-center text-xs text-muted-foreground">
            By paying you agree your access begins immediately and you waive your 14-day right to
            cancel.
          </p>
        </CardContent>
      </Card>
    </Container>
  );
}

function EmptyState() {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 py-10 text-center">
        <h1 className="text-xl font-semibold">We couldn’t find that order</h1>
        <p className="text-sm text-muted-foreground">
          This checkout link is invalid or has expired.
        </p>
        <Button asChild variant="outline">
          <Link href="/courses">Browse courses</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
