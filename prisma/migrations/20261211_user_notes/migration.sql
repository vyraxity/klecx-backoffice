-- CreateTable
CREATE TABLE "user_notes" (
    "id" TEXT NOT NULL,
    "klecx_user_id" TEXT NOT NULL,
    "admin_id" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "edited_at" TIMESTAMP(3),

    CONSTRAINT "user_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "user_notes_klecx_user_id_created_at_idx" ON "user_notes"("klecx_user_id", "created_at");

-- AddForeignKey
ALTER TABLE "user_notes" ADD CONSTRAINT "user_notes_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "admins"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
