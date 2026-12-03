import { NextResponse } from 'next/server';
import { verifyAdminRequest, readSupportTickets } from '@/lib/admin';

export async function GET(req: Request) {
  try {
    const auth = await verifyAdminRequest(req);
    if (auth.errorResponse) return auth.errorResponse;
    const { supabaseAdmin } = auth;

    // 1. Fetch all Supabase Auth users
    const { data: authUsersData, error: authListErr } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    if (authListErr) {
      console.error('❌ Failed to list auth users:', authListErr.message);
    }
    const authUsers = authUsersData?.users || [];

    // 2. Fetch all profiles
    const { data: profilesData, error: profilesErr } = await supabaseAdmin
      .from('profiles')
      .select('*');
    if (profilesErr) {
      console.error('❌ Failed to fetch profiles:', profilesErr.message);
    }
    const profileMap = new Map<string, any>();
    for (const p of profilesData || []) {
      profileMap.set(p.id, p);
    }

    // Merge auth users + profile records
    const users = authUsers
      .map((u) => {
        const p = profileMap.get(u.id);
        const customWords = Array.isArray(p?.custom_filter_words)
          ? p.custom_filter_words.length
          : Array.isArray(p?.custom_blocked_words)
          ? p.custom_blocked_words.length
          : 0;
        return {
          id: u.id,
          email: u.email || 'Unknown',
          created_at: u.created_at,
          last_sign_in_at: u.last_sign_in_at || null,
          email_confirmed_at: u.email_confirmed_at || null,
          subscription_status: p?.subscription_status || 'free',
          stripe_customer_id: p?.stripe_customer_id || null,
          custom_words_count: customWords,
          blur_screen_enabled: Boolean(p?.blur_screen_enabled),
          updated_at: p?.updated_at || u.updated_at || u.created_at,
        };
      })
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    // 3. Fetch refund requests
    const { data: requests, error: reqErr } = await supabaseAdmin
      .from('refund_requests')
      .select('*')
      .order('created_at', { ascending: false });
    if (reqErr) {
      console.error('❌ Failed to fetch refund requests:', reqErr.message);
    }

    // 4. Fetch autopilot setting
    let autopilotEnabled = false;
    try {
      const { data: autopilot } = await supabaseAdmin
        .from('site_settings')
        .select('value')
        .eq('key', 'autopilot')
        .single();
      autopilotEnabled = Boolean(autopilot?.value?.enabled);
    } catch {}

    // 5. Fetch support tickets
    const tickets = await readSupportTickets(supabaseAdmin);

    // 6. Compute KPIs
    const totalUsers = users.length;
    const verifiedUsers = users.filter((u) => Boolean(u.email_confirmed_at)).length;
    const unverifiedUsers = totalUsers - verifiedUsers;
    const premiumUsers = users.filter((u) => u.subscription_status === 'active').length;
    const canceledUsers = users.filter((u) => u.subscription_status === 'canceled').length;
    const freeUsers = totalUsers - premiumUsers - canceledUsers;
    const pendingRefunds = (requests || []).filter((r: any) => r.status === 'pending').length;
    const openTickets = tickets.filter((t) => t.status === 'open').length;

    const monthlyPrice = 3.99;
    const estimatedMrr = Number((premiumUsers * monthlyPrice).toFixed(2));
    const conversionRate = totalUsers > 0 ? Number(((premiumUsers / totalUsers) * 100).toFixed(1)) : 0;

    // 7. System diagnostics (no secret values exposed)
    const stripeKey = process.env.STRIPE_SECRET_KEY || '';
    const stripeMode = stripeKey.startsWith('sk_live_')
      ? 'live'
      : stripeKey.startsWith('sk_test_')
      ? 'test'
      : 'missing';

    const diagnostics = {
      supabaseConnected: !authListErr && !profilesErr,
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || 'not-set',
      stripeMode,
      stripePriceConfigured: Boolean(process.env.STRIPE_PRICE_ID),
      stripeWebhookConfigured: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
      resendConfigured: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_API_KEY !== 're_mock'),
      resendFromEmail: process.env.RESEND_FROM_EMAIL || 'BooTube <support@bootube.app>',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      nodeEnv: process.env.NODE_ENV || 'production',
      checkedAt: new Date().toISOString(),
    };

    return NextResponse.json({
      kpis: {
        totalUsers,
        verifiedUsers,
        unverifiedUsers,
        premiumUsers,
        freeUsers,
        canceledUsers,
        conversionRate,
        estimatedMrr,
        pendingRefunds,
        openTickets,
      },
      users,
      requests: requests || [],
      autopilot: autopilotEnabled,
      tickets,
      diagnostics,
    });
  } catch (err: any) {
    console.error('❌ GET /api/admin/overview exception:', err.message);
    return new NextResponse(`Internal Server Error: ${err.message}`, { status: 500 });
  }
}
