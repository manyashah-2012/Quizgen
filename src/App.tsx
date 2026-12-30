/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { apiRequest } from './lib/api';
import type {
  AnalyticsOverview,
  AppSection,
  Quiz,
  QuizAttempt,
  QuizSummary,
  UserProfile,
} from './shared/types';
import { AppShell } from './components/AppShell';
import { AuthScreen } from './components/AuthScreen';
import {
  BrandLogo,
  ToastStack,
  type ToastMessage,
  type ToastType,
} from './components/BrandMark';
import { CreateQuizView } from './components/CreateQuizView';
import { DashboardView } from './components/DashboardView';
import { LibraryView } from './components/LibraryView';
import { MultiplayerArenaView } from './components/MultiplayerArenaView';
import { PerformanceView } from './components/PerformanceView';
import { PracticeView } from './components/PracticeView';
import { SettingsView } from './components/SettingsView';

function getInitialRoomCodeFromUrl(): string | undefined {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('room');
  return code ? code.trim().toUpperCase() : undefined;
}

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [guestRoomCode, setGuestRoomCode] = useState<string | undefined>(() =>
    getInitialRoomCodeFromUrl()
  );

  const [section, setSection] = useState<AppSection>('dashboard');
  const [quizzes, setQuizzes] = useState<QuizSummary[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [dataLoading, setDataLoading] = useState(false);

  // Cross-view contextual states
  const [editingQuiz, setEditingQuiz] = useState<Quiz | null>(null);
  const [practiceQuiz, setPracticeQuiz] = useState<Quiz | null>(null);
  const [viewingAttempt, setViewingAttempt] = useState<QuizAttempt | null>(null);
  const [arenaInitialTab, setArenaInitialTab] = useState<'home' | 'create' | 'join'>('home');
  const [arenaInitialQuizId, setArenaInitialQuizId] = useState<string | undefined>(undefined);
  const [arenaRoomCode, setArenaRoomCode] = useState<string | undefined>(() =>
    getInitialRoomCodeFromUrl()
  );

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((type: ToastType, text: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshUserData = useCallback(async () => {
    setDataLoading(true);
    try {
      const [quizRes, analyticsRes] = await Promise.all([
        apiRequest<{ quizzes: QuizSummary[] }>('/api/quizzes'),
        apiRequest<AnalyticsOverview>('/api/analytics'),
      ]);
      setQuizzes(quizRes.quizzes);
      setAnalytics(analyticsRes);
    } catch {
      // Keep UI responsive on transient errors
    } finally {
      setDataLoading(false);
    }
  }, []);

  // Check existing session on load
  useEffect(() => {
    apiRequest<{ user: UserProfile | null }>('/api/auth/me')
      .then((res) => {
        if (res.user) {
          setUser(res.user);
          if (getInitialRoomCodeFromUrl()) {
            setSection('arena');
            setArenaInitialTab('join');
          }
        }
      })
      .catch(() => {})
      .finally(() => setAuthChecking(false));
  }, []);

  // Load private library and analytics when signed in
  useEffect(() => {
    if (user) {
      void refreshUserData();
    } else {
      setQuizzes([]);
      setAnalytics(null);
    }
  }, [user, refreshUserData]);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Continue clearing client state
    }
    setUser(null);
    setEditingQuiz(null);
    setPracticeQuiz(null);
    setViewingAttempt(null);
    setSection('dashboard');
    notify('info', 'You have been signed out.');
  }

  async function openQuizForEdit(quizId: string) {
    try {
      const res = await apiRequest<{ quiz: Quiz }>(`/api/quizzes/${quizId}`);
      setEditingQuiz(res.quiz);
      setSection('create');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not load quiz.');
    }
  }

  async function handleDuplicateQuiz(quizId: string) {
    try {
      await apiRequest(`/api/quizzes/${quizId}/duplicate`, { method: 'POST' });
      notify('success', 'Quiz duplicated in your private library.');
      void refreshUserData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not duplicate quiz.');
    }
  }

  async function handleDeleteQuiz(quizId: string) {
    try {
      await apiRequest(`/api/quizzes/${quizId}`, { method: 'DELETE' });
      notify('success', 'Quiz deleted from your private library.');
      if (practiceQuiz?.id === quizId) setPracticeQuiz(null);
      if (editingQuiz?.id === quizId) setEditingQuiz(null);
      void refreshUserData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not delete quiz.');
    }
  }

  async function openQuizForPractice(quizId: string) {
    try {
      const res = await apiRequest<{ quiz: Quiz }>(`/api/quizzes/${quizId}`);
      setViewingAttempt(null);
      setPracticeQuiz(res.quiz);
      setSection('practice');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not start practice.');
    }
  }

  async function openAttemptReview(attemptId: string) {
    try {
      const res = await apiRequest<{ attempt: QuizAttempt }>(`/api/attempts/${attemptId}`);
      setPracticeQuiz(null);
      setViewingAttempt(res.attempt);
      setSection('practice');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not load attempt.');
    }
  }

  function openArena(initialTab: 'home' | 'create' | 'join', quizId?: string) {
    setArenaInitialTab(initialTab);
    setArenaInitialQuizId(quizId);
    setArenaRoomCode(undefined);
    setSection('arena');
  }

  function navigateSection(next: AppSection) {
    if (next !== 'create') setEditingQuiz(null);
    if (next === 'practice' && !practiceQuiz) setViewingAttempt(null);
    if (next === 'arena') {
      setArenaInitialTab('home');
      setArenaInitialQuizId(undefined);
    }
    setSection(next);
  }

  // Initial loading state
  if (authChecking) {
    return (
      <div className="min-h-screen bg-[#0B1220] flex flex-col items-center justify-center gap-4">
        <BrandLogo />
        <Loader2 className="w-5 h-5 text-[#14B8A6] animate-spin" />
      </div>
    );
  }

  // Guest Multiplayer Flow (no full account required to join via code or invite link)
  if (!user && guestRoomCode) {
    return (
      <div className="min-h-screen bg-[#0B1220] text-[#F8FAFC] flex flex-col">
        <header className="h-16 px-4 sm:px-8 border-b border-[#263449] flex items-center justify-between gap-4">
          <BrandLogo />
          <button
            type="button"
            onClick={() => {
              setGuestRoomCode(undefined);
              window.history.replaceState({}, '', window.location.pathname);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1E293B] border border-[#263449] text-xs sm:text-sm font-medium text-[#F8FAFC] hover:border-[#14B8A6]"
          >
            <ArrowLeft className="w-4 h-4" />
            Sign In / Register
          </button>
        </header>
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <MultiplayerArenaView
            user={null}
            quizzes={[]}
            initialTab="join"
            initialRoomCode={guestRoomCode}
            onNotify={notify}
            onReturnDashboard={() => {
              setGuestRoomCode(undefined);
              window.history.replaceState({}, '', window.location.pathname);
            }}
          />
        </main>
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  // Unauthenticated Auth Screen
  if (!user) {
    return (
      <>
        <AuthScreen
          initialRoomCode={arenaRoomCode}
          onAuthenticated={(loggedInUser) => {
            setUser(loggedInUser);
            const code = getInitialRoomCodeFromUrl();
            if (code) {
              setArenaRoomCode(code);
              setArenaInitialTab('join');
              setSection('arena');
            } else {
              setSection('dashboard');
            }
            notify('success', `Welcome, ${loggedInUser.displayName}!`);
          }}
          onGuestJoinRoom={(code) => {
            setGuestRoomCode(code);
            window.history.replaceState({}, '', `/?room=${encodeURIComponent(code)}`);
          }}
        />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <AppShell
      user={user}
      activeSection={section}
      onNavigate={navigateSection}
      onLogout={() => void handleLogout()}
    >
      {section === 'dashboard' && (
        <DashboardView
          user={user}
          quizzes={quizzes}
          analytics={analytics}
          loading={dataLoading}
          onCreateQuiz={() => {
            setEditingQuiz(null);
            setSection('create');
          }}
          onOpenLibrary={() => setSection('library')}
          onStartPractice={(quizId) => void openQuizForPractice(quizId)}
          onOpenArena={openArena}
          onOpenPerformance={() => setSection('performance')}
          onViewAttempt={(attemptId) => void openAttemptReview(attemptId)}
        />
      )}

      {section === 'create' && (
        <CreateQuizView
          user={user}
          editingQuiz={editingQuiz}
          onClearEditing={() => {
            setEditingQuiz(null);
            setSection('library');
          }}
          onSaved={(quiz, action) => {
            setEditingQuiz(null);
            void refreshUserData();
            if (action === 'practice') {
              setViewingAttempt(null);
              setPracticeQuiz(quiz);
              setSection('practice');
            } else {
              setSection('library');
            }
          }}
          onNotify={notify}
        />
      )}

      {section === 'library' && (
        <LibraryView
          quizzes={quizzes}
          loading={dataLoading}
          onCreateQuiz={() => {
            setEditingQuiz(null);
            setSection('create');
          }}
          onEditQuiz={(id) => void openQuizForEdit(id)}
          onDuplicateQuiz={(id) => void handleDuplicateQuiz(id)}
          onDeleteQuiz={(id) => void handleDeleteQuiz(id)}
          onStartPractice={(id) => void openQuizForPractice(id)}
          onHostMultiplayer={(id) => openArena('create', id)}
        />
      )}

      {section === 'practice' && (
        <PracticeView
          quizzes={quizzes}
          activeQuiz={practiceQuiz}
          initialAttempt={viewingAttempt}
          onSelectQuiz={(id) => void openQuizForPractice(id)}
          onClearSession={() => {
            setPracticeQuiz(null);
            setViewingAttempt(null);
          }}
          onCreateQuiz={() => {
            setEditingQuiz(null);
            setSection('create');
          }}
          onAttemptSaved={() => void refreshUserData()}
          onBackDashboard={() => {
            void refreshUserData();
            setSection('dashboard');
          }}
          onNotify={notify}
        />
      )}

      {section === 'arena' && (
        <MultiplayerArenaView
          user={user}
          quizzes={quizzes}
          initialTab={arenaInitialTab}
          initialQuizId={arenaInitialQuizId}
          initialRoomCode={arenaRoomCode}
          onNotify={notify}
          onReturnDashboard={() => {
            setArenaRoomCode(undefined);
            window.history.replaceState({}, '', window.location.pathname);
            void refreshUserData();
            setSection('dashboard');
          }}
        />
      )}

      {section === 'performance' && (
        <PerformanceView
          analytics={analytics}
          loading={dataLoading}
          onCreateQuiz={() => {
            setEditingQuiz(null);
            setSection('create');
          }}
          onViewAttempt={(attemptId) => void openAttemptReview(attemptId)}
        />
      )}

      {section === 'settings' && (
        <SettingsView
          user={user}
          onUserUpdated={setUser}
          onLogout={() => void handleLogout()}
          onNotify={notify}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </AppShell>
  );
}
