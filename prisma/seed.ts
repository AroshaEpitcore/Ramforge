/**
 * Database seed. Idempotent (uses upserts) so it is safe to re-run.
 *
 *   pnpm db:seed            # runs `tsx prisma/seed.ts` (see package.json)
 *
 * Requires a reachable database (DATABASE_URL). Creates a SUPER_ADMIN and a
 * CUSTOMER, a couple of categories, one free YouTube video and a sample course
 * with a free first lesson and paid later lessons.
 *
 * Default credentials (change after first login):
 *   admin@frameforge.test   / ChangeMe!2026
 *   customer@frameforge.test/ ChangeMe!2026
 */
import bcrypt from "bcryptjs";
import { PrismaClient, type Prisma } from "../src/generated/prisma";

const db = new PrismaClient();
const DEMO_PASSWORD = "ChangeMe!2026";

async function main() {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  const admin = await db.user.upsert({
    where: { email: "admin@frameforge.test" },
    update: { role: "SUPER_ADMIN" },
    create: {
      email: "admin@frameforge.test",
      name: "FrameForge Admin",
      role: "SUPER_ADMIN",
      passwordHash,
      emailVerified: new Date(),
    },
  });

  await db.user.upsert({
    where: { email: "customer@frameforge.test" },
    update: {},
    create: {
      email: "customer@frameforge.test",
      name: "Casey Customer",
      role: "CUSTOMER",
      passwordHash,
      emailVerified: new Date(),
    },
  });

  const compositing = await db.category.upsert({
    where: { slug: "compositing" },
    update: {},
    create: {
      name: "Compositing",
      slug: "compositing",
      description: "Nuke, After Effects & more.",
    },
  });
  await db.category.upsert({
    where: { slug: "3d-vfx" },
    update: {},
    create: { name: "3D & VFX", slug: "3d-vfx", description: "Houdini, Blender, simulations." },
  });

  // A standalone FREE video hosted on YouTube (no Mux cost).
  await db.video.upsert({
    where: { slug: "intro-to-compositing" },
    update: {},
    create: {
      title: "Intro to Compositing",
      slug: "intro-to-compositing",
      description: "A free overview of the compositing pipeline.",
      tags: ["compositing", "beginner"],
      categoryId: compositing.id,
      source: "YOUTUBE",
      youtubeId: "dQw4w9WgXcQ",
      accessMode: "FREE",
      status: "PUBLISHED",
      publishedAt: new Date(),
      durationSec: 600,
      uploadStatus: "READY",
      uploadedById: admin.id,
    },
  });

  // Blog posts — a mix of published and a draft, so the public blog and the
  // admin manager both have something to show.
  const img = (seed: string) => `https://picsum.photos/seed/${seed}/1280/720`;
  const blogPosts: Prisma.BlogPostCreateInput[] = [
    {
      title: "What's New in Nuke 16?",
      slug: "whats-new-in-nuke-16",
      excerpt: "New features, performance improvements and workflow upgrades.",
      body: "Nuke 16 lands with a faster viewer, GPU-accelerated denoise and a reworked node graph.\n\nIn this post we walk through the headline features and what they mean for day-to-day compositing work.\n\nThe new multi-shot workflow alone is worth the upgrade for anyone working on episodic deliveries.",
      coverImageUrl: img("blog-nuke16"),
      status: "PUBLISHED",
      publishedAt: new Date("2026-10-10"),
      author: { connect: { id: admin.id } },
    },
    {
      title: "10 Essential Nuke Nodes Every Artist Should Know",
      slug: "10-essential-nuke-nodes",
      excerpt: "Build faster, cleaner scripts with these core nodes.",
      body: "Every compositor leans on a core set of nodes. Master these and most shots become routine.\n\nWe cover Merge, Grade, ShuffleCopy, Roto, STMap and more — with a practical example for each.\n\nBookmark this one; it's the cheat-sheet we wish we'd had starting out.",
      coverImageUrl: img("blog-nodes"),
      status: "PUBLISHED",
      publishedAt: new Date("2026-10-05"),
      author: { connect: { id: admin.id } },
    },
    {
      title: "Compositing Workflow Tips for Better Results",
      slug: "compositing-workflow-tips",
      excerpt: "Small habits that make a big difference to your shots.",
      body: "Good compositing is mostly good habits.\n\nName your nodes. Keep your script tidy. Work in linear. Check your edges.\n\nThese small disciplines compound into faster, cleaner, more reviewable work.",
      coverImageUrl: img("blog-workflow"),
      status: "PUBLISHED",
      publishedAt: new Date("2026-09-28"),
      author: { connect: { id: admin.id } },
    },
    {
      title: "Free EXR Practice Footage for Compositing",
      slug: "free-exr-practice-footage",
      excerpt: "Download multi-pass EXR plates to practise with.",
      body: "We've put together a set of multi-pass EXR plates you can use to practise your compositing.\n\nThis article is still a work in progress — check back soon for the download links.",
      coverImageUrl: img("blog-exr"),
      status: "DRAFT",
      author: { connect: { id: admin.id } },
    },
  ];

  for (const post of blogPosts) {
    await db.blogPost.upsert({ where: { slug: post.slug }, update: {}, create: post });
  }

  // Payments off at launch (pricing UI hidden until flipped).
  await db.setting.upsert({
    where: { key: "payments.enabled" },
    update: {},
    create: { key: "payments.enabled", value: false },
  });

  console.log("Seed complete. Admin: admin@frameforge.test / " + DEMO_PASSWORD);
}

main()
  .then(() => db.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await db.$disconnect();
    process.exit(1);
  });
