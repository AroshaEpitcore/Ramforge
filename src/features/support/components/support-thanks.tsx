"use client";

import { Heart, X } from "lucide-react";
import { useEffect, useState } from "react";

/**
 * Thank-you banner shown after a successful donation (the widget redirects to
 * `/support?thanks=1`). On mount it strips the `?thanks=1` from the URL via
 * history.replaceState — so a refresh or shared link no longer shows it — and it
 * auto-dismisses after a few seconds. The server page only renders this when the
 * param is present on first load.
 */
export function SupportThanks() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    // Clean the URL without a navigation so a refresh won't re-show the banner.
    window.history.replaceState(null, "", "/support");
    const t = setTimeout(() => setVisible(false), 7000);
    return () => clearTimeout(t);
  }, []);

  if (!visible) return null;

  return (
    <div className="mb-6 flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/10 p-4">
      <Heart className="size-5 shrink-0 text-primary" />
      <p className="text-sm">
        <span className="font-semibold">Thank you so much!</span> Your support means the world and
        helps us keep making lessons. ☕
      </p>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => setVisible(false)}
        className="ml-auto shrink-0 rounded-md p-1 text-muted-foreground hover:bg-primary/10 hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
