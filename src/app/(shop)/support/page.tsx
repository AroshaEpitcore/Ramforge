import { Container } from "@/components/layout/container";
import { DonationWidget } from "@/features/support/components/donation-widget";
import { SupportThanks } from "@/features/support/components/support-thanks";
import { formatCurrency } from "@/lib/formatters";
import { buildMetadata } from "@/lib/seo";
import { listRecentDonations } from "@/server/queries/donations";
import { formatDistanceToNow } from "date-fns";
import { Coffee, Sparkles } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = buildMetadata({
  title: "Support us",
  description:
    "Enjoying FrameForge? Buy us a coffee — a one-time tip that helps us make more free VFX and compositing lessons.",
});

// Reads live donation data (supporter count + recent supporters).
export const dynamic = "force-dynamic";

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]?.toUpperCase() ?? "").join("") || "☕";
}

export default async function SupportPage({
  searchParams,
}: {
  searchParams: Promise<{ thanks?: string }>;
}) {
  const { thanks } = await searchParams;
  const supporters = await listRecentDonations();

  return (
    <Container className="py-10">
      {thanks && <SupportThanks />}

      {/* Donation card — full width: amount on the left, PayPal on the right */}
      <DonationWidget />

      {/* Recent supporters — below the card */}
      <section className="mt-12 space-y-4">
        <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <Sparkles className="size-5 text-primary" /> Recent supporters
        </h2>
        {supporters.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed p-10 text-center">
            <Coffee className="size-8 text-muted-foreground/60" />
            <p className="text-sm text-muted-foreground">
              No supporters yet — be the first to buy us a coffee!
            </p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {supporters.map((s) => (
              <li
                key={s.id}
                className="flex gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/30"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                  {initials(s.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-3">
                    <span className="truncate font-medium">{s.name}</span>
                    <span className="shrink-0 text-sm font-semibold text-primary tabular-nums">
                      {formatCurrency(s.amount)}
                    </span>
                  </div>
                  {s.message && (
                    <p className="mt-1 text-sm text-muted-foreground">&ldquo;{s.message}&rdquo;</p>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatDistanceToNow(new Date(s.at), { addSuffix: true })}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Container>
  );
}
