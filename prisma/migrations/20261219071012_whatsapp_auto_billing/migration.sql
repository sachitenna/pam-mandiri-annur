-- CreateEnum
CREATE TYPE "public"."WhatsappConnectionStatus" AS ENUM ('DISCONNECTED', 'CONNECTING', 'QR_READY', 'CONNECTED', 'LOGGED_OUT', 'ERROR');

-- CreateEnum
CREATE TYPE "public"."WhatsappMessageStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'UNKNOWN');

-- CreateTable
CREATE TABLE "public"."WhatsappConnection" (
    "id" TEXT NOT NULL DEFAULT 'primary',
    "senderNumber" TEXT,
    "status" "public"."WhatsappConnectionStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "lastConnectedAt" TIMESTAMP(3),
    "lastDisconnectedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "sessionUpdatedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsappConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."WhatsappMessageLog" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "recipientPhone" TEXT NOT NULL,
    "senderNumber" TEXT,
    "invoiceIds" TEXT[],
    "invoiceNos" TEXT[],
    "totalDue" INTEGER NOT NULL,
    "messageSnapshot" TEXT NOT NULL,
    "status" "public"."WhatsappMessageStatus" NOT NULL DEFAULT 'QUEUED',
    "providerMessageId" TEXT,
    "error" TEXT,
    "initiatedById" TEXT,
    "retryOfId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsappMessageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."WhatsappConsent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "optIn" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT,
    "consentedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsappConsent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."WhatsappTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsappTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappMessageLog_idempotencyKey_key" ON "public"."WhatsappMessageLog"("idempotencyKey");

-- CreateIndex
CREATE INDEX "WhatsappMessageLog_customerId_createdAt_idx" ON "public"."WhatsappMessageLog"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsappMessageLog_status_createdAt_idx" ON "public"."WhatsappMessageLog"("status", "createdAt");

-- CreateIndex
CREATE INDEX "WhatsappMessageLog_providerMessageId_idx" ON "public"."WhatsappMessageLog"("providerMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappConsent_customerId_key" ON "public"."WhatsappConsent"("customerId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsappTemplate_name_key" ON "public"."WhatsappTemplate"("name");

-- AddForeignKey
ALTER TABLE "public"."WhatsappMessageLog" ADD CONSTRAINT "WhatsappMessageLog_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "public"."Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."WhatsappMessageLog" ADD CONSTRAINT "WhatsappMessageLog_initiatedById_fkey" FOREIGN KEY ("initiatedById") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."WhatsappMessageLog" ADD CONSTRAINT "WhatsappMessageLog_retryOfId_fkey" FOREIGN KEY ("retryOfId") REFERENCES "public"."WhatsappMessageLog"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."WhatsappConsent" ADD CONSTRAINT "WhatsappConsent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "public"."Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."WhatsappTemplate" ADD CONSTRAINT "WhatsappTemplate_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
