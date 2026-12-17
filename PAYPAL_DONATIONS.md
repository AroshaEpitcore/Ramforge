# PayPal Donations — "Buy us a coffee" (A to Z)

**Goal:** Let supporters donate on the `/support` page using **PayPal**, alongside the
existing Stripe "Buy us a coffee" flow.

**"Without BR" = without Braintree.** We use PayPal's own modern integration
(the PayPal JavaScript SDK buttons + the PayPal Orders v2 REST API via the
official server SDK). We do **not** use Braintree, the older PayPal gateway.
Nothing here requires a Braintree account, a "business registration" gateway, or
any third-party reseller.

> You do **not** need a registered charity. A normal PayPal **Business** account
> can receive one-off payments/tips. (A PayPal _personal_ account can receive
> money too, but the SDK "Donate"-style buttons and API need **Business**, which
> is free to upgrade to.)

---

## 0. Where things stand today (context)

The donation feature already exists and works through **Stripe**:

| Piece                           | File                                                           |
| ------------------------------- | -------------------------------------------------------------- |
| Donation form (UI)              | `src/features/support/components/donation-widget.tsx`          |
| Server action (starts checkout) | `src/features/support/actions.ts` → `createDonationCheckout()` |
| Stripe client helper            | `src/lib/stripe/server.ts`                                     |
| Stripe webhook (marks PAID)     | `src/app/api/webhooks/stripe/route.ts`                         |
| Supporters wall / stats         | `src/server/queries/donations.ts`                              |
| Support page                    | `src/app/(shop)/support/page.tsx`                              |
| DB model                        | `Donation` in `prisma/schema.prisma`                           |

Flow today: form → create `PENDING` `Donation` row → Stripe Checkout → webhook
flips it to `PAID` → supporters wall shows it.

> ⚠️ Reminder: the Stripe secret key is still a **placeholder** in local `.env`
> and in Vercel production, so Stripe donations fail until a real key is added.
> PayPal will be a second, independent payment option — adding it does not fix or
> depend on Stripe.

**This plan adds PayPal as a parallel option.** The `Donation` table, the
supporters wall, and the stats stay exactly the same — only a new "pay with
PayPal" path is added.

---

## PART A — What you (the account owner) do in PayPal

> One step at a time. Do these in order. You will end up with **3 values** we
> need: a **Client ID**, a **Secret**, and a **Webhook ID**. We start in
> **Sandbox** (fake money for testing), then repeat for **Live** at the end.

### A1. Create / log into a PayPal Developer account

1. Go to **https://developer.paypal.com/**
2. Click **Log in to Dashboard** (top right) and sign in with your normal PayPal
   login (`epitcore@gmail.com`). If the account isn't a **Business** account yet,
   PayPal will prompt you to upgrade — it's free.

### A2. Create an App (this gives the Client ID + Secret)

1. In the dashboard left menu, open **Apps & Credentials**.
2. Make sure the toggle at the top is on **Sandbox** (for now).
3. Click **Create App**.
4. Name it `FrameForge Donations` and click **Create App**.
5. On the next screen you'll see:
   - **Client ID** — copy it. (This is public/safe.)
   - **Secret** — click **Show**, then copy it. (Keep this private.)
6. Paste both somewhere safe for a moment — we'll put them in the app in Part B.

### A3. Create a Webhook (this tells our app when a payment succeeds)

1. Still inside your app's page (**Apps & Credentials → your app**), scroll to
   the **Sandbox Webhooks** section and click **Add Webhook**.
2. **Webhook URL** — enter:
   ```
   https://ramforge-fqj3.vercel.app/api/webhooks/paypal
   ```
   (Use your production site URL. For local testing see Part D.)
3. **Event types** — click **Select**, then check these two:
   - ✅ `Payment capture completed` (`PAYMENT.CAPTURE.COMPLETED`)
   - ✅ `Payment capture refunded` (`PAYMENT.CAPTURE.REFUNDED`)
4. Click **Save**.
5. PayPal now shows a **Webhook ID** (looks like `1AB23456CD789...`). **Copy it.**

✅ After Part A you should have, for **Sandbox**:

- Client ID
- Secret
- Webhook ID

---

## PART B — Environment variables

Add these to **`.env`** (local) and to **Vercel → Project `ramforge-fqj3` →
Settings → Environment Variables** (production). Also document them in
`.env.example`.

```bash
# --- PayPal (donations) -----------------------------------------------------
# sandbox for testing, live for production
PAYPAL_ENVIRONMENT=sandbox
# From Apps & Credentials → your app
NEXT_PUBLIC_PAYPAL_CLIENT_ID=paste-client-id-here
PAYPAL_CLIENT_SECRET=paste-secret-here
# From the Webhook you created
PAYPAL_WEBHOOK_ID=paste-webhook-id-here
```

Rules:

- `NEXT_PUBLIC_PAYPAL_CLIENT_ID` is **public** (it ships to the browser — that's
  expected and safe).
- `PAYPAL_CLIENT_SECRET` and `PAYPAL_WEBHOOK_ID` are **server-only** — never
  prefix them with `NEXT_PUBLIC_`.

These get wired into the validated env schema (`src/lib/env.ts`) — see C1.

---

## PART C — Code changes (developer / Claude does these)

> Install once:
>
> ```bash
> pnpm add @paypal/react-paypal-js @paypal/paypal-server-sdk
> ```
>
> `@paypal/react-paypal-js` renders the PayPal buttons in the browser.
> `@paypal/paypal-server-sdk` is the official server SDK (Orders v2, OAuth token
> handling built in) — **this is the "no Braintree" path.**

### C1. Register the env vars — `src/lib/env.ts`

Add to the `server` block:

```ts
PAYPAL_ENVIRONMENT: z.enum(["sandbox", "live"]).default("sandbox"),
PAYPAL_CLIENT_SECRET: z.string().min(1).default("paypal-secret-not-set"),
PAYPAL_WEBHOOK_ID: z.string().min(1).default("paypal-webhook-id-not-set"),
```

Add to the `client` block:

```ts
NEXT_PUBLIC_PAYPAL_CLIENT_ID: z.string().min(1).default("paypal-client-id-not-set"),
```

…and mirror each one in the `runtimeEnv` map at the bottom (same pattern as the
Stripe keys). Follow the existing placeholder-default convention so the app
still builds before real keys are set.

### C2. PayPal server client — `src/lib/paypal/server.ts` (new)

Mirror the shape of `src/lib/stripe/server.ts`:

```ts
import "server-only";
import { env } from "@/lib/env";
import { siteConfig } from "@/config/site";
import { Client, Environment, OrdersController } from "@paypal/paypal-server-sdk";

const client = new Client({
  clientCredentialsAuthCredentials: {
    oAuthClientId: env.NEXT_PUBLIC_PAYPAL_CLIENT_ID,
    oAuthClientSecret: env.PAYPAL_CLIENT_SECRET,
  },
  environment: env.PAYPAL_ENVIRONMENT === "live" ? Environment.Production : Environment.Sandbox,
});

const orders = new OrdersController(client);

/** Create a PayPal order for a donation. Amount is in MINOR units (cents). */
export async function createPaypalOrder(input: { amountMinor: number; donationId: string }) {
  const value = (input.amountMinor / 100).toFixed(2); // PayPal wants major units
  const { result } = await orders.createOrder({
    body: {
      intent: "CAPTURE",
      purchaseUnits: [
        {
          customId: input.donationId, // echoed back on the webhook
          amount: { currencyCode: siteConfig.currency, value },
          description: `Buy ${siteConfig.name} a coffee`,
        },
      ],
    },
  });
  return { orderId: result.id! };
}

/** Capture an approved PayPal order. */
export async function capturePaypalOrder(orderId: string) {
  const { result } = await orders.captureOrder({ id: orderId });
  return result; // result.status === "COMPLETED" on success
}
```

### C3. Server actions — `src/features/support/actions.ts`

Add two actions next to `createDonationCheckout`:

- `createDonationPaypalOrder(raw)` — validate with the existing `donationSchema`,
  create the `PENDING` `Donation` row (exactly like the Stripe action does),
  call `createPaypalOrder({ amountMinor, donationId })`, store the returned
  order id in `Donation.stripeCheckoutId`-equivalent (see C6 for the field), and
  return `{ orderId }`.
- `capturePaypalDonation(orderId)` — call `capturePaypalOrder(orderId)`. (The
  **webhook** is the source of truth that flips the row to `PAID`; capturing here
  just completes the PayPal-side transaction.)

Reuse the same `fail()` helper and `nullify()` and never surface raw PayPal
errors to the client (same rule as the Stripe action).

### C4. Webhook receiver — `src/app/api/webhooks/paypal/route.ts` (new)

Mirror `src/app/api/webhooks/stripe/route.ts`:

1. Read the **raw** request body as text (needed for verification).
2. Verify the event using PayPal's **verify-webhook-signature** API with
   `env.PAYPAL_WEBHOOK_ID` and the incoming headers:
   `paypal-transmission-id`, `paypal-transmission-time`, `paypal-cert-url`,
   `paypal-auth-algo`, `paypal-transmission-sig`. Reject with 400 if it doesn't
   verify.
3. Dedupe by event id using the existing `ProcessedWebhookEvent` table
   (`provider: "paypal"`).
4. On `PAYMENT.CAPTURE.COMPLETED`: read the donation id from the resource's
   `custom_id` (the `customId` we set in C2), find the `PENDING` `Donation`,
   and flip it to `PAID` + set `paidAt` (same update the Stripe webhook does).
5. On `PAYMENT.CAPTURE.REFUNDED`: optionally mark the donation refunded.
6. Return `200 { received: true }` so PayPal stops retrying; return `500` on a
   handler error so PayPal retries (keep the update idempotent).

### C5. UI — `src/features/support/components/donation-widget.tsx`

- Wrap the app (or the support page) in `PayPalScriptProvider` with
  `clientId={env.NEXT_PUBLIC_PAYPAL_CLIENT_ID}` and `currency={siteConfig.currency}`.
- Under the existing Stripe **Support** button, add a small "or" divider and the
  `<PayPalButtons />`:
  - `createOrder` → calls the `createDonationPaypalOrder` server action with the
    current amount/name/message, returns the `orderId`.
  - `onApprove` → calls `capturePaypalDonation(orderId)`, then
    `window.location.assign("/support?thanks=1")` (same thank-you page Stripe uses).
  - Disable the buttons while `!validAmount` (reuse the existing `validAmount`).
- Update the footer line to mention both: _"Secure payment via Stripe or PayPal."_

### C6. Database — `prisma/schema.prisma`

The `Donation` model already stores `status`, `amount`, `paidAt`, etc. Add a
PayPal order id column so the webhook can find the row and we avoid reusing the
Stripe-named fields:

```prisma
paypalOrderId  String?
```

Then create the migration:

```bash
pnpm prisma migrate dev --name add_paypal_order_id
```

(`stripeCheckoutId` / `stripePaymentIntentId` stay for Stripe; PayPal uses its
own column. The `custom_id` on the PayPal order carries `Donation.id`, so the
webhook can also match purely on that.)

### C7. `.env.example`

Add the PayPal block from Part B (with `replace-with-...` placeholders) so the
next person knows the variables exist.

---

## PART D — Test in Sandbox (no real money)

1. Put the **Sandbox** Client ID / Secret / Webhook ID into local `.env`
   (`PAYPAL_ENVIRONMENT=sandbox`).
2. PayPal gives you free **Sandbox test accounts** at
   **developer.paypal.com → Testing Tools → Sandbox Accounts** — there's a test
   _buyer_ account with a fake email + password and fake balance.
3. **Local webhook testing:** PayPal can't reach `localhost`. Either:
   - deploy a Vercel **preview** and point a sandbox webhook at that preview URL, or
   - use a tunnel (e.g. `ngrok http 3000`) and set the sandbox webhook URL to the
     tunnel's `https://…/api/webhooks/paypal`.
4. Run `pnpm dev`, open `/support`, pick an amount, click the **PayPal** button,
   log in with the **sandbox buyer** account, approve.
5. Confirm:
   - the PayPal popup completes and you land on `/support?thanks=1`;
   - the webhook fires (PayPal dashboard → your webhook → **Event logs** shows a
     `200`);
   - a new row appears on the **Recent supporters** wall with status `PAID`.

---

## PART E — Go live (real money)

1. In **developer.paypal.com**, flip the top toggle from **Sandbox** to **Live**.
2. Repeat **A2** and **A3** on the **Live** side to get a **Live** Client ID,
   Secret, and Webhook ID (Live webhook URL = your real
   `https://ramforge-fqj3.vercel.app/api/webhooks/paypal`).
3. In **Vercel → ramforge-fqj3 → Settings → Environment Variables**, set the
   **Production** values:
   - `PAYPAL_ENVIRONMENT=live`
   - `NEXT_PUBLIC_PAYPAL_CLIENT_ID` = Live Client ID
   - `PAYPAL_CLIENT_SECRET` = Live Secret
   - `PAYPAL_WEBHOOK_ID` = Live Webhook ID
4. Redeploy. Do one small **real** $1 donation end-to-end to confirm, then (if you
   want) refund it from your PayPal account.

---

## Checklist

**You (PayPal dashboard):**

- [ ] A2 — Sandbox Client ID + Secret copied
- [ ] A3 — Sandbox Webhook created + Webhook ID copied
- [ ] E1–E2 — Live Client ID + Secret + Webhook ID (when ready to launch)

**Developer / Claude (code):**

- [ ] `pnpm add @paypal/react-paypal-js @paypal/paypal-server-sdk`
- [ ] C1 env vars in `src/lib/env.ts`
- [ ] C2 `src/lib/paypal/server.ts`
- [ ] C3 server actions in `src/features/support/actions.ts`
- [ ] C4 webhook `src/app/api/webhooks/paypal/route.ts`
- [ ] C5 PayPal button in `donation-widget.tsx`
- [ ] C6 `paypalOrderId` column + migration
- [ ] C7 `.env.example` updated

**Env (local `.env` + Vercel production):**

- [ ] `PAYPAL_ENVIRONMENT`
- [ ] `NEXT_PUBLIC_PAYPAL_CLIENT_ID`
- [ ] `PAYPAL_CLIENT_SECRET`
- [ ] `PAYPAL_WEBHOOK_ID`

---

## Notes & decisions

- **No Braintree.** Integration is PayPal-native: `@paypal/react-paypal-js`
  (buttons) + `@paypal/paypal-server-sdk` (Orders v2, server-side create +
  capture). Credentials are OAuth client-credentials handled by the SDK.
- **Stripe stays.** PayPal is added as a second button; the `Donation` table,
  supporters wall, and stats are shared and unchanged.
- **Amounts:** our code stores minor units (cents); PayPal's API wants major
  units as a string (e.g. `"5.00"`) — convert in `src/lib/paypal/server.ts`.
- **Source of truth for PAID** is the verified webhook, exactly like Stripe — the
  client-side capture call is a convenience, not the trust boundary.
- Currency comes from `siteConfig.currency`. Confirm PayPal supports it in your
  account region before go-live.

### Sources (research, Dec 2026)

- [PayPal — Build a checkout with Next.js](https://developer.paypal.com/guides/nextjs-checkout)
- [@paypal/react-paypal-js — npm](https://www.npmjs.com/package/@paypal/react-paypal-js)
- [PayPal Webhook Guide — Setup, Verify & Monitor (2026)](https://webhook.sdnbros.app/learn/paypal-webhooks)
- [How to Secure and Verify PayPal Webhooks](https://hookdeck.com/webhooks/platforms/how-to-secure-and-verify-paypal-webhooks-with-hookdeck)
