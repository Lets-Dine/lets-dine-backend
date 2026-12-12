-- CreateTable
CREATE TABLE "custom_roles" (
    "id" UUID NOT NULL,
    "restaurant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "custom_roles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "custom_roles_restaurant_id_name_key" ON "custom_roles"("restaurant_id", "name");
ALTER TABLE "custom_roles" ADD CONSTRAINT "custom_roles_restaurant_id_fkey" FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "restaurant_members" ADD COLUMN "custom_role_id" UUID,
ADD COLUMN "granted_permissions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "revoked_permissions" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "restaurant_members" ADD CONSTRAINT "restaurant_members_custom_role_id_fkey" FOREIGN KEY ("custom_role_id") REFERENCES "custom_roles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
