-- AlterTable
ALTER TABLE "Caretaker" ADD COLUMN "oidcSubject" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Caretaker_familyId_oidcSubject_key" ON "Caretaker"("familyId", "oidcSubject");
