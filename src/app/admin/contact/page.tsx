import { PageHeader } from "@/components/layout/page-header";
import { ContactInbox } from "@/features/admin/components/contact-inbox";
import { requirePermission } from "@/lib/rbac";
import { buildMetadata } from "@/lib/seo";
import { listContactMessagesForAdmin } from "@/server/queries/contact";
import { getCurrentUser } from "@/server/current-user";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = buildMetadata({ title: "Messages" });

export default async function AdminContactPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?callbackUrl=/admin/contact");
  requirePermission(user, "contact:manage");

  const messages = await listContactMessagesForAdmin();

  return (
    <div className="space-y-6">
      <PageHeader title="Messages" description="Submissions from the contact form." />
      <ContactInbox messages={messages} />
    </div>
  );
}
