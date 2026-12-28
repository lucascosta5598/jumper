import { desc, eq, or, sql } from 'drizzle-orm';
import type { JumperDb } from '../db/database';
import { auditLogs } from '../db/schema';
import type { AuditLogRecord } from '../domain/types';

export class AuditService {
  constructor(private readonly db: JumperDb) {}

  async list(profileId: string, limit = 100): Promise<AuditLogRecord[]> {
    const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit)));
    return (await this.db
      .select()
      .from(auditLogs)
      .where(
        or(
          eq(auditLogs.actorId, profileId),
          eq(auditLogs.entityId, profileId),
          sql`json_extract(${auditLogs.metadata}, '$.profileId') = ${profileId}`,
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(safeLimit)) as AuditLogRecord[];
  }
}
