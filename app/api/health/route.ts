import { NextResponse } from 'next/server';
import { getDb, getDbStorageMode } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  await getDb();
  return NextResponse.json({
    ok: true,
    storage: getDbStorageMode(),
    timestamp: new Date().toISOString(),
  });
}
