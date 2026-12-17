"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { capturePaypalDonation, createDonationPaypalOrder } from "@/features/support/actions";
import { env } from "@/lib/env";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { FUNDING, PayPalButtons, PayPalScriptProvider } from "@paypal/react-paypal-js";
import { Coffee, Lock, ShieldCheck, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

const COFFEE_PRICE_MINOR = 500; // $5 per coffee
const PRESETS = [1, 3, 5]; // number of coffees
const CURRENCY = "USD";

const paypalConfigured = env.NEXT_PUBLIC_PAYPAL_CLIENT_ID !== "paypal-client-id-not-set";

export function DonationWidget() {
  const [count, setCount] = useState<number>(1);
  const [custom, setCustom] = useState(""); // dollars, empty = use preset
  const [name, setName] = useState("");
  const [message, setMessage] = useState("");
  const [processing, setProcessing] = useState(false);
  const router = useRouter();

  const customMinor = custom.trim() ? Math.round(Number(custom) * 100) : 0;
  const usingCustom = customMinor > 0;
  const amountMinor = usingCustom ? customMinor : count * COFFEE_PRICE_MINOR;
  const validAmount = Number.isFinite(amountMinor) && amountMinor >= 100;

  // Hold the latest form values in a ref so the PayPal buttons can read fresh
  // data in createOrder WITHOUT re-rendering on every keystroke (re-rendering the
  // buttons mid-flight causes PayPal's "Window is closed" error).
  const latest = useRef({ amountMinor, name, message });
  useEffect(() => {
    latest.current = { amountMinor, name, message };
  }, [amountMinor, name, message]);

  // Shared PayPal handlers — reused by the PayPal and Card buttons so each can be
  // its own single-funding button (no white iframe canvas between stacked buttons).
  const payHandlers = {
    disabled: processing,
    createOrder: async () => {
      const { amountMinor: amt, name: nm, message: msg } = latest.current;
      const res = await createDonationPaypalOrder({
        amountMinor: amt,
        supporterName: nm.trim() || undefined,
        message: msg.trim() || undefined,
      });
      if (!res.ok) {
        toast.error("Could not start the payment", { description: res.error });
        throw new Error(res.error);
      }
      return res.data.orderId;
    },
    onApprove: async (data: { orderID: string }) => {
      setProcessing(true);
      const res = await capturePaypalDonation(data.orderID);
      if (!res.ok) {
        setProcessing(false);
        toast.error("Payment not completed", { description: res.error });
        return;
      }
      router.push("/support?thanks=1");
      router.refresh(); // re-fetch the supporters wall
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
    <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
      {/* Header */}
      <div className="border-b bg-gradient-to-b from-primary/10 to-transparent px-6 py-5">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-full bg-primary/15">
            <Coffee className="size-5 text-primary" />
          </span>
          <div>
            <h2 className="text-lg leading-tight font-semibold">Buy us a coffee</h2>
            <p className="text-xs text-muted-foreground">One-time tip · No account needed</p>
          </div>
        </div>
      </div>

      <div className="grid gap-0 md:grid-cols-2">
        {/* LEFT — choose amount & details */}
        <div className="space-y-5 px-6 py-5 md:border-r">
          <div>
            <p className="mb-2 text-sm font-medium">Choose an amount</p>
            <div className="grid grid-cols-3 gap-2">
              {PRESETS.map((n) => {
                const selected = !usingCustom && count === n;
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setCount(n);
                      setCustom("");
                    }}
                    className={cn(
                      "flex flex-col items-center gap-1.5 rounded-md border-2 p-3 transition-colors",
                      selected
                        ? "border-primary bg-primary/10"
                        : "border-border hover:border-primary/40 hover:bg-accent/40",
                    )}
                  >
                    <span className="flex" aria-hidden>
                      {Array.from({ length: n }).map((_, i) => (
                        <Coffee key={i} className="size-4 text-primary" />
                      ))}
                    </span>
                    <span className="text-sm font-semibold tabular-nums">
                      {formatCurrency(n * COFFEE_PRICE_MINOR)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="custom-amount" className="text-xs text-muted-foreground">
              Or enter your own amount
            </Label>
            <div className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">
                $
              </span>
              <Input
                id="custom-amount"
                type="number"
                min="1"
                step="1"
                inputMode="decimal"
                placeholder="20"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                className="pl-7"
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="supporter-name" className="text-xs text-muted-foreground">
              Your name <span className="opacity-60">(optional)</span>
            </Label>
            <Input
              id="supporter-name"
              placeholder="Jane"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="supporter-message" className="text-xs text-muted-foreground">
              Say something nice <span className="opacity-60">(optional)</span>
            </Label>
            <Textarea
              id="supporter-message"
              rows={2}
              maxLength={280}
              placeholder="Love the tutorials!"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between rounded-md bg-muted/60 px-4 py-3">
            <span className="text-sm text-muted-foreground">You&rsquo;re giving</span>
            <span className="text-2xl font-bold tabular-nums">
              {validAmount ? formatCurrency(amountMinor) : "—"}
            </span>
          </div>
        </div>

        {/* RIGHT — pay with PayPal */}
        <div className="flex flex-col gap-5 px-6 py-5">
          <p className="text-sm font-medium">Pay securely</p>

          <div className="flex-1">
            {!paypalConfigured ? (
              <div className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                PayPal isn&rsquo;t connected yet. Add your PayPal keys to enable donations.
              </div>
            ) : !validAmount ? (
              <div className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
                Choose or enter an amount of at least $1 to continue.
              </div>
            ) : (
              <PayPalScriptProvider
                options={{
                  clientId: env.NEXT_PUBLIC_PAYPAL_CLIENT_ID,
                  currency: CURRENCY,
                  intent: "capture",
                  components: "buttons",
                }}
              >
                {/* Two separate single-funding buttons so each renders in its own
                    transparent iframe — no white canvas between them. */}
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
            )}
          </div>

          <div className="flex items-center justify-center gap-4 border-t pt-4 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <Lock className="size-3.5" /> Secure
            </span>
            <span className="flex items-center gap-1">
              <ShieldCheck className="size-3.5" /> Via PayPal
            </span>
            <span className="flex items-center gap-1">
              <Zap className="size-3.5" /> No account
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
