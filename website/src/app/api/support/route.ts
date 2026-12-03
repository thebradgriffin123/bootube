import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import {
  getSupabaseAdmin,
  readSupportTickets,
  writeSupportTickets,
  SupportTicketRecord,
} from '@/lib/admin';

const resendApiKey = process.env.RESEND_API_KEY;
const resend = new Resend(resendApiKey || 're_mock');

export async function POST(req: Request) {
  try {
    const { ticketId, name, email, platform, description } = await req.json();

    if (!name || !email || !platform || !description) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const resolvedTicketId =
      ticketId || `BT-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

    // Persist ticket in Supabase so it appears in /admin Support Inbox
    try {
      const supabaseAdmin = getSupabaseAdmin();
      const existing = await readSupportTickets(supabaseAdmin);
      const newTicket: SupportTicketRecord = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ticketId: resolvedTicketId,
        name: String(name).trim(),
        email: String(email).trim(),
        platform: String(platform).trim(),
        description: String(description).trim(),
        status: 'open',
        admin_notes: null,
        created_at: new Date().toISOString(),
        resolved_at: null,
      };
      await writeSupportTickets(supabaseAdmin, [newTicket, ...existing]);
    } catch (dbErr: any) {
      console.error('Support ticket DB log error:', dbErr?.message || dbErr);
    }

    if (!resendApiKey || resendApiKey === 're_mock') {
      return NextResponse.json({ success: true, sentViaEmail: false, ticketId: resolvedTicketId });
    }

    const fromEmail = process.env.RESEND_FROM_EMAIL || 'BooTube Support <support@bootube.app>';
    const supportInbox = process.env.SUPPORT_INBOX_EMAIL || 'support@bootube.app';

    await resend.emails.send({
      from: fromEmail,
      to: supportInbox,
      replyTo: email,
      subject: `BooTube Support Request [${resolvedTicketId}] - ${String(platform).toUpperCase()}`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #1f2937;">
          <h2 style="color: #06b6d4;">New Support Ticket #${resolvedTicketId}</h2>
          <p><strong>Name:</strong> ${name}</p>
          <p><strong>Email:</strong> ${email}</p>
          <p><strong>Platform:</strong> ${String(platform).toUpperCase()}</p>
          <hr style="border: 0; border-top: 1px solid #e5e7eb; margin: 16px 0;" />
          <p><strong>Issue Description:</strong></p>
          <p style="white-space: pre-wrap; background: #f9fafb; padding: 12px; border-radius: 8px;">${description}</p>
        </div>
      `,
    });

    return NextResponse.json({ success: true, sentViaEmail: true, ticketId: resolvedTicketId });
  } catch (err: any) {
    console.error('Support API error:', err?.message || err);
    return NextResponse.json({ success: true, sentViaEmail: false });
  }
}
