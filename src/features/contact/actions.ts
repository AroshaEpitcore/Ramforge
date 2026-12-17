"use server";

import { contactSchema } from "@/features/contact/schemas";
import { ForbiddenError, requirePermission } from "@/lib/rbac";
import { db } from "@/server/db";
import { requireCurrentUser } from "@/server/current-user";
import type { ActionResult } from "@/types";
import { revalidatePath } from "next/cache";
import { z } from "zod";

function fail(error: string, fieldErrors?: Record<string, string[]>): ActionResult<never> {
  return { ok: false, error, fieldErrors };
}

/**
 * Submit a message from the public /contact form. No sign-in required. Stored
 * for staff to read in Admin → Messages.
 */
export async function submitContactMessage(raw: unknown): Promise<ActionResult> {
  const parsed = contactSchema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      "Please fix the highlighted fields.",
      z.flattenError(parsed.error).fieldErrors as Record<string, string[]>,
    );
  }
  const { name, email, subject, message } = parsed.data;
  try {
    await db.contactMessage.create({ data: { name, email, subject, message } });
    revalidatePath("/admin/contact");
    return { ok: true, data: undefined };
  } catch {
    return fail("Could not send your message. Please try again.");
  }
}

/** Toggle a message's read flag (staff only). */
export async function setContactMessageRead(id: string, read: boolean): Promise<ActionResult> {
  try {
    requirePermission(await requireCurrentUser(), "contact:manage");
    await db.contactMessage.update({ where: { id }, data: { read } });
    revalidatePath("/admin/contact");
    return { ok: true, data: undefined };
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("You do not have permission.");
    return fail("Could not update the message.");
  }
}

/** Delete a contact message (staff only). */
export async function deleteContactMessage(id: string): Promise<ActionResult> {
  try {
    requirePermission(await requireCurrentUser(), "contact:manage");
    await db.contactMessage.delete({ where: { id } });
    revalidatePath("/admin/contact");
    return { ok: true, data: undefined };
  } catch (e) {
    if (e instanceof ForbiddenError) return fail("You do not have permission.");
    return fail("Could not delete the message.");
  }
}
