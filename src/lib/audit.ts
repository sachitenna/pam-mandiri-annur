import "server-only";

import { headers } from "next/headers";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import type { SessionUser } from "./auth";
import { clientIp } from "./rate-limit";

type Tx = Prisma.TransactionClient;

export type AuditInput = {
  actorId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
};

/**
 * Catat jejak audit. Kegagalan audit tidak boleh menggagalkan transaksi bisnis,
 * tetapi tetap dilaporkan ke log server.
 */
export async function writeAudit(input: AuditInput, tx?: Tx): Promise<void> {
  const client = tx ?? prisma;
  let ip: string | null = null;
  let userAgent: string | null = null;
  try {
    const h = await headers();
    // X-Forwarded-For hanya dipercaya bila TRUST_PROXY=1 (lihat rate-limit.ts).
    // Tanpa itu klien bisa memalsukan IP di jejak audit.
    ip = clientIp(h);
    userAgent = h.get("user-agent")?.slice(0, 250) ?? null;
  } catch {
    // headers() tidak tersedia di luar request scope
  }

  try {
    await client.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ?? null,
        before: input.before === undefined ? undefined : (input.before as Prisma.InputJsonValue),
        after: input.after === undefined ? undefined : (input.after as Prisma.InputJsonValue),
        reason: input.reason ?? null,
        ip,
        userAgent,
      },
    });
  } catch (e) {
    console.error("[audit] gagal menulis audit log:", e);
  }
}

export async function auditFor(
  user: SessionUser,
  action: string,
  entity: string,
  entityId?: string,
  detail?: { before?: unknown; after?: unknown; reason?: string | null }
): Promise<void> {
  await writeAudit({
    actorId: user.id,
    action,
    entity,
    entityId,
    before: detail?.before,
    after: detail?.after,
    reason: detail?.reason ?? null,
  });
}
