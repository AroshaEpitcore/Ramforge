"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { deleteContactMessage, setContactMessageRead } from "@/features/contact/actions";
import { formatDate } from "@/lib/formatters";
import type { AdminContactRow } from "@/server/queries/contact";
import { Check, Inbox, Mail, Trash2, Undo2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

export function ContactInbox({ messages }: { messages: AdminContactRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (
    id: string,
    fn: () => Promise<{ ok: boolean; error?: string }>,
    ok: string,
  ) => {
    setBusy(id);
    const res = await fn();
    setBusy(null);
    if (!res.ok) toast.error("Action failed", { description: res.error });
    else {
      toast.success(ok);
      router.refresh();
    }
  };

  if (messages.length === 0) {
    return (
      <EmptyState
        icon={<Inbox />}
        title="No messages yet"
        description="Submissions from the contact form will appear here."
      />
    );
  }

  return (
    <div className="space-y-3">
      {messages.map((m) => (
        <Card key={m.id} className={m.read ? undefined : "border-primary/40"}>
          <CardContent className="space-y-2 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{m.name}</span>
              <a
                href={`mailto:${m.email}`}
                className="text-sm text-primary underline-offset-4 hover:underline"
              >
                {m.email}
              </a>
              {m.read ? <Badge variant="muted">Read</Badge> : <Badge variant="success">New</Badge>}
              <span className="ml-auto text-xs text-muted-foreground">
                {formatDate(m.createdAt)}
              </span>
            </div>
            <p className="font-medium">{m.subject}</p>
            <p className="text-sm whitespace-pre-wrap text-muted-foreground">{m.message}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                leftIcon={<Mail />}
                onClick={() => {
                  window.location.href = `mailto:${m.email}?subject=${encodeURIComponent(
                    `Re: ${m.subject}`,
                  )}`;
                }}
              >
                Reply
              </Button>
              {m.read ? (
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Undo2 />}
                  loading={busy === m.id}
                  onClick={() =>
                    run(m.id, () => setContactMessageRead(m.id, false), "Marked unread")
                  }
                >
                  Mark unread
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Check />}
                  loading={busy === m.id}
                  onClick={() => run(m.id, () => setContactMessageRead(m.id, true), "Marked read")}
                >
                  Mark read
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                className="text-destructive"
                leftIcon={<Trash2 />}
                loading={busy === m.id}
                onClick={() => run(m.id, () => deleteContactMessage(m.id), "Message deleted")}
              >
                Delete
              </Button>
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
