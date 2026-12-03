import { NextResponse } from 'next/server';
import { verifyAdminRequest } from '@/lib/admin';

export async function POST(req: Request) {
  try {
    const auth = await verifyAdminRequest(req);
    if (auth.errorResponse) return auth.errorResponse;
    const { supabaseAdmin } = auth;

    const { userId, action, subscriptionStatus } = await req.json();

    if (!userId || !action) {
      return new NextResponse('Missing userId or action', { status: 400 });
    }

    if (action === 'confirm_email') {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        email_confirm: true,
      });
      if (error) {
        console.error('❌ Failed to confirm user email:', error.message);
        return new NextResponse(`Failed to confirm email: ${error.message}`, { status: 500 });
      }
      return NextResponse.json({ success: true, action: 'confirm_email' });
    }

    if (action === 'set_subscription') {
      const validStatuses = ['active', 'free', 'canceled'];
      if (!validStatuses.includes(subscriptionStatus)) {
        return new NextResponse('Invalid subscriptionStatus', { status: 400 });
      }

      const { error } = await supabaseAdmin.from('profiles').upsert({
        id: userId,
        subscription_status: subscriptionStatus,
        updated_at: new Date().toISOString(),
      });

      if (error) {
        console.error('❌ Failed to update user subscription:', error.message);
        return new NextResponse(`Failed to update subscription: ${error.message}`, { status: 500 });
      }
      return NextResponse.json({
        success: true,
        action: 'set_subscription',
        subscriptionStatus,
      });
    }

    return new NextResponse('Unsupported action', { status: 400 });
  } catch (err: any) {
    console.error('❌ POST /api/admin/users exception:', err.message);
    return new NextResponse(`Internal Server Error: ${err.message}`, { status: 500 });
  }
}
