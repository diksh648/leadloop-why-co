import { NextResponse } from 'next/server';
import { listLeads, statsOf } from '@/lib/leads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const leads = await listLeads();
    return NextResponse.json(
      { leads, stats: statsOf(leads) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('[leads] Could not load leads:', error);
    return NextResponse.json(
      { error: 'Could not load leads. Check the database connection and schema.' },
      { status: 500 },
    );
  }
}
