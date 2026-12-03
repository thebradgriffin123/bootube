import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin';

export async function POST(req: Request) {
  try {
    const auth = await verifyAdminRequest(req);
    if (auth.errorResponse) return auth.errorResponse;
    const { supabaseAdmin } = auth;

    const { enabled } = await req.json();

    if (enabled === undefined) {
      return new NextResponse('Missing enabled parameter', { status: 400 });
    }

    // Persist autopilot settings in site_settings
    const { error: dbErr } = await supabaseAdmin
      .from('site_settings')
      .upsert({
        key: 'autopilot',
        value: { enabled: !!enabled },
      });

    if (dbErr) {
      console.error('❌ Failed to update autopilot settings:', dbErr.message);
      return new NextResponse(`Database error: ${dbErr.message}`, { status: 500 });
    }

    return NextResponse.json({ success: true, enabled: !!enabled });
  } catch (err: any) {
    console.error('❌ Autopilot config exception:', err.message);
    return new NextResponse(`Internal Server Error: ${err.message}`, { status: 500 });
  }
}
