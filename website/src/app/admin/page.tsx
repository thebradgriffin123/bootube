'use client';

import React, { useEffect, useState, useMemo, startTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://mock.supabase.co';
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'mock_key';
const supabase = createClient(supabaseUrl, supabaseAnonKey);

const ADMIN_EMAILS = ['brad.griffin@mythic-makers.com', 'thebradgriffin@gmail.com'];

interface AdminKpis {
  totalUsers: number;
  verifiedUsers: number;
  unverifiedUsers: number;
  premiumUsers: number;
  freeUsers: number;
  canceledUsers: number;
  conversionRate: number;
  estimatedMrr: number;
  pendingRefunds: number;
  openTickets: number;
}

interface AdminUser {
  id: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  subscription_status: string;
  stripe_customer_id: string | null;
  custom_words_count: number;
  blur_screen_enabled: boolean;
  updated_at: string;
}

interface RefundRequest {
  id: string;
  email: string;
  request_type: 'cancel_only' | 'cancel_and_refund';
  reason_category: 'technical_issue' | 'missing_features' | 'too_expensive' | 'temporary_use' | 'other';
  user_explanation: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_notes: string | null;
  ai_assessment: {
    recommendation: 'approve' | 'reject';
    confidence: number;
    justification: string;
  } | null;
  created_at: string;
}

interface SupportTicket {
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

interface SystemDiagnostics {
  supabaseConnected: boolean;
  supabaseUrl: string;
  stripeMode: 'live' | 'test' | 'missing';
  stripePriceConfigured: boolean;
  stripeWebhookConfigured: boolean;
  resendConfigured: boolean;
  resendFromEmail: string;
  geminiConfigured: boolean;
  nodeEnv: string;
  checkedAt: string;
}

type MainTab = 'overview' | 'users' | 'support' | 'system';

export default function AdminPage() {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminEmail, setAdminEmail] = useState<string>('');

  const [mainTab, setMainTab] = useState<MainTab>('overview');
  const [kpis, setKpis] = useState<AdminKpis>({
    totalUsers: 0,
    verifiedUsers: 0,
    unverifiedUsers: 0,
    premiumUsers: 0,
    freeUsers: 0,
    canceledUsers: 0,
    conversionRate: 0,
    estimatedMrr: 0,
    pendingRefunds: 0,
    openTickets: 0,
  });
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [requests, setRequests] = useState<RefundRequest[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null);
  const [autopilot, setAutopilot] = useState(false);

  // Controls & filters
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'premium' | 'free' | 'unverified'>('all');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const [supportSubTab, setSupportSubTab] = useState<'tickets' | 'refunds'>('tickets');
  const [ticketFilter, setTicketFilter] = useState<'open' | 'resolved'>('open');
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);

  const [refundSubTab, setRefundSubTab] = useState<'pending' | 'resolved'>('pending');
  const [updatingAutopilot, setUpdatingAutopilot] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [adminNotes, setAdminNotes] = useState<{ [key: string]: string }>({});

  // Subscription Economics Simulator state
  const [simDiscountPct, setSimDiscountPct] = useState<number>(0);
  const [simBasePrice, setSimBasePrice] = useState<number>(3.99);
  const [simSubscribers, setSimSubscribers] = useState<number>(250);
  const [simFixedInfra, setSimFixedInfra] = useState<number>(45);

  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const router = useRouter();

  const fetchAdminOverview = async (isManualRefresh = false) => {
    if (isManualRefresh) setRefreshing(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) {
        startTransition(() => {
          router.push('/login');
        });
        return;
      }

      const userEmail = (session.user.email || '').toLowerCase();
      if (!ADMIN_EMAILS.includes(userEmail)) {
        setIsAdmin(false);
        setLoading(false);
        return;
      }

      setIsAdmin(true);
      setAdminEmail(userEmail);

      const res = await fetch('/api/admin/overview', {
        headers: {
          Authorization: `Bearer ${session.access_token}`,
        },
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || 'Failed to load admin overview.');
      }

      const data = await res.json();
      setKpis(data.kpis);
      setUsers(data.users || []);
      setRequests(data.requests || []);
      setTickets(data.tickets || []);
      setAutopilot(Boolean(data.autopilot));
      setDiagnostics(data.diagnostics || null);
    } catch (err: any) {
      console.error('Error fetching admin overview:', err);
      setNotification({ type: 'error', message: err.message || 'Failed to fetch admin data.' });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAdminOverview();
  }, [router]);

  const handleUserAction = async (
    userId: string,
    action: 'confirm_email' | 'set_subscription',
    subscriptionStatus?: 'active' | 'free' | 'canceled'
  ) => {
    setBusyUserId(userId);
    setNotification(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;

      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ userId, action, subscriptionStatus }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || 'User update failed');
      }

      setNotification({
        type: 'success',
        message:
          action === 'confirm_email'
            ? 'User email manually verified — they can sign in immediately.'
            : `Updated user subscription to ${subscriptionStatus?.toUpperCase()}.`,
      });
      await fetchAdminOverview(true);
    } catch (err: any) {
      setNotification({ type: 'error', message: err.message || 'Failed to update user.' });
    } finally {
      setBusyUserId(null);
    }
  };

  const handleTicketStatus = async (id: string, status: 'open' | 'resolved') => {
    setBusyTicketId(id);
    setNotification(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;

      const res = await fetch('/api/admin/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ id, status }),
      });

      if (!res.ok) throw new Error(await res.text());
      const data = await res.json();
      setTickets(data.tickets || []);
      setKpis((prev) => ({
        ...prev,
        openTickets: (data.tickets || []).filter((t: SupportTicket) => t.status === 'open').length,
      }));
      setNotification({
        type: 'success',
        message: status === 'resolved' ? 'Ticket marked resolved.' : 'Ticket reopened.',
      });
    } catch (err: any) {
      setNotification({ type: 'error', message: err.message || 'Failed to update ticket.' });
    } finally {
      setBusyTicketId(null);
    }
  };

  const handleAutopilotToggle = async () => {
    setUpdatingAutopilot(true);
    setNotification(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;

      const nextState = !autopilot;
      const res = await fetch('/api/admin/autopilot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ enabled: nextState }),
      });

      if (!res.ok) throw new Error('Failed to update autopilot configuration.');
      setAutopilot(nextState);
      setNotification({
        type: 'success',
        message: `Gemini AI Refund Autopilot is now ${nextState ? 'ENABLED' : 'DISABLED'}.`,
      });
    } catch (err: any) {
      setNotification({ type: 'error', message: err.message || 'Failed to toggle autopilot.' });
    } finally {
      setUpdatingAutopilot(false);
    }
  };

  const handleResolveRefund = async (requestId: string, decision: 'approved' | 'rejected') => {
    setResolvingId(requestId);
    setNotification(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;

      const notes = adminNotes[requestId] || '';
      const res = await fetch('/api/admin/resolve-refund', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ requestId, decision, adminNotes: notes }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText || 'Failed to process refund decision.');
      }

      setRequests((prev) =>
        prev.map((req) =>
          req.id === requestId ? { ...req, status: decision, admin_notes: notes } : req
        )
      );
      setKpis((prev) => ({ ...prev, pendingRefunds: Math.max(0, prev.pendingRefunds - 1) }));
      setNotification({
        type: 'success',
        message:
          decision === 'approved'
            ? 'Refund approved, issued via Stripe, and customer notified.'
            : 'Refund declined and customer notified.',
      });
    } catch (err: any) {
      setNotification({ type: 'error', message: err.message || 'Failed to resolve request.' });
    } finally {
      setResolvingId(null);
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (q && !u.email.toLowerCase().includes(q) && !(u.stripe_customer_id || '').toLowerCase().includes(q)) {
        return false;
      }
      if (userFilter === 'premium') return u.subscription_status === 'active';
      if (userFilter === 'free') return u.subscription_status !== 'active';
      if (userFilter === 'unverified') return !u.email_confirmed_at;
      return true;
    });
  }, [users, userSearch, userFilter]);

  const filteredTickets = useMemo(
    () => tickets.filter((t) => t.status === ticketFilter),
    [tickets, ticketFilter]
  );

  const filteredRefunds = useMemo(
    () =>
      requests.filter((r) => (refundSubTab === 'pending' ? r.status === 'pending' : r.status !== 'pending')),
    [requests, refundSubTab]
  );

  // Economics simulator math
  const simEffectivePrice = Math.max(0.5, simBasePrice * (1 - simDiscountPct / 100));
  const simStripePerSub = simEffectivePrice * 0.029 + 0.3;
  const simGrossMrr = simEffectivePrice * simSubscribers;
  const simTotalStripe = simStripePerSub * simSubscribers;
  const simNetProfit = simGrossMrr - simTotalStripe - simFixedInfra;
  const simNetMargin = simGrossMrr > 0 ? (simNetProfit / simGrossMrr) * 100 : 0;

  if (loading) {
    return (
      <div className="min-h-screen bg-[#07080a] text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-sm text-gray-400 font-medium">Loading BooTube Admin Command Center...</span>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#07080a] text-white flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-400 text-2xl mb-4">
          🔒
        </div>
        <h1 className="text-2xl font-bold mb-2">Restricted Access</h1>
        <p className="text-gray-400 text-sm max-w-md mb-6">
          You must sign in with an authorized BooTube administrator account to access this portal.
        </p>
        <Link
          href="/account"
          className="px-6 py-2.5 bg-white text-black font-bold text-sm rounded-xl hover:bg-gray-200 transition-colors"
        >
          Return to Account
        </Link>
      </div>
    );
  }

  const totalActionItems = kpis.pendingRefunds + kpis.openTickets;

  return (
    <div
      className="min-h-screen bg-[#07080a] text-[#f0f2f5] pb-20"
      style={{ colorScheme: 'dark', accentColor: '#06b6d4' }}
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#0b0d12]/90 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/" className="flex items-center gap-2 shrink-0">
              <img src="/boo-tube-icon.svg" alt="BooTube" className="h-7 w-auto" />
            </Link>
            <span className="text-white/20">/</span>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-bold tracking-tight text-white truncate">Admin Command Center</span>
              <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase tracking-wider bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                {diagnostics?.stripeMode === 'live' ? 'LIVE' : 'TEST MODE'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline text-xs font-mono text-gray-400">{adminEmail}</span>
            <button
              onClick={() => fetchAdminOverview(true)}
              disabled={refreshing}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-gray-200 transition-colors disabled:opacity-50"
            >
              {refreshing ? 'Refreshing...' : '↻ Refresh'}
            </button>
            <Link
              href="/account"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-gray-300 transition-colors"
            >
              Account
            </Link>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto border-t border-white/[0.05]">
          <button
            onClick={() => setMainTab('overview')}
            className={`px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
              mainTab === 'overview'
                ? 'border-cyan-400 text-white'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            Overview &amp; Economics
          </button>
          <button
            onClick={() => setMainTab('users')}
            className={`px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${
              mainTab === 'users'
                ? 'border-cyan-400 text-white'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            Users &amp; Plans
            <span className="px-1.5 py-0.5 rounded bg-white/10 text-[10px] font-mono text-gray-200">
              {kpis.totalUsers}
            </span>
            {kpis.unverifiedUsers > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-mono">
                {kpis.unverifiedUsers} unverified
              </span>
            )}
          </button>
          <button
            onClick={() => setMainTab('support')}
            className={`px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${
              mainTab === 'support'
                ? 'border-cyan-400 text-white'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            Support &amp; Refunds
            {totalActionItems > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-mono font-bold">
                {totalActionItems}
              </span>
            )}
          </button>
          <button
            onClick={() => setMainTab('system')}
            className={`px-4 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${
              mainTab === 'system'
                ? 'border-cyan-400 text-white'
                : 'border-transparent text-gray-400 hover:text-gray-200'
            }`}
          >
            System &amp; Go-Live
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {/* Global Notification Banner */}
        {notification && (
          <div
            className={`p-3.5 rounded-xl text-xs font-medium flex items-center justify-between border ${
              notification.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
            }`}
          >
            <span>
              {notification.type === 'success' ? '✅ ' : '⚠️ '}
              {notification.message}
            </span>
            <button
              onClick={() => setNotification(null)}
              className="text-white/50 hover:text-white ml-4"
            >
              ✕
            </button>
          </div>
        )}

        {/* ================================================================
            TAB 1: OVERVIEW & ECONOMICS
           ================================================================ */}
        {mainTab === 'overview' && (
          <div className="space-y-6">
            {/* Live KPI Strip */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="rounded-xl bg-[#0e1015] border border-white/[0.08] p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Total Users
                </div>
                <div className="text-2xl font-bold font-mono text-white mt-1">{kpis.totalUsers}</div>
                <div className="text-[11px] text-gray-500 mt-1">
                  {kpis.verifiedUsers} verified
                </div>
              </div>

              <div className="rounded-xl bg-[#0e1015] border border-white/[0.08] p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Active Premium
                </div>
                <div className="text-2xl font-bold font-mono text-cyan-400 mt-1">
                  {kpis.premiumUsers}
                </div>
                <div className="text-[11px] text-gray-500 mt-1">
                  {kpis.conversionRate}% conversion
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setUserFilter('unverified');
                  setMainTab('users');
                }}
                className="text-left rounded-xl bg-[#0e1015] hover:bg-[#14171f] border border-white/[0.08] p-4 transition-colors"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Unverified
                </div>
                <div
                  className={`text-2xl font-bold font-mono mt-1 ${
                    kpis.unverifiedUsers > 0 ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  {kpis.unverifiedUsers}
                </div>
                <div className="text-[11px] text-amber-400/80 mt-1">
                  {kpis.unverifiedUsers > 0 ? 'Click to review →' : 'All confirmed'}
                </div>
              </button>

              <div className="rounded-xl bg-[#0e1015] border border-white/[0.08] p-4">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Est. Live MRR
                </div>
                <div className="text-2xl font-bold font-mono text-emerald-400 mt-1">
                  ${kpis.estimatedMrr.toFixed(2)}
                </div>
                <div className="text-[11px] text-gray-500 mt-1">@ $3.99/mo</div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSupportSubTab('refunds');
                  setMainTab('support');
                }}
                className="text-left rounded-xl bg-[#0e1015] hover:bg-[#14171f] border border-white/[0.08] p-4 transition-colors"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Pending Refunds
                </div>
                <div
                  className={`text-2xl font-bold font-mono mt-1 ${
                    kpis.pendingRefunds > 0 ? 'text-rose-400' : 'text-white'
                  }`}
                >
                  {kpis.pendingRefunds}
                </div>
                <div className="text-[11px] text-gray-500 mt-1">
                  Autopilot: {autopilot ? 'ON' : 'OFF'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSupportSubTab('tickets');
                  setMainTab('support');
                }}
                className="text-left rounded-xl bg-[#0e1015] hover:bg-[#14171f] border border-white/[0.08] p-4 transition-colors"
              >
                <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                  Open Tickets
                </div>
                <div
                  className={`text-2xl font-bold font-mono mt-1 ${
                    kpis.openTickets > 0 ? 'text-amber-400' : 'text-white'
                  }`}
                >
                  {kpis.openTickets}
                </div>
                <div className="text-[11px] text-gray-500 mt-1">{tickets.length} total logged</div>
              </button>
            </div>

            {/* Subscription Economics & Promo Simulator */}
            <section className="rounded-2xl bg-[#0e1015] border border-white/[0.08] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-white">
                    Subscription Economics &amp; Promo Simulator
                  </h2>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Model BooTube Premium MRR, Stripe processing fees (2.9% + $0.30), and net profit after fixed infrastructure.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSimDiscountPct(0);
                    setSimBasePrice(3.99);
                    setSimSubscribers(250);
                    setSimFixedInfra(45);
                  }}
                  className="self-start sm:self-auto px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-gray-300"
                >
                  Reset Defaults
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 bg-[#14171f] border border-white/[0.07] rounded-xl p-3.5">
                {/* Col 1: Promo Discount */}
                <div className="flex flex-col gap-2 bg-white/[0.02] border border-white/[0.07] rounded-lg p-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    <span>Promo Discount</span>
                    <span className="font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/25 px-1.5 py-0.5 rounded text-[10.5px]">
                      {simDiscountPct > 0 ? `${simDiscountPct}% OFF` : 'RETAIL'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10.5px] text-gray-500 mb-1">Slider (0% – 50%)</span>
                    <div className="h-9 flex items-center bg-[#08090a] border border-white/12 rounded-md px-2.5">
                      <input
                        type="range"
                        min={0}
                        max={50}
                        step={5}
                        value={simDiscountPct}
                        onChange={(e) => setSimDiscountPct(Number(e.target.value))}
                        className="w-full cursor-pointer"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-5 gap-1 mt-auto pt-1">
                    {[0, 10, 20, 30, 50].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setSimDiscountPct(pct)}
                        className={`font-mono text-[10.5px] py-1 rounded border transition-colors ${
                          simDiscountPct === pct
                            ? 'bg-cyan-500/20 border-cyan-400/50 text-white'
                            : 'bg-white/[0.04] border-white/[0.07] text-gray-400 hover:text-white'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* Col 2: Base Price */}
                <div className="flex flex-col gap-2 bg-white/[0.02] border border-white/[0.07] rounded-lg p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    Monthly Price (USD)
                  </div>
                  <div>
                    <span className="block text-[10.5px] text-gray-500 mb-1">Retail Subscription</span>
                    <input
                      type="number"
                      step="0.50"
                      min="1"
                      value={simBasePrice}
                      onChange={(e) => setSimBasePrice(Math.max(1, Number(e.target.value) || 3.99))}
                      className="w-full h-9 px-2.5 rounded-md bg-[#08090a] border border-white/12 font-mono text-sm text-white focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <span className="text-[11px] text-gray-500 mt-auto">
                    Effective: <strong className="text-emerald-400 font-mono">${simEffectivePrice.toFixed(2)}/mo</strong>
                  </span>
                </div>

                {/* Col 3: Subscribers */}
                <div className="flex flex-col gap-2 bg-white/[0.02] border border-white/[0.07] rounded-lg p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    Paying Subscribers
                  </div>
                  <div>
                    <span className="block text-[10.5px] text-gray-500 mb-1">Target Active Count</span>
                    <input
                      type="number"
                      step="25"
                      min="1"
                      value={simSubscribers}
                      onChange={(e) => setSimSubscribers(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full h-9 px-2.5 rounded-md bg-[#08090a] border border-white/12 font-mono text-sm text-white focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <span className="text-[11px] text-gray-500 mt-auto">
                    Current live: <strong className="text-cyan-400 font-mono">{kpis.premiumUsers}</strong>
                  </span>
                </div>

                {/* Col 4: Infra Overhead */}
                <div className="flex flex-col gap-2 bg-white/[0.02] border border-white/[0.07] rounded-lg p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                    Monthly Infra Cost
                  </div>
                  <div>
                    <span className="block text-[10.5px] text-gray-500 mb-1">Supabase + Resend + DO</span>
                    <input
                      type="number"
                      step="5"
                      min="0"
                      value={simFixedInfra}
                      onChange={(e) => setSimFixedInfra(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full h-9 px-2.5 rounded-md bg-[#08090a] border border-white/12 font-mono text-sm text-white focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <span className="text-[11px] text-gray-500 mt-auto">
                    Break-even: <strong className="text-white font-mono">{Math.ceil(simFixedInfra / Math.max(0.1, simEffectivePrice - simStripePerSub))}</strong> subs
                  </span>
                </div>
              </div>

              {/* Simulator Results Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-lg bg-[#14171f] border border-white/[0.07] p-3.5">
                  <div className="text-[11px] text-gray-400">Projected Gross MRR</div>
                  <div className="text-xl font-bold font-mono text-white mt-0.5">
                    ${simGrossMrr.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#14171f] border border-white/[0.07] p-3.5">
                  <div className="text-[11px] text-gray-400">Stripe Fees (2.9% + 30¢)</div>
                  <div className="text-xl font-bold font-mono text-amber-300 mt-0.5">
                    -${simTotalStripe.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#14171f] border border-white/[0.07] p-3.5">
                  <div className="text-[11px] text-gray-400">Net Monthly Profit</div>
                  <div
                    className={`text-xl font-bold font-mono mt-0.5 ${
                      simNetProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {simNetProfit >= 0 ? '+' : ''}${simNetProfit.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-lg bg-[#14171f] border border-white/[0.07] p-3.5">
                  <div className="text-[11px] text-gray-400">Net Margin</div>
                  <div className="text-xl font-bold font-mono text-cyan-400 mt-0.5">
                    {simNetMargin.toFixed(1)}%
                  </div>
                </div>
              </div>
            </section>

            {/* Recent Signups Preview */}
            <section className="rounded-2xl bg-[#0e1015] border border-white/[0.08] p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-bold text-white">Recent Signups</h2>
                <button
                  onClick={() => setMainTab('users')}
                  className="text-xs font-semibold text-cyan-400 hover:text-cyan-300"
                >
                  View all {kpis.totalUsers} users →
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/[0.07] text-gray-400 uppercase text-[10.5px]">
                      <th className="py-2 pr-4">Email</th>
                      <th className="py-2 pr-4">Verification</th>
                      <th className="py-2 pr-4">Plan</th>
                      <th className="py-2 pr-4">Signed Up</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {users.slice(0, 6).map((u) => (
                      <tr key={u.id} className="hover:bg-white/[0.02]">
                        <td className="py-2.5 pr-4 font-mono text-white">{u.email}</td>
                        <td className="py-2.5 pr-4">
                          {u.email_confirmed_at ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 text-[10.5px] font-semibold">
                              Verified
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25 text-[10.5px] font-semibold">
                              Waiting
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[10.5px] font-semibold uppercase ${
                              u.subscription_status === 'active'
                                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                                : u.subscription_status === 'canceled'
                                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/25'
                                : 'bg-white/[0.06] text-gray-300 border border-white/10'
                            }`}
                          >
                            {u.subscription_status === 'active' ? 'Premium' : u.subscription_status}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 text-gray-400 font-mono">
                          {new Date(u.created_at).toLocaleDateString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* ================================================================
            TAB 2: USERS & SUBSCRIPTIONS
           ================================================================ */}
        {mainTab === 'users' && (
          <section className="rounded-2xl bg-[#0e1015] border border-white/[0.08] p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">User Directory &amp; Account Controls</h2>
                <p className="text-xs text-gray-400 mt-0.5">
                  Manually confirm stuck verification accounts or grant/revoke comp BooTube Premium access.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search email or Stripe ID..."
                  className="h-9 px-3 rounded-lg bg-[#08090a] border border-white/12 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500 w-56"
                />
                {(['all', 'premium', 'free', 'unverified'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setUserFilter(f)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize border transition-colors ${
                      userFilter === f
                        ? 'bg-cyan-500/20 border-cyan-400/50 text-white'
                        : 'bg-white/[0.03] border-white/[0.08] text-gray-400 hover:text-white'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto border border-white/[0.07] rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#14171f] text-gray-400 uppercase text-[10.5px]">
                  <tr>
                    <th className="py-3 px-4">User Email</th>
                    <th className="py-3 px-3">Auth Status</th>
                    <th className="py-3 px-3">Plan</th>
                    <th className="py-3 px-3">Custom Words</th>
                    <th className="py-3 px-3">Last Sign-In</th>
                    <th className="py-3 px-4 text-right">Quick Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {filteredUsers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-gray-500">
                        No users match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredUsers.map((u) => {
                      const isBusy = busyUserId === u.id;
                      const isPremium = u.subscription_status === 'active';
                      return (
                        <tr key={u.id} className="hover:bg-white/[0.02]">
                          <td className="py-3 px-4">
                            <div className="font-mono text-white font-medium">{u.email}</div>
                            <div className="text-[10px] font-mono text-gray-500 mt-0.5">
                              {u.stripe_customer_id ? `Stripe: ${u.stripe_customer_id}` : `UID: ${u.id.slice(0, 8)}…`}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            {u.email_confirmed_at ? (
                              <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 text-[10.5px] font-semibold">
                                Verified
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25 text-[10.5px] font-semibold">
                                Waiting Verification
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10.5px] font-semibold uppercase ${
                                isPremium
                                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                                  : u.subscription_status === 'canceled'
                                  ? 'bg-rose-500/15 text-rose-300 border border-rose-500/25'
                                  : 'bg-white/[0.06] text-gray-300 border border-white/10'
                              }`}
                            >
                              {isPremium ? 'Premium' : u.subscription_status}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono text-gray-300">
                            {u.custom_words_count}
                          </td>
                          <td className="py-3 px-3 font-mono text-gray-400">
                            {u.last_sign_in_at
                              ? new Date(u.last_sign_in_at).toLocaleDateString()
                              : 'Never'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {!u.email_confirmed_at && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleUserAction(u.id, 'confirm_email')}
                                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/30 disabled:opacity-50"
                                >
                                  Confirm Email
                                </button>
                              )}
                              {isPremium ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleUserAction(u.id, 'set_subscription', 'free')}
                                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white/[0.06] hover:bg-rose-500/20 text-gray-300 hover:text-rose-200 border border-white/10 disabled:opacity-50"
                                >
                                  Set Free
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleUserAction(u.id, 'set_subscription', 'active')}
                                  className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/30 disabled:opacity-50"
                                >
                                  Grant Premium
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* ================================================================
            TAB 3: SUPPORT TICKETS & REFUND QUEUE
           ================================================================ */}
        {mainTab === 'support' && (
          <div className="space-y-5">
            {/* Sub-tab Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-xl bg-[#0e1015] border border-white/[0.08] p-1">
                <button
                  onClick={() => setSupportSubTab('tickets')}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
                    supportSubTab === 'tickets'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  Support Tickets ({kpis.openTickets} open)
                </button>
                <button
                  onClick={() => setSupportSubTab('refunds')}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
                    supportSubTab === 'refunds'
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  Refund Queue ({kpis.pendingRefunds} pending)
                </button>
              </div>

              {supportSubTab === 'refunds' && (
                <div className="flex items-center gap-3 px-4 py-2 rounded-xl bg-[#0e1015] border border-white/[0.08]">
                  <span className="text-xs font-semibold text-gray-300">
                    Gemini Refund Autopilot
                  </span>
                  <button
                    onClick={handleAutopilotToggle}
                    disabled={updatingAutopilot}
                    className={`relative w-10 h-5 rounded-full transition-colors ${
                      autopilot ? 'bg-emerald-500' : 'bg-white/15'
                    }`}
                  >
                    <div
                      className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                        autopilot ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              )}
            </div>

            {supportSubTab === 'tickets' ? (
              <section className="rounded-2xl bg-[#0e1015] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setTicketFilter('open')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      ticketFilter === 'open'
                        ? 'bg-amber-500/15 border-amber-500/30 text-amber-200'
                        : 'bg-white/[0.03] border-white/[0.08] text-gray-400'
                    }`}
                  >
                    Open ({tickets.filter((t) => t.status === 'open').length})
                  </button>
                  <button
                    onClick={() => setTicketFilter('resolved')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      ticketFilter === 'resolved'
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
                        : 'bg-white/[0.03] border-white/[0.08] text-gray-400'
                    }`}
                  >
                    Resolved ({tickets.filter((t) => t.status === 'resolved').length})
                  </button>
                </div>

                {filteredTickets.length === 0 ? (
                  <div className="py-14 text-center text-sm text-gray-500">
                    No {ticketFilter} support tickets right now. New submissions from{' '}
                    <span className="font-mono text-gray-400">bootube.app/support</span> will appear here automatically.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredTickets.map((t) => (
                      <div
                        key={t.id}
                        className="rounded-xl bg-[#14171f] border border-white/[0.08] p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-xs font-bold text-cyan-300 bg-cyan-500/10 border border-cyan-500/25 px-2 py-0.5 rounded">
                              #{t.ticketId}
                            </span>
                            <span className="text-sm font-bold text-white">{t.name}</span>
                            <span className="text-xs font-mono text-gray-400">&lt;{t.email}&gt;</span>
                            <span className="text-[10.5px] uppercase font-bold px-2 py-0.5 rounded bg-white/[0.06] text-gray-300">
                              {t.platform}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-gray-500">
                            {new Date(t.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-xs text-gray-200 whitespace-pre-wrap bg-[#08090a] border border-white/[0.06] rounded-lg p-3 leading-relaxed">
                          {t.description}
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <a
                            href={`mailto:${t.email}?subject=${encodeURIComponent(
                              `Re: BooTube Support Ticket #${t.ticketId}`
                            )}`}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/[0.06] hover:bg-white/[0.12] text-gray-200 border border-white/10"
                          >
                            Reply via Email
                          </a>
                          <button
                            type="button"
                            disabled={busyTicketId === t.id}
                            onClick={() =>
                              handleTicketStatus(t.id, t.status === 'open' ? 'resolved' : 'open')
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border disabled:opacity-50 ${
                              t.status === 'open'
                                ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border-emerald-500/30'
                                : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border-amber-500/30'
                            }`}
                          >
                            {t.status === 'open' ? 'Mark Resolved' : 'Reopen'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <section className="rounded-2xl bg-[#0e1015] border border-white/[0.08] p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setRefundSubTab('pending')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      refundSubTab === 'pending'
                        ? 'bg-rose-500/15 border-rose-500/30 text-rose-200'
                        : 'bg-white/[0.03] border-white/[0.08] text-gray-400'
                    }`}
                  >
                    Pending ({requests.filter((r) => r.status === 'pending').length})
                  </button>
                  <button
                    onClick={() => setRefundSubTab('resolved')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      refundSubTab === 'resolved'
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-200'
                        : 'bg-white/[0.03] border-white/[0.08] text-gray-400'
                    }`}
                  >
                    Resolved ({requests.filter((r) => r.status !== 'pending').length})
                  </button>
                </div>

                {filteredRefunds.length === 0 ? (
                  <div className="py-14 text-center text-sm text-gray-500">
                    No {refundSubTab} refund requests in queue.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {filteredRefunds.map((req) => (
                      <div
                        key={req.id}
                        className="rounded-xl bg-[#14171f] border border-white/[0.08] p-5 space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.06]">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-sm font-bold text-white">{req.email}</span>
                            <span className="text-[10.5px] uppercase font-bold px-2 py-0.5 rounded bg-white/[0.07] text-gray-300">
                              {req.reason_category.replace(/_/g, ' ')}
                            </span>
                            <span className="text-[10.5px] uppercase font-bold px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                              {req.request_type === 'cancel_and_refund' ? 'Refund Requested' : 'Cancel Only'}
                            </span>
                          </div>
                          <span className="text-xs font-mono text-gray-500">
                            {new Date(req.created_at).toLocaleString()}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <div className="text-[10.5px] uppercase tracking-wider font-bold text-gray-400">
                              Customer Statement
                            </div>
                            <p className="text-xs text-gray-200 bg-[#08090a] border border-white/[0.06] rounded-lg p-3 italic">
                              &ldquo;{req.user_explanation || 'No explanation provided.'}&rdquo;
                            </p>
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-[10.5px] uppercase tracking-wider font-bold text-cyan-400">
                              Gemini AI Evaluation
                            </div>
                            {req.ai_assessment ? (
                              <div className="p-3 rounded-lg bg-[#08090a] border border-white/[0.08] space-y-1.5">
                                <div className="flex items-center justify-between text-xs">
                                  <span
                                    className={`font-bold uppercase ${
                                      req.ai_assessment.recommendation === 'approve'
                                        ? 'text-emerald-400'
                                        : 'text-rose-400'
                                    }`}
                                  >
                                    {req.ai_assessment.recommendation}
                                  </span>
                                  <span className="font-mono text-gray-400">
                                    {(req.ai_assessment.confidence * 100).toFixed(0)}% confidence
                                  </span>
                                </div>
                                <p className="text-xs text-gray-300">{req.ai_assessment.justification}</p>
                              </div>
                            ) : (
                              <div className="p-3 rounded-lg bg-[#08090a] border border-white/[0.06] text-xs text-gray-500">
                                No AI assessment recorded.
                              </div>
                            )}
                          </div>
                        </div>

                        {req.status === 'pending' ? (
                          <div className="pt-3 border-t border-white/[0.06] space-y-3">
                            <textarea
                              rows={2}
                              placeholder="Optional note to include in customer email..."
                              value={adminNotes[req.id] || ''}
                              onChange={(e) =>
                                setAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                              }
                              className="w-full rounded-lg bg-[#08090a] border border-white/12 p-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                disabled={resolvingId === req.id}
                                onClick={() => handleResolveRefund(req.id, 'rejected')}
                                className="px-4 py-2 rounded-lg text-xs font-bold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 disabled:opacity-50"
                              >
                                Decline Request
                              </button>
                              <button
                                disabled={resolvingId === req.id}
                                onClick={() => handleResolveRefund(req.id, 'approved')}
                                className="px-4 py-2 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-black disabled:opacity-50"
                              >
                                {resolvingId === req.id ? 'Processing...' : 'Approve & Issue Stripe Refund'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-xs">
                            <span className="text-gray-400">
                              Decision:{' '}
                              <strong
                                className={
                                  req.status === 'approved' ? 'text-emerald-400' : 'text-rose-400'
                                }
                              >
                                {req.status.toUpperCase()}
                              </strong>
                            </span>
                            {req.admin_notes && (
                              <span className="text-gray-400 italic">Note: &ldquo;{req.admin_notes}&rdquo;</span>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* ================================================================
            TAB 4: SYSTEM HEALTH & GO-LIVE DIAGNOSTICS
           ================================================================ */}
        {mainTab === 'system' && diagnostics && (
          <div className="space-y-6">
            <section className="rounded-2xl bg-[#0e1015] border border-white/[0.08] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-white">Live Production Readiness Checks</h2>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Real-time environment &amp; service health snapshot from the Next.js backend.
                  </p>
                </div>
                <span className="text-[11px] font-mono text-gray-500">
                  Checked: {new Date(diagnostics.checkedAt).toLocaleTimeString()}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="rounded-xl bg-[#14171f] border border-white/[0.08] p-4 flex items-start justify-between">
                  <div>
                    <div className="text-xs font-bold text-white">Supabase Auth &amp; Postgres</div>
                    <div className="text-[11px] font-mono text-gray-400 mt-1 truncate max-w-[220px]">
                      {diagnostics.supabaseUrl}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10.5px] font-bold ${
                      diagnostics.supabaseConnected
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                    }`}
                  >
                    {diagnostics.supabaseConnected ? 'CONNECTED' : 'ERROR'}
                  </span>
                </div>

                <div className="rounded-xl bg-[#14171f] border border-white/[0.08] p-4 flex items-start justify-between">
                  <div>
                    <div className="text-xs font-bold text-white">Stripe Billing Mode</div>
                    <div className="text-[11px] text-gray-400 mt-1">
                      Price ID: {diagnostics.stripePriceConfigured ? 'Set' : 'Missing'} · Webhook:{' '}
                      {diagnostics.stripeWebhookConfigured ? 'Set' : 'Missing'}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10.5px] font-bold uppercase ${
                      diagnostics.stripeMode === 'live'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : diagnostics.stripeMode === 'test'
                        ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                        : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                    }`}
                  >
                    {diagnostics.stripeMode}
                  </span>
                </div>

                <div className="rounded-xl bg-[#14171f] border border-white/[0.08] p-4 flex items-start justify-between">
                  <div>
                    <div className="text-xs font-bold text-white">Resend Transactional Email</div>
                    <div className="text-[11px] font-mono text-gray-400 mt-1 truncate max-w-[220px]">
                      {diagnostics.resendFromEmail}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10.5px] font-bold ${
                      diagnostics.resendConfigured
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {diagnostics.resendConfigured ? 'CONFIGURED' : 'MISSING'}
                  </span>
                </div>

                <div className="rounded-xl bg-[#14171f] border border-white/[0.08] p-4 flex items-start justify-between">
                  <div>
                    <div className="text-xs font-bold text-white">Gemini Refund Autopilot</div>
                    <div className="text-[11px] text-gray-400 mt-1">
                      Model: gemini-2.5-flash · Mode: {autopilot ? 'Active' : 'Manual Review'}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10.5px] font-bold ${
                      diagnostics.geminiConfigured
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {diagnostics.geminiConfigured ? 'READY' : 'NO API KEY'}
                  </span>
                </div>
              </div>
            </section>

            {/* Quick External Dashboards */}
            <section className="rounded-2xl bg-[#0e1015] border border-white/[0.08] p-5">
              <h2 className="text-sm font-bold text-white mb-3">Quick Launch Links</h2>
              <div className="flex flex-wrap gap-2.5">
                <a
                  href="https://supabase.com/dashboard/project/fwqybddfbkxqezxgrwsi/auth/users"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-gray-200"
                >
                  Supabase Auth Users ↗
                </a>
                <a
                  href="https://dashboard.stripe.com"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-gray-200"
                >
                  Stripe Dashboard ↗
                </a>
                <a
                  href="https://resend.com/emails"
                  target="_blank"
                  rel="noreferrer"
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-gray-200"
                >
                  Resend Email Logs ↗
                </a>
                <Link
                  href="/support"
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-gray-200"
                >
                  Public Support Form →
                </Link>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
