import { NextResponse } from 'next/server';
import { verifyAdminRequest, readSupportTickets, writeSupportTickets } from '@/lib/admin';

export async function POST(req: Request) {
  try {
    const auth = await verifyAdminRequest(req);
    if (auth.errorResponse) return auth.errorResponse;
    const { supabaseAdmin } = auth;

    const { id, status, adminNotes } = await req.json();
    if (!id || !['open', 'resolved'].includes(status)) {
      return new NextResponse('Invalid ticket update payload', { status: 400 });
    }

    const tickets = await readSupportTickets(supabaseAdmin);
    const updated = tickets.map((t) =>
      t.id === id
        ? {
            ...t,
            status,
            admin_notes: adminNotes !== undefined ? adminNotes : t.admin_notes,
            resolved_at: status === 'resolved' ? new Date().toISOString() : null,
          }
        : t
    );

    await writeSupportTickets(supabaseAdmin, updated);
    return NextResponse.json({ success: true, tickets: updated });
  } catch (err: any) {
    console.error('❌ POST /api/admin/tickets exception:', err.message);
    return new NextResponse(`Internal Server Error: ${err.message}`, { status: 500 });
  }
}
