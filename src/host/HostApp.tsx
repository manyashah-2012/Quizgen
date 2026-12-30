import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Eye,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  Swords,
  Trophy,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, formatDateShort, formatDuration, formatModeLabel } from '../lib/api';
import { BrandLogo, UserAvatar } from '../components/BrandMark';
import type {
  HostOverview,
  HostRoomSummary,
  HostUserDetail,
  LeaderboardEntry,
  RoomConfig,
  RoomStatus,
  TeamLeaderboardEntry,
} from '../shared/types';

interface HostStatusResponse {
  authenticated: boolean;
  needsSetup: boolean;
  envConfigured: boolean;
  adminEmail: string;
}

interface HostRoomDetail {
  id: string;
  code: string;
  quizTitle: string;
  quizTopic: string;
  difficulty: string;
  hostName: string;
  status: RoomStatus;
  config: RoomConfig;
  totalQuestions: number;
  currentQuestionIndex: number;
  createdAt: string;
  expiresAt: string;
  participants: Array<{
    id: string;
    displayName: string;
    status: string;
    isReady: boolean;
    isHost: boolean;
    score: number;
    correctCount: number;
    answeredCount: number;
    joinedAt: string | null;
    lastSeenAt: string | null;
  }>;
  leaderboard: LeaderboardEntry[];
  teamLeaderboard: TeamLeaderboardEntry[];
}

function formatDateTime(iso: string | null): string {
  if (!iso) return 'Never';
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatEventLabel(type: string): string {
  return type
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export default function HostApp() {
  const [checking, setChecking] = useState(true);
  const [status, setStatus] = useState<HostStatusResponse | null>(null);

  // Auth form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Dashboard state
  const [overview, setOverview] = useState<HostOverview | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [tab, setTab] = useState<'users' | 'activity' | 'rooms'>('users');
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'logged_in' | 'online'>('all');
  const [activityFilter, setActivityFilter] = useState('all');
  const [autoRefresh, setAutoRefresh] = useState(true);

  // Selected user drill-down
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [userDetail, setUserDetail] = useState<HostUserDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailTab, setDetailTab] = useState<'activity' | 'quizzes' | 'attempts' | 'rooms'>('activity');
  const [expandedQuizId, setExpandedQuizId] = useState<string | null>(null);
  const [expandedAttemptId, setExpandedAttemptId] = useState<string | null>(null);

  // Selected room drill-down
  const [selectedRoomCode, setSelectedRoomCode] = useState<string | null>(null);
  const [roomDetail, setRoomDetail] = useState<HostRoomDetail | null>(null);
  const [loadingRoom, setLoadingRoom] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const res = await apiRequest<HostStatusResponse>('/api/host/status');
      setStatus(res);
      if (res.adminEmail) setEmail((prev) => prev || res.adminEmail);
    } catch {
      setStatus({
        authenticated: false,
        needsSetup: false,
        envConfigured: false,
        adminEmail: '',
      });
    } finally {
      setChecking(false);
    }
  }, []);

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoadingOverview(true);
    try {
      const res = await apiRequest<HostOverview>('/api/host/overview');
      setOverview(res);
    } catch {
      // If session expired, refresh status
      void loadStatus();
    } finally {
      if (!silent) setLoadingOverview(false);
    }
  }, [loadStatus]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (status?.authenticated) {
      void loadOverview();
    }
  }, [status?.authenticated, loadOverview]);

  // Auto-refresh every 10s while signed in
  useEffect(() => {
    if (!status?.authenticated || !autoRefresh) return;
    const id = window.setInterval(() => {
      void loadOverview(true);
    }, 10000);
    return () => clearInterval(id);
  }, [status?.authenticated, autoRefresh, loadOverview]);

  async function openUserDetail(userId: string) {
    setSelectedUserId(userId);
    setSelectedRoomCode(null);
    setDetailTab('activity');
    setExpandedQuizId(null);
    setExpandedAttemptId(null);
    setLoadingDetail(true);
    try {
      const res = await apiRequest<HostUserDetail>(`/api/host/users/${userId}`);
      setUserDetail(res);
    } catch {
      setUserDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }

  async function openRoomDetail(code: string) {
    setSelectedRoomCode(code);
    setSelectedUserId(null);
    setLoadingRoom(true);
    try {
      const res = await apiRequest<{ room: HostRoomDetail }>(`/api/host/rooms/${code}`);
      setRoomDetail(res.room);
    } catch {
      setRoomDetail(null);
    } finally {
      setLoadingRoom(false);
    }
  }

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError('');
    if (status?.needsSetup && password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthLoading(true);
    try {
      const endpoint = status?.needsSetup ? '/api/host/setup' : '/api/host/login';
      await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setPassword('');
      setConfirmPassword('');
      await loadStatus();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/host/logout', { method: 'POST' });
    } catch {
      // Ignore network errors on logout
    }
    setOverview(null);
    setSelectedUserId(null);
    setUserDetail(null);
    setSelectedRoomCode(null);
    setRoomDetail(null);
    await loadStatus();
  }

  const filteredUsers = useMemo(() => {
    if (!overview) return [];
    const q = userSearch.trim().toLowerCase();
    return overview.users.filter((u) => {
      if (userFilter === 'online' && !u.isOnline) return false;
      if (userFilter === 'logged_in' && !u.hasActiveSession) return false;
      if (q) {
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [overview, userSearch, userFilter]);

  const filteredActivity = useMemo(() => {
    if (!overview) return [];
    if (activityFilter === 'all') return overview.recentActivity;
    return overview.recentActivity.filter((e) => e.type === activityFilter);
  }, [overview, activityFilter]);

  if (checking) {
    return (
      <div className="min-h-screen bg-[#0B1220] flex flex-col items-center justify-center gap-4">
        <BrandLogo />
        <Loader2 className="w-5 h-5 text-[#14B8A6] animate-spin" />
      </div>
    );
  }

  // Login or First-Run Bootstrap Claim Screen
  if (!status?.authenticated) {
    const isSetup = Boolean(status?.needsSetup);
    return (
      <div className="min-h-screen bg-[#0B1220] text-[#F8FAFC] flex flex-col">
        <header className="w-full max-w-5xl mx-auto px-6 py-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo />
            <span className="text-xs font-medium text-[#38BDF8]">Host Console</span>
          </div>
          <a
            href="/"
            className="inline-flex items-center gap-1.5 text-sm text-[#94A3B8] hover:text-[#F8FAFC]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to QuizGen
          </a>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-10">
          <form
            onSubmit={handleAuthSubmit}
            className="w-full max-w-md rounded-2xl bg-[#111C2E] border border-[#263449] p-7 sm:p-8 shadow-2xl space-y-5"
          >
            <div className="space-y-2">
              <div className="w-10 h-10 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 flex items-center justify-center">
                <Shield className="w-5 h-5 text-[#14B8A6]" />
              </div>
              <h1 className="text-xl font-bold text-[#F8FAFC]">
                {isSetup ? 'Claim Host Console' : 'Host Sign In'}
              </h1>
              <p className="text-sm text-[#94A3B8] leading-relaxed">
                {isSetup
                  ? 'First-time setup: enter your host email and choose a password (at least 8 characters) to lock this monitoring portal.'
                  : 'Sign in with your host credentials to monitor signed-in users, created quizzes, attempts, and multiplayer rooms.'}
              </p>
            </div>

            <div>
              <label htmlFor="host-email" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Host Email
              </label>
              <input
                id="host-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="quizgen.quizarena@gmail.com"
                autoComplete="email"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
              />
            </div>

            <div>
              <label htmlFor="host-password" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                {isSetup ? 'Create Host Password' : 'Password'}
              </label>
              <input
                id="host-password"
                type="password"
                required
                minLength={isSetup ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isSetup ? 'At least 8 characters' : 'Enter host password'}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
              />
            </div>

            {isSetup && (
              <div>
                <label htmlFor="host-confirm" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Confirm Password
                </label>
                <input
                  id="host-confirm"
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter host password"
                  autoComplete="new-password"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
                />
              </div>
            )}

            {authError && (
              <p className="text-sm text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl px-3.5 py-2.5">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] disabled:opacity-60 text-[#0B1220] text-sm font-semibold transition-colors glow-teal"
            >
              {authLoading
                ? isSetup
                  ? 'Saving credentials...'
                  : 'Signing in...'
                : isSetup
                ? 'Set Host Credentials & Enter'
                : 'Sign In to Host Console'}
            </button>
          </form>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0B1220] text-[#F8FAFC] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 h-16 bg-[#0B1220]/95 backdrop-blur border-b border-[#263449] px-4 sm:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo />
          <span className="hidden sm:inline text-xs font-medium text-[#38BDF8] whitespace-nowrap">
            Host Monitoring Console
          </span>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              autoRefresh
                ? 'bg-[#14B8A6]/12 border-[#14B8A6]/40 text-[#14B8A6]'
                : 'bg-[#1E293B] border-[#263449] text-[#94A3B8]'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            Auto-refresh {autoRefresh ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            onClick={() => void loadOverview()}
            disabled={loadingOverview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E293B] border border-[#263449] hover:border-[#38BDF8] text-xs font-medium text-[#F8FAFC]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <a
            href="/"
            className="px-3 py-1.5 rounded-lg bg-[#1E293B] border border-[#263449] hover:border-[#14B8A6] text-xs font-medium text-[#F8FAFC] whitespace-nowrap"
          >
            Main App
          </a>
          <button
            type="button"
            onClick={() => void handleLogout()}
            title="Sign out"
            aria-label="Sign out of Host Console"
            className="p-2 rounded-lg text-[#94A3B8] hover:text-[#EF4444] hover:bg-[#1E293B]"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#F8FAFC]">
              Site Activity & User Overview
            </h1>
            <p className="mt-1 text-sm text-[#94A3B8]">
              Signed in as {status.adminEmail} · Click any user’s name to inspect their full activity.
            </p>
          </div>
          {overview && (
            <p className="text-xs text-[#64748B] font-mono tabular-nums">
              Updated {formatDateTime(overview.generatedAt)}
            </p>
          )}
        </div>

        {/* KPI Cards */}
        <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-4">
            <p className="text-xs text-[#94A3B8]">Total Users</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#F8FAFC]">
              {overview?.stats.totalUsers ?? '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-4">
            <p className="text-xs text-[#94A3B8]">Logged In</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#38BDF8]">
              {overview?.stats.loggedInUsers ?? '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-4">
            <p className="text-xs text-[#94A3B8]">Active (10m)</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#22C55E]">
              {overview?.stats.onlineNow ?? '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-4">
            <p className="text-xs text-[#94A3B8]">Quizzes Created</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#14B8A6]">
              {overview?.stats.totalQuizzes ?? '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-4">
            <p className="text-xs text-[#94A3B8]">Attempts</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#F8FAFC]">
              {overview?.stats.totalAttempts ?? '—'}
            </p>
          </div>
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-4">
            <p className="text-xs text-[#94A3B8]">Active Rooms</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#F59E0B]">
              {overview ? `${overview.stats.activeRooms}/${overview.stats.totalRooms}` : '—'}
            </p>
          </div>
        </section>

        {/* Main Section Tabs */}
        <div className="inline-flex p-1 rounded-xl bg-[#111C2E] border border-[#263449] gap-1 max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
              tab === 'users'
                ? 'bg-[#14B8A6] text-[#0B1220]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Users className="w-4 h-4" />
            Users ({overview?.users.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('activity')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
              tab === 'activity'
                ? 'bg-[#14B8A6] text-[#0B1220]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Activity className="w-4 h-4" />
            Activity Log ({overview?.recentActivity.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('rooms')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
              tab === 'rooms'
                ? 'bg-[#14B8A6] text-[#0B1220]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Swords className="w-4 h-4" />
            Rooms ({overview?.rooms.length ?? 0})
          </button>
        </div>

        {/* TAB 1: USERS TABLE */}
        {tab === 'users' && (
          <section className="rounded-2xl bg-[#111C2E] border border-[#263449] overflow-hidden">
            <div className="p-4 border-b border-[#263449] flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search by name or email..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#14B8A6]"
                />
              </div>
              <div className="inline-flex p-1 rounded-xl bg-[#0B1220] border border-[#263449] gap-1 self-start">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'logged_in', label: 'Logged In' },
                    { id: 'online', label: 'Active Now' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setUserFilter(f.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
                      userFilter === f.id
                        ? 'bg-[#1E293B] text-[#F8FAFC]'
                        : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredUsers.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#94A3B8]">
                No users match the current view yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-[#94A3B8] border-b border-[#263449] bg-[#0B1220]/50">
                    <tr>
                      <th className="px-5 py-3 font-medium">User</th>
                      <th className="px-4 py-3 font-medium">Session Status</th>
                      <th className="px-4 py-3 font-medium text-right">Quizzes</th>
                      <th className="px-4 py-3 font-medium text-right">Attempts</th>
                      <th className="px-4 py-3 font-medium text-right">Avg Accuracy</th>
                      <th className="px-4 py-3 font-medium text-right">Rooms</th>
                      <th className="px-4 py-3 font-medium">Last Active</th>
                      <th className="px-5 py-3 font-medium text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#263449]">
                    {filteredUsers.map((u) => (
                      <tr
                        key={u.id}
                        onClick={() => void openUserDetail(u.id)}
                        className="hover:bg-[#1E293B]/45 cursor-pointer transition-colors"
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <UserAvatar name={u.displayName} color={u.avatarColor} size="sm" />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#F8FAFC] hover:text-[#14B8A6] transition-colors truncate">
                                {u.displayName}
                              </p>
                              <p className="text-xs text-[#94A3B8] truncate">{u.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          {u.isOnline ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#22C55E]">
                              <span className="w-2 h-2 rounded-full bg-[#22C55E]" />
                              Active now
                            </span>
                          ) : u.hasActiveSession ? (
                            <span className="text-xs font-medium text-[#38BDF8]">
                              Logged in
                            </span>
                          ) : (
                            <span className="text-xs text-[#64748B]">Signed out</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#F8FAFC]">
                          {u.quizCount}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#F8FAFC]">
                          {u.attemptCount}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#14B8A6]">
                          {u.attemptCount > 0 ? `${u.averageAccuracy}%` : '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#94A3B8]">
                          {u.roomsHosted + u.roomsJoined}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#94A3B8] whitespace-nowrap">
                          {formatDateTime(u.lastActiveAt || u.lastLoginAt)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void openUserDetail(u.id);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1E293B] border border-[#263449] hover:border-[#14B8A6] text-xs font-medium text-[#14B8A6]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: GLOBAL ACTIVITY LOG */}
        {tab === 'activity' && (
          <section className="rounded-2xl bg-[#111C2E] border border-[#263449] overflow-hidden">
            <div className="p-4 border-b border-[#263449] flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-[#F8FAFC]">Chronological Activity Feed</h2>
              <select
                value={activityFilter}
                onChange={(e) => setActivityFilter(e.target.value)}
                aria-label="Filter activity type"
                className="px-3 py-1.5 rounded-lg bg-[#0B1220] border border-[#263449] text-xs text-[#F8FAFC]"
              >
                <option value="all">All Events</option>
                <option value="register">Registrations</option>
                <option value="login">Sign Ins</option>
                <option value="logout">Sign Outs</option>
                <option value="quiz_created">Quizzes Created</option>
                <option value="quiz_updated">Quizzes Updated</option>
                <option value="quiz_deleted">Quizzes Deleted</option>
                <option value="attempt_completed">Practice Attempts</option>
                <option value="room_created">Rooms Created</option>
                <option value="room_joined">Rooms Joined</option>
                <option value="room_ended">Rooms Ended</option>
              </select>
            </div>

            {filteredActivity.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#94A3B8]">
                No activity events recorded yet. Events appear live as users interact with QuizGen.
              </div>
            ) : (
              <div className="divide-y divide-[#263449]">
                {filteredActivity.map((ev) => (
                  <div
                    key={ev.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 hover:bg-[#1E293B]/35"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-[#F8FAFC]">
                        {ev.userId ? (
                          <button
                            type="button"
                            onClick={() => void openUserDetail(ev.userId!)}
                            className="font-semibold text-[#14B8A6] hover:underline mr-1.5"
                          >
                            {ev.userName}
                          </button>
                        ) : (
                          <span className="font-semibold text-[#38BDF8] mr-1.5">
                            {ev.userName}
                          </span>
                        )}
                        <span className="text-[#CBD5E1]">{ev.summary}</span>
                      </p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        {formatEventLabel(ev.type)}
                        {ev.userEmail ? ` · ${ev.userEmail}` : ''}
                      </p>
                    </div>
                    <span className="text-xs text-[#94A3B8] font-mono tabular-nums whitespace-nowrap shrink-0">
                      {formatDateTime(ev.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: MULTIPLAYER ROOMS */}
        {tab === 'rooms' && (
          <section className="rounded-2xl bg-[#111C2E] border border-[#263449] overflow-hidden">
            {(!overview || overview.rooms.length === 0) ? (
              <div className="p-10 text-center text-sm text-[#94A3B8]">
                No multiplayer rooms have been created yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs text-[#94A3B8] border-b border-[#263449] bg-[#0B1220]/50">
                    <tr>
                      <th className="px-5 py-3 font-medium">Code</th>
                      <th className="px-4 py-3 font-medium">Quiz</th>
                      <th className="px-4 py-3 font-medium">Host</th>
                      <th className="px-4 py-3 font-medium">Mode</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium text-right">Players</th>
                      <th className="px-5 py-3 font-medium">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#263449]">
                    {overview.rooms.map((r: HostRoomSummary) => (
                      <tr
                        key={r.id}
                        onClick={() => void openRoomDetail(r.code)}
                        className="hover:bg-[#1E293B]/45 cursor-pointer transition-colors"
                      >
                        <td className="px-5 py-3.5 font-mono font-bold text-[#14B8A6]">
                          {r.code}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-[#F8FAFC]">{r.quizTitle}</p>
                          <p className="text-xs text-[#94A3B8]">{r.quizTopic}</p>
                        </td>
                        <td className="px-4 py-3.5 text-[#F8FAFC]">{r.hostName}</td>
                        <td className="px-4 py-3.5 text-xs text-[#94A3B8] whitespace-nowrap">
                          {r.mode === 'live' ? 'Live Battle' : 'Independent'}
                          {r.teamMode ? ' · Team' : ''}
                        </td>
                        <td className="px-4 py-3.5 text-xs capitalize text-[#38BDF8]">
                          {r.status}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#F8FAFC]">
                          {r.joinedCount}/{r.participantCount}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-[#94A3B8] whitespace-nowrap">
                          {formatDateTime(r.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      {/* USER DETAIL MODAL */}
      {selectedUserId && (
        <div
          className="fixed inset-0 z-50 bg-[#0B1220]/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setSelectedUserId(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] rounded-2xl bg-[#111C2E] border border-[#263449] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#263449] flex items-center justify-between gap-4 shrink-0">
              {userDetail ? (
                <div className="flex items-center gap-3.5 min-w-0">
                  <UserAvatar
                    name={userDetail.user.displayName}
                    color={userDetail.user.avatarColor}
                    size="md"
                  />
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-[#F8FAFC] truncate">
                      {userDetail.user.displayName}
                    </h2>
                    <p className="text-xs text-[#94A3B8] truncate">
                      {userDetail.user.email} · Joined {formatDateShort(userDetail.user.createdAt)} ·{' '}
                      {userDetail.user.isOnline
                        ? 'Active now'
                        : userDetail.user.hasActiveSession
                        ? 'Logged in'
                        : 'Signed out'}
                    </p>
                  </div>
                </div>
              ) : (
                <h2 className="text-base font-semibold text-[#F8FAFC]">User Activity Details</h2>
              )}
              <button
                type="button"
                onClick={() => setSelectedUserId(null)}
                className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B]"
                aria-label="Close user detail panel"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {loadingDetail || !userDetail ? (
              <div className="flex-1 flex items-center justify-center p-12">
                {loadingDetail ? (
                  <Loader2 className="w-6 h-6 text-[#14B8A6] animate-spin" />
                ) : (
                  <p className="text-sm text-[#94A3B8]">Could not load user activity.</p>
                )}
              </div>
            ) : (
              <>
                <div className="px-6 py-3 border-b border-[#263449] bg-[#0B1220]/40 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs shrink-0">
                  <div>
                    <span className="text-[#94A3B8]">Quizzes Created</span>
                    <p className="text-base font-bold font-mono text-[#14B8A6] tabular-nums">
                      {userDetail.quizzes.length}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#94A3B8]">Attempts</span>
                    <p className="text-base font-bold font-mono text-[#F8FAFC] tabular-nums">
                      {userDetail.attempts.length}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#94A3B8]">Avg Accuracy</span>
                    <p className="text-base font-bold font-mono text-[#38BDF8] tabular-nums">
                      {userDetail.user.attemptCount > 0 ? `${userDetail.user.averageAccuracy}%` : '—'}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#94A3B8]">Last Login</span>
                    <p className="text-xs font-medium text-[#F8FAFC] mt-1">
                      {formatDateTime(userDetail.user.lastLoginAt)}
                    </p>
                  </div>
                </div>

                <div className="px-6 pt-3 border-b border-[#263449] flex gap-1 overflow-x-auto shrink-0">
                  {(
                    [
                      { id: 'activity', label: `Timeline (${userDetail.activity.length})` },
                      { id: 'quizzes', label: `Quizzes (${userDetail.quizzes.length})` },
                      { id: 'attempts', label: `Attempts (${userDetail.attempts.length})` },
                      { id: 'rooms', label: `Rooms (${userDetail.rooms.length})` },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDetailTab(t.id)}
                      className={`px-3.5 py-2.5 text-xs sm:text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                        detailTab === t.id
                          ? 'border-[#14B8A6] text-[#14B8A6]'
                          : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-3">
                  {detailTab === 'activity' && (
                    userDetail.activity.length === 0 ? (
                      <p className="text-sm text-[#94A3B8] text-center py-8">
                        No activity logged for this user yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#263449] rounded-xl bg-[#0B1220]/50 border border-[#263449]">
                        {userDetail.activity.map((ev) => (
                          <div key={ev.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5">
                            <div>
                              <p className="text-sm text-[#F8FAFC]">{ev.summary}</p>
                              <p className="text-xs text-[#64748B]">{formatEventLabel(ev.type)}</p>
                            </div>
                            <span className="text-xs font-mono text-[#94A3B8] whitespace-nowrap">
                              {formatDateTime(ev.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )
                  )}

                  {detailTab === 'quizzes' && (
                    userDetail.quizzes.length === 0 ? (
                      <p className="text-sm text-[#94A3B8] text-center py-8">
                        This user has not saved any quizzes yet.
                      </p>
                    ) : (
                      userDetail.quizzes.map((q) => {
                        const expanded = expandedQuizId === q.id;
                        return (
                          <div
                            key={q.id}
                            className="rounded-xl bg-[#0B1220]/60 border border-[#263449] overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => setExpandedQuizId(expanded ? null : q.id)}
                              className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#1E293B]/40"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#F8FAFC] truncate">
                                  {q.title}
                                </p>
                                <p className="text-xs text-[#94A3B8]">
                                  {q.topic} · {q.difficulty} · {q.questions.length} questions · {q.sourceType} · {formatDateShort(q.createdAt)}
                                </p>
                              </div>
                              {expanded ? (
                                <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                              )}
                            </button>
                            {expanded && (
                              <div className="px-4 pb-4 pt-2 border-t border-[#263449] space-y-2.5">
                                {q.questions.map((ques, idx) => (
                                  <div key={ques.id} className="text-xs space-y-1">
                                    <p className="text-[#F8FAFC] font-medium">
                                      {idx + 1}. {ques.prompt}
                                    </p>
                                    <p className="text-[#22C55E]">
                                      Answer: {ques.correctAnswer}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )
                  )}

                  {detailTab === 'attempts' && (
                    userDetail.attempts.length === 0 ? (
                      <p className="text-sm text-[#94A3B8] text-center py-8">
                        This user has not completed any quiz attempts yet.
                      </p>
                    ) : (
                      userDetail.attempts.map((a) => {
                        const expanded = expandedAttemptId === a.id;
                        return (
                          <div
                            key={a.id}
                            className="rounded-xl bg-[#0B1220]/60 border border-[#263449] overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => setExpandedAttemptId(expanded ? null : a.id)}
                              className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-[#1E293B]/40"
                            >
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-[#F8FAFC] truncate">
                                  {a.quizTitle}
                                </p>
                                <p className="text-xs text-[#94A3B8]">
                                  {formatModeLabel(a.mode)} · {formatDuration(a.timeTakenSeconds)} · {formatDateTime(a.completedAt)}
                                </p>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <span
                                  className={`text-sm font-bold font-mono tabular-nums ${
                                    a.accuracy >= 80
                                      ? 'text-[#22C55E]'
                                      : a.accuracy >= 50
                                      ? 'text-[#F59E0B]'
                                      : 'text-[#EF4444]'
                                  }`}
                                >
                                  {a.accuracy}% ({a.score}/{a.maxScore})
                                </span>
                                {expanded ? (
                                  <ChevronDown className="w-4 h-4 text-[#94A3B8]" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-[#94A3B8]" />
                                )}
                              </div>
                            </button>
                            {expanded && (
                              <div className="px-4 pb-4 pt-2 border-t border-[#263449] space-y-2">
                                {a.answers.map((ans, idx) => (
                                  <div key={ans.questionId} className="flex items-start gap-2 text-xs">
                                    {ans.isCorrect ? (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E] mt-0.5 shrink-0" />
                                    ) : (
                                      <XCircle className="w-3.5 h-3.5 text-[#EF4444] mt-0.5 shrink-0" />
                                    )}
                                    <div>
                                      <p className="text-[#F8FAFC]">
                                        {idx + 1}. {ans.prompt}
                                      </p>
                                      <p className="text-[#94A3B8]">
                                        Picked: {ans.selectedAnswer || 'Skipped'} · Correct: {ans.correctAnswer}
                                      </p>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )
                  )}

                  {detailTab === 'rooms' && (
                    userDetail.rooms.length === 0 ? (
                      <p className="text-sm text-[#94A3B8] text-center py-8">
                        This user has not hosted or joined any multiplayer rooms yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#263449] rounded-xl bg-[#0B1220]/50 border border-[#263449]">
                        {userDetail.rooms.map((r) => (
                          <button
                            key={r.roomId}
                            type="button"
                            onClick={() => void openRoomDetail(r.code)}
                            className="w-full text-left px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#1E293B]/40"
                          >
                            <div>
                              <p className="text-sm font-medium text-[#F8FAFC]">
                                <span className="font-mono text-[#14B8A6] mr-2">{r.code}</span>
                                {r.quizTitle}
                              </p>
                              <p className="text-xs text-[#94A3B8]">
                                {r.role === 'host' ? 'Host' : 'Participant'} · {r.mode} · {r.status} · {formatDateTime(r.createdAt)}
                              </p>
                            </div>
                            <span className="font-mono text-xs text-[#38BDF8]">
                              {r.score !== null ? `${r.score} pts (#${r.rank})` : `${r.participantCount} players`}
                            </span>
                          </button>
                        ))}
                      </div>
                    )
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ROOM DETAIL MODAL */}
      {selectedRoomCode && (
        <div
          className="fixed inset-0 z-50 bg-[#0B1220]/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setSelectedRoomCode(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[85vh] rounded-2xl bg-[#111C2E] border border-[#263449] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-[#263449] flex items-center justify-between gap-4 shrink-0">
              <div>
                <p className="text-xs font-mono text-[#14B8A6]">Room {selectedRoomCode}</p>
                <h2 className="text-lg font-bold text-[#F8FAFC]">
                  {roomDetail?.quizTitle || 'Room Monitor'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRoomCode(null)}
                className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {loadingRoom || !roomDetail ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="w-6 h-6 text-[#14B8A6] animate-spin" />
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#94A3B8]">
                    <span>Host: {roomDetail.hostName}</span>
                    <span>Status: <span className="text-[#38BDF8] capitalize">{roomDetail.status}</span></span>
                    <span>Mode: {roomDetail.config.mode}</span>
                    <span>Questions: {roomDetail.totalQuestions}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatDateTime(roomDetail.createdAt)}
                    </span>
                  </div>

                  {roomDetail.teamLeaderboard.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                        <Shield className="w-4 h-4 text-[#38BDF8]" />
                        Teams
                      </h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {roomDetail.teamLeaderboard.map((t) => (
                          <div
                            key={t.teamId}
                            className="px-4 py-3 rounded-xl bg-[#0B1220] border border-[#263449] flex items-center justify-between"
                          >
                            <span className="text-sm font-medium text-[#F8FAFC]" style={{ color: t.color }}>
                              #{t.rank} {t.name}
                            </span>
                            <span className="font-mono font-bold text-[#F8FAFC] tabular-nums">
                              {t.score} pts
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-[#14B8A6]" />
                      Participants & Scores ({roomDetail.participants.length})
                    </h3>
                    <div className="divide-y divide-[#263449] rounded-xl bg-[#0B1220] border border-[#263449]">
                      {roomDetail.leaderboard.map((e) => (
                        <div key={e.participantId} className="px-4 py-3 flex items-center justify-between text-sm">
                          <div className="flex items-center gap-3">
                            <span className="font-mono text-xs text-[#94A3B8] w-5">#{e.rank}</span>
                            <div>
                              <p className="font-medium text-[#F8FAFC]">{e.displayName}</p>
                              <p className="text-xs text-[#94A3B8] capitalize">
                                {e.status} · {e.correctCount}/{e.totalQuestions} correct
                              </p>
                            </div>
                          </div>
                          <span className="font-mono font-bold text-[#14B8A6] tabular-nums">
                            {e.score} pts
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
