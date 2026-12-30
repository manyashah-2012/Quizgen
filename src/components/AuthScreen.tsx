import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Lock,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { UserProfile } from '../shared/types';
import { BrandLogo } from './BrandMark';

export function AuthScreen({
  initialRoomCode,
  onAuthenticated,
  onGuestJoinRoom,
}: {
  initialRoomCode?: string;
  onAuthenticated: (user: UserProfile) => void;
  onGuestJoinRoom: (code: string) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'join'>(
    initialRoomCode ? 'join' : 'login'
  );
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roomCode, setRoomCode] = useState(initialRoomCode ?? '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleAuthSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        mode === 'register'
          ? { displayName: displayName.trim(), email: email.trim(), password }
          : { email: email.trim(), password };
      const res = await apiRequest<{ user: UserProfile }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  function handleRoomSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = roomCode.trim().toUpperCase();
    if (!cleaned) {
      setError('Enter the room code shared by your host.');
      return;
    }
    onGuestJoinRoom(cleaned);
  }

  return (
    <div className="min-h-screen bg-[#0B1220] text-[#F8FAFC] flex flex-col">
      {/* Minimal top header */}
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-6">
        <BrandLogo />
        <button
          type="button"
          onClick={() => {
            setError('');
            setMode('join');
          }}
          className="px-4 py-2 text-sm font-medium text-[#38BDF8] border border-[#263449] bg-[#111C2E] rounded-lg hover:border-[#38BDF8]/60 transition-colors whitespace-nowrap shrink-0"
        >
          Join with Room Code
        </button>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-6 md:py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
        {/* Left column: clear product value */}
        <div className="lg:col-span-7 space-y-8">
          <div className="space-y-4">
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-[#F8FAFC] leading-[1.12] [text-wrap:balance]">
              Build private quizzes. Compete in real time.
            </h1>
            <p className="text-base sm:text-lg text-[#94A3B8] max-w-xl leading-relaxed">
              Generate tailored assessments from any topic or study document, track your mastery with real attempt data, and host synchronized live battles or team competitions.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
            <div className="p-4 rounded-xl bg-[#111C2E] border border-[#263449]">
              <Sparkles className="w-5 h-5 text-[#14B8A6] mb-3" />
              <h3 className="text-sm font-semibold text-[#F8FAFC]">AI Quiz Builder</h3>
              <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
                Topics, pasted notes, PDF, DOCX, TXT, or study images.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#111C2E] border border-[#263449]">
              <Swords className="w-5 h-5 text-[#38BDF8] mb-3" />
              <h3 className="text-sm font-semibold text-[#F8FAFC]">Multiplayer Arena</h3>
              <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
                Live battles, independent competitions, and team scoring.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[#111C2E] border border-[#263449]">
              <ShieldCheck className="w-5 h-5 text-[#22C55E] mb-3" />
              <h3 className="text-sm font-semibold text-[#F8FAFC]">Strictly Private</h3>
              <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
                No public feed. Your saved quizzes belong solely to you.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-xs text-[#94A3B8] pt-1">
            <span className="inline-flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-[#14B8A6]" />
              Account-isolated quiz storage
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-[#38BDF8]" />
              Server-validated scoring & speed bonuses
            </span>
          </div>
        </div>

        {/* Right column: Auth / Guest Join card */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 sm:p-8 shadow-2xl">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#0B1220] border border-[#263449] mb-6">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('login');
                }}
                className={`py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-[#1E293B] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('register');
                }}
                className={`py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-[#1E293B] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Register
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('join');
                }}
                className={`py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'join'
                    ? 'bg-[#1E293B] text-[#38BDF8]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                Join Room
              </button>
            </div>

            {mode === 'join' ? (
              <form onSubmit={handleRoomSubmit} className="space-y-4">
                <div>
                  <h2 className="text-xl font-semibold text-[#F8FAFC]">Join a competition</h2>
                  <p className="mt-1 text-sm text-[#94A3B8]">
                    Enter the 6-character room code shared by your host. No account required to play.
                  </p>
                </div>
                <div>
                  <label htmlFor="guest-room-code" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    Room Code
                  </label>
                  <input
                    id="guest-room-code"
                    type="text"
                    value={roomCode}
                    onChange={(e) => setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
                    placeholder="e.g. A7K9M2"
                    autoComplete="off"
                    className="w-full px-4 py-3 rounded-xl bg-[#0B1220] border border-[#263449] text-[#F8FAFC] font-mono text-lg tracking-widest uppercase placeholder:text-[#475569] focus:outline-none focus:border-[#38BDF8]"
                  />
                </div>
                {error && (
                  <p className="text-sm text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  className="w-full py-3 px-4 rounded-xl bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#0B1220] font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
                >
                  Continue to Waiting Room
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleAuthSubmit} className="space-y-4">
                <div>
                  <h2 className="text-xl font-semibold text-[#F8FAFC]">
                    {mode === 'register' ? 'Create your private account' : 'Welcome back'}
                  </h2>
                  <p className="mt-1 text-sm text-[#94A3B8]">
                    {mode === 'register'
                      ? 'Your quizzes, history, and analytics stay private to you.'
                      : 'Sign in to access your private quizzes and arena rooms.'}
                  </p>
                </div>

                {mode === 'register' && (
                  <div>
                    <label htmlFor="auth-name" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                      Display Name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Your name"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="auth-email" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
                  />
                </div>

                <div>
                  <label htmlFor="auth-password" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                    Password
                  </label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
                  />
                </div>

                {error && (
                  <p className="text-sm text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] disabled:opacity-60 text-[#0B1220] font-semibold text-sm flex items-center justify-center gap-2 transition-colors glow-teal"
                >
                  {loading
                    ? mode === 'register'
                      ? 'Creating account...'
                      : 'Signing in...'
                    : mode === 'register'
                    ? 'Create Account'
                    : 'Sign In'}
                  {!loading && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
