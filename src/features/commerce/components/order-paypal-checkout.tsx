"use client";

import { captureOrderPaypalPayment, createOrderPaypalPayment } from "@/features/commerce/actions";
import { env } from "@/lib/env";
import { FUNDING, PayPalButtons, PayPalScriptProvider } from "@paypal/react-paypal-js";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

const CURRENCY = "USD";

/**
 * In-page PayPal checkout for a single PENDING store order. Mirrors the donation
 * widget: createOrder → server action that makes the PayPal order; onApprove →
 * capture + fulfil, then redirect to the order-confirmation page.
 */
export function OrderPaypalCheckout({ orderId }: { orderId: string }) {
  const [processing, setProcessing] = useState(false);
  const router = useRouter();

  // Shared handlers so the PayPal and Card buttons can each be their own
  // single-funding button (no white iframe canvas between stacked buttons).
  const payHandlers = {
    disabled: processing,
    createOrder: async () => {
      const res = await createOrderPaypalPayment(orderId);
      if (!res.ok) {
        toast.error("Could not start the payment", { description: res.error });
        throw new Error(res.error);
      }
      return res.data.orderId;
    },
    onApprove: async (data: { orderID: string }) => {
      setProcessing(true);
      const res = await captureOrderPaypalPayment(data.orderID);
      if (!res.ok) {
        setProcessing(false);
        toast.error("Payment not completed", { description: res.error });
        return;
      }
      router.push(`/order-confirmation?order=${res.data.orderId}`);
      router.refresh();
    },
    onCancel: () => setProcessing(false),
    onError: (err: Record<string, unknown>) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (/window is closed/i.test(msg)) return; // benign popup-close
      console.error("PayPal error", err);
      toast.error("Something went wrong with PayPal. Please try again.");
    },
  };

  return (
    <PayPalScriptProvider
      options={{
        clientId: env.NEXT_PUBLIC_PAYPAL_CLIENT_ID,
        currency: CURRENCY,
        intent: "capture",
        components: "buttons",
      }}
    >
      {/* Two separate single-funding buttons → each in its own transparent
          iframe, so there's no white canvas between them. */}
      <div className="flex flex-col gap-2">
        <PayPalButtons
          fundingSource={FUNDING.PAYPAL}
          style={{ shape: "rect", label: "paypal", height: 45 }}
          {...payHandlers}
        />
        <PayPalButtons
          fundingSource={FUNDING.CARD}
          style={{ shape: "rect", height: 45 }}
          {...payHandlers}
        />
      </div>
    </PayPalScriptProvider>
  );
}
