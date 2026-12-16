-- CreateTable
CREATE TABLE "public"."realtime_events" (
    "id" BIGSERIAL NOT NULL,
    "scope" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "realtime_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "realtime_events_scope_id_idx" ON "public"."realtime_events"("scope", "id");

-- CreateIndex
CREATE INDEX "realtime_events_created_at_idx" ON "public"."realtime_events"("created_at");
