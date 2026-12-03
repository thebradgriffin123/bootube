import { NextResponse } from 'next/server';
import { createClient, SupabaseClient, User } from '@supabase/supabase-js';

const DEFAULT_ADMIN_EMAILS = [
  'brad.griffin@mythic-makers.com',
  'thebradgriffin@gmail.com',
];

export function getAdminEmails(): string[] {
  const fromEnv = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return Array.from(new Set([...DEFAULT_ADMIN_EMAILS, ...fromEnv]));
}

export function isAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return getAdminEmails().includes(email.trim().toLowerCase());
}

export function getSupabaseAdmin(): SupabaseClient {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mock.supabase.co';
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || 'mock_key';
  return createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function verifyAdminRequest(req: Request): Promise<
  | { user: User; supabaseAdmin: SupabaseClient; errorResponse?: undefined }
  | { user?: undefined; supabaseAdmin?: undefined; errorResponse: NextResponse }
> {
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      errorResponse: new NextResponse('Unauthorized: Missing bearer token', { status: 401 }),
    };
  }

  const token = authHeader.substring(7);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mock.supabase.co';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'mock_key';

  const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });

  const {
    data: { user },
    error: authError,
  } = await supabaseClient.auth.getUser();

  if (authError || !user) {
    return {
      errorResponse: new NextResponse(
        `Unauthorized: ${authError?.message || 'Invalid session'}`,
        { status: 401 }
      ),
    };
  }

  if (!isAdminEmail(user.email)) {
    return {
      errorResponse: new NextResponse('Forbidden: Access denied', { status: 403 }),
    };
  }

  return {
    user,
    supabaseAdmin: getSupabaseAdmin(),
  };
}

export interface SupportTicketRecord {
  id: string;
  ticketId: string;
  name: string;
  email: string;
  platform: string;
  description: string;
  status: 'open' | 'resolved';
  admin_notes?: string | null;
  created_at: string;
  resolved_at?: string | null;
}

export async function readSupportTickets(
  supabaseAdmin: SupabaseClient
): Promise<SupportTicketRecord[]> {
  try {
    const { data, error } = await supabaseAdmin
      .from('site_settings')
      .select('value')
      .eq('key', 'support_tickets')
      .single();

    if (error || !data?.value) return [];
    const list = Array.isArray(data.value) ? data.value : data.value?.tickets;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function writeSupportTickets(
  supabaseAdmin: SupabaseClient,
  tickets: SupportTicketRecord[]
): Promise<void> {
  await supabaseAdmin.from('site_settings').upsert({
    key: 'support_tickets',
    value: { tickets: tickets.slice(0, 250) },
  });
}
