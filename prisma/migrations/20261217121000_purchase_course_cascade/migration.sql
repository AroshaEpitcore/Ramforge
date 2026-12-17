-- Deleting a course should remove its entitlement rows (Purchase). Nulling the
-- courseId would break the video-xor-course check constraint, so cascade instead
-- (mirrors the videoId fix). The financial Order/OrderItem records are preserved.

-- DropForeignKey
ALTER TABLE "Purchase" DROP CONSTRAINT "Purchase_courseId_fkey";

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;
