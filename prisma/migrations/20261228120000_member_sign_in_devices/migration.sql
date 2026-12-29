-- CreateTable
CREATE TABLE "member_sign_in_devices" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "device_id" TEXT NOT NULL,
    "last_sign_in_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_sign_in_devices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "member_sign_in_devices_member_id_device_id_key" ON "member_sign_in_devices"("member_id", "device_id");

-- CreateIndex
CREATE INDEX "member_sign_in_devices_member_id_last_sign_in_at_idx" ON "member_sign_in_devices"("member_id", "last_sign_in_at");

-- AddForeignKey
ALTER TABLE "member_sign_in_devices" ADD CONSTRAINT "member_sign_in_devices_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "restaurant_members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
