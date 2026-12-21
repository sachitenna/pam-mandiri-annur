-- Rate limit login persisten (pengganti Map in-memory di src/lib/auth.ts).
CREATE TABLE "login_attempts" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "window_start" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "blocked_until" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "login_attempts_scope_identifier_key" ON "login_attempts"("scope", "identifier");

CREATE INDEX "login_attempts_updated_at_idx" ON "login_attempts"("updated_at");
