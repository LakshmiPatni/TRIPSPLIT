import { NextResponse } from 'next/server';
import { revokeSessionCookie } from '@/server/auth';

export async function POST(request: Request) {
  const response = NextResponse.json({ ok: true });
  await revokeSessionCookie(response, request);
  return response;
}
