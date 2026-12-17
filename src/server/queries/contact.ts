import "server-only";

import { db } from "@/server/db";

export interface AdminContactRow {
  id: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  read: boolean;
  createdAt: string;
}

/** All contact-form submissions for the admin inbox (unread first, then newest). */
export async function listContactMessagesForAdmin(): Promise<AdminContactRow[]> {
  const rows = await db.contactMessage.findMany({
    orderBy: [{ read: "asc" }, { createdAt: "desc" }],
  });
  return rows.map((m) => ({
    id: m.id,
    name: m.name,
    email: m.email,
    subject: m.subject,
    message: m.message,
    read: m.read,
    createdAt: m.createdAt.toISOString(),
  }));
}
