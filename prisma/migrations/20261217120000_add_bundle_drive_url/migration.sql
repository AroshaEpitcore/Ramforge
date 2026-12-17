-- Optional Google Drive URL for a bundle. When set, clicking the bundle card
-- links out to this URL instead of the internal bundle detail page.
ALTER TABLE "Bundle" ADD COLUMN "driveUrl" TEXT;
