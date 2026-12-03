import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Heart } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
// Static import so the poster's intrinsic size is known and it cache-busts on change.
import donatePoster from "../../../public/donate-image.jpg";

export interface DonateCardProps {
  ctaLabel?: string;
  href?: string;
  className?: string;
  /** Admin-set poster URL; falls back to the bundled image when absent. */
  imageSrc?: string | null;
  /**
   * Fill the parent's height instead of the intrinsic 4:5 frame. Used on the
   * home page where the card shares a grid row with the (shorter, 21:9) hero and
   * would otherwise be stretched, leaving dead space below the poster.
   */
  fill?: boolean;
}

/**
 * Donation poster. The headline and artwork are baked into the image, so the
 * card simply shows the full poster with a prominent DONATE button anchored at
 * the bottom. The poster is editable from Admin → Settings (`imageSrc`), falling
 * back to the bundled default. Uses the site's design tokens, so the surface
 * follows the active light/dark theme like every other card.
 */
export function DonateCard({
  ctaLabel = "Donate",
  href = "/support",
  className,
  imageSrc,
  fill = false,
}: DonateCardProps) {
  return (
    <div
      className={cn(
        "relative mx-auto w-full max-w-sm overflow-hidden rounded-2xl border bg-card shadow-lg",
        fill && "h-full",
        className,
      )}
    >
      {/* 4:5 portrait frame by default; `fill` makes the poster cover the full
          card height (home page) so a taller grid row leaves no dead space.
          Admin images of other ratios are cover-cropped either way. */}
      <div className={cn("relative w-full", fill ? "h-full" : "aspect-[4/5]")}>
        <Image
          src={imageSrc || donatePoster}
          alt="Learned something new? Support FrameForge."
          fill
          sizes="(max-width: 1024px) 100vw, 320px"
          className="object-cover"
          priority
        />
      </div>

      {/* Button anchored over the foot of the poster. */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col justify-end bg-gradient-to-t from-black/80 via-black/40 to-transparent p-4 pt-16">
        <Button
          asChild
          size="lg"
          fullWidth
          leftIcon={<Heart className="fill-current" />}
          className="rounded-full font-semibold tracking-wider uppercase"
        >
          <Link href={href}>{ctaLabel}</Link>
        </Button>
      </div>
    </div>
  );
}
