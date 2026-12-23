import { schema, type Db } from '@chickaa/db';
import { eq } from 'drizzle-orm';
import { supporterOf } from './users.ts';
export async function activeSupporter(db: Db, id: string) {
  const [row] = await db
    .select({
      disabled: schema.users.disabledAt,
      supporterUntil: schema.users.supporterUntil,
      supporterLifetime: schema.users.supporterLifetime,
    })
    .from(schema.users)
    .where(eq(schema.users.id, id));
  return !!row && !row.disabled && supporterOf(row).active;
}
