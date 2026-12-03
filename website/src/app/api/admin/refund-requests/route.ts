import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin';

export async function GET(req: Request) {
  try {
    const auth = await verifyAdminRequest(req);
    if (auth.errorResponse) return auth.errorResponse;
    const { supabaseAdmin } = auth;

    // Fetch refund requests ordered by created_at DESC
    const { data: requests, error: queryError } = await supabaseAdmin
      .from('refund_requests')
      .select('*')
      .order('created_at', { ascending: false });

    if (queryError) {
      console.error('❌ Failed to fetch refund requests:', queryError.message);
      return new NextResponse(`Internal Server Error: ${queryError.message}`, { status: 500 });
    }

    // Fetch autopilot status
    let autopilotEnabled = false;
    try {
      const { data: autopilot } = await supabaseAdmin
        .from('site_settings')
        .select('value')
        .eq('key', 'autopilot')
        .single();
      autopilotEnabled = autopilot?.value?.enabled || false;
    } catch (e: any) {
      console.error('❌ Failed to read autopilot setting:', e.message);
    }

    return NextResponse.json({ requests, autopilot: autopilotEnabled });
  } catch (err: any) {
    console.error('❌ GET refund requests exception:', err.message);
    return new NextResponse(`Internal Server Error: ${err.message}`, { status: 500 });
  }
}
