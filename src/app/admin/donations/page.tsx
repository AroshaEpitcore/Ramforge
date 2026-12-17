import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requirePermission } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { listAllDonations } from "@/server/queries/admin-ops";
import { getCurrentUser } from "@/server/current-user";
import { Coffee } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = buildMetadata({ title: "Donations" });
export const dynamic = "force-dynamic";

export default async function AdminDonationsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?callbackUrl=/admin/donations");
  requirePermission(user, "orders:read");

  const donations = await listAllDonations();
  const paid = donations.filter((d) => d.status === "PAID");
  const totalRaised = paid.reduce((sum, d) => sum + d.amount, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Donations" description="“Buy us a coffee” tips from supporters." />

      {donations.length === 0 ? (
        <EmptyState
          icon={<Coffee />}
          title="No donations yet"
          description="Supporter tips will appear here."
        />
      ) : (
        <>
          {/* Summary */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border bg-card p-4">
              <p className="text-sm text-muted-foreground">Total raised</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{formatCurrency(totalRaised)}</p>
            </div>
            <div className="rounded-lg border bg-card p-4">
              <p className="text-sm text-muted-foreground">Paid supporters</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{paid.length}</p>
            </div>
          </div>

          <div className="rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Supporter</TableHead>
                  <TableHead>Message</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {donations.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="font-medium">{d.supporter}</TableCell>
                    <TableCell className="max-w-xs truncate text-muted-foreground">
                      {d.message ?? "—"}
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">
                      {formatCurrency(d.amount)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={d.status === "PAID" ? "success" : "muted"}>
                        {d.status === "PAID" ? "Paid" : "Pending"}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {formatDate(d.date)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
