import {
  ArrowRight,
  Award,
  BookOpen,
  DoorOpen,
  PlusCircle,
  Swords,
} from 'lucide-react';
import { formatDateShort, formatDuration, formatModeLabel } from '../lib/api';
import type {
  AnalyticsOverview,
  QuizSummary,
  UserProfile,
} from '../shared/types';
import { UserAvatar } from './BrandMark';

export function DashboardView({
  user,
  quizzes,
  analytics,
  loading,
  onCreateQuiz,
  onOpenLibrary,
  onStartPractice,
  onOpenArena,
  onOpenPerformance,
  onViewAttempt,
}: {
  user: UserProfile;
  quizzes: QuizSummary[];
  analytics: AnalyticsOverview | null;
  loading: boolean;
  onCreateQuiz: () => void;
  onOpenLibrary: () => void;
  onStartPractice: (quizId: string) => void;
  onOpenArena: (initialTab: 'home' | 'create' | 'join', quizId?: string) => void;
  onOpenPerformance: () => void;
  onViewAttempt: (attemptId: string) => void;
}) {
  const firstName = user.displayName.split(/\s+/)[0] || user.displayName;
  const recentQuizzes = quizzes.slice(0, 4);
  const recentAttempts = analytics?.recentAttempts.slice(0, 5) ?? [];
  const achievements = analytics?.achievements ?? [];
  const unlockedCount = achievements.filter((a) => a.unlocked).length;

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Welcome Banner + Quick Actions */}
      <section className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="flex items-center gap-4 min-w-0">
          <UserAvatar name={user.displayName} color={user.avatarColor} size="lg" />
          <div className="min-w-0">
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#F8FAFC] truncate">
              Welcome back, {firstName}
            </h2>
            <p className="mt-1 text-sm text-[#94A3B8]">
              {quizzes.length === 0
                ? 'Start by creating your first private quiz or joining a multiplayer room.'
                : `You have ${quizzes.length} private ${quizzes.length === 1 ? 'quiz' : 'quizzes'} saved in your library.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCreateQuiz}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <PlusCircle className="w-4 h-4" />
            Create Quiz
          </button>
          <button
            type="button"
            onClick={() => onOpenArena('create')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1E293B] hover:bg-[#263449] border border-[#263449] text-[#F8FAFC] text-sm font-medium transition-colors whitespace-nowrap"
          >
            <Swords className="w-4 h-4 text-[#38BDF8]" />
            Create Room
          </button>
          <button
            type="button"
            onClick={() => onOpenArena('join')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1E293B] hover:bg-[#263449] border border-[#263449] text-[#38BDF8] text-sm font-medium transition-colors whitespace-nowrap"
          >
            <DoorOpen className="w-4 h-4" />
            Join Room
          </button>
        </div>
      </section>

      {/* Real Stats Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
          <p className="text-xs font-medium text-[#94A3B8]">Quizzes Attempted</p>
          <p className="mt-2 text-2xl sm:text-3xl font-bold text-[#F8FAFC] font-mono tabular-nums">
            {loading ? '—' : analytics?.totalAttempts ?? 0}
          </p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            {analytics && analytics.totalAttempts > 0
              ? `${analytics.practiceAttempts} solo · ${analytics.multiplayerAttempts} arena`
              : 'No completed attempts yet'}
          </p>
        </div>

        <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
          <p className="text-xs font-medium text-[#94A3B8]">Average Accuracy</p>
          <p className="mt-2 text-2xl sm:text-3xl font-bold text-[#14B8A6] font-mono tabular-nums">
            {loading ? '—' : `${analytics?.averageAccuracy ?? 0}%`}
          </p>
          <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#1E293B] overflow-hidden">
            <div
              className="h-full bg-[#14B8A6] transition-all duration-300"
              style={{ width: `${analytics?.averageAccuracy ?? 0}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
          <p className="text-xs font-medium text-[#94A3B8]">Highest Score</p>
          <p className="mt-2 text-2xl sm:text-3xl font-bold text-[#38BDF8] font-mono tabular-nums">
            {loading ? '—' : analytics?.highestScore ?? 0}
          </p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            {analytics && analytics.bestAccuracy > 0
              ? `Best accuracy ${analytics.bestAccuracy}%`
              : 'Complete a quiz to score'}
          </p>
        </div>

        <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
          <p className="text-xs font-medium text-[#94A3B8]">Study Streak</p>
          <p className="mt-2 text-2xl sm:text-3xl font-bold text-[#F8FAFC] font-mono tabular-nums">
            {loading ? '—' : `${analytics?.currentStreakDays ?? 0}d`}
          </p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            {analytics && analytics.totalQuestionsAnswered > 0
              ? `${analytics.totalQuestionsAnswered} questions answered`
              : 'Keep a daily rhythm'}
          </p>
        </div>
      </section>

      {/* Main Split: Recent Quizzes & Recent Attempts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Recently Created Quizzes */}
        <section className="lg:col-span-7 rounded-2xl bg-[#111C2E] border border-[#263449] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#263449] flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-[#F8FAFC]">Your Recent Quizzes</h3>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="text-xs font-medium text-[#14B8A6] hover:text-[#2DD4BF] inline-flex items-center gap-1 whitespace-nowrap"
            >
              View Library
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentQuizzes.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-[#F8FAFC]">Your private library is empty</p>
              <p className="mt-1 text-xs text-[#94A3B8] max-w-sm mx-auto">
                Generate a quiz with AI from any topic or uploaded study notes, or build one manually.
              </p>
              <button
                type="button"
                onClick={onCreateQuiz}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold transition-colors"
              >
                <PlusCircle className="w-4 h-4" />
                Create Your First Quiz
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#263449]">
              {recentQuizzes.map((quiz) => (
                <div
                  key={quiz.id}
                  className="px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-[#1E293B]/40 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#F8FAFC] truncate">
                      {quiz.title}
                    </p>
                    <p className="mt-1 text-xs text-[#94A3B8] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{quiz.topic}</span>
                      <span aria-hidden="true">·</span>
                      <span>{quiz.difficulty}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{quiz.questionCount} questions</span>
                      {quiz.bestAccuracy !== null && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#14B8A6] tabular-nums">Best {quiz.bestAccuracy}%</span>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartPractice(quiz.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#14B8A6]/12 border border-[#14B8A6]/30 text-[#14B8A6] hover:bg-[#14B8A6] hover:text-[#0B1220] text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      Practice
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenArena('create', quiz.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E293B] border border-[#263449] text-[#38BDF8] hover:border-[#38BDF8]/50 text-xs font-medium transition-colors whitespace-nowrap"
                    >
                      <Swords className="w-3.5 h-3.5" />
                      Host
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Activity */}
        <section className="lg:col-span-5 rounded-2xl bg-[#111C2E] border border-[#263449] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#263449] flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-[#F8FAFC]">Recent Attempts</h3>
            <button
              type="button"
              onClick={onOpenPerformance}
              className="text-xs font-medium text-[#38BDF8] hover:text-[#7DD3FC] inline-flex items-center gap-1 whitespace-nowrap"
            >
              Analytics
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentAttempts.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-[#F8FAFC]">No attempts recorded</p>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Complete a practice quiz or multiplayer competition to track your scores here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#263449]">
              {recentAttempts.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onViewAttempt(a.id)}
                  className="w-full text-left px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-[#1E293B]/40 transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#F8FAFC] truncate">
                      {a.quizTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-[#94A3B8]">
                      {formatModeLabel(a.mode)} · {formatDuration(a.timeTakenSeconds)} · {formatDateShort(a.completedAt)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm font-bold font-mono tabular-nums ${
                        a.accuracy >= 80
                          ? 'text-[#22C55E]'
                          : a.accuracy >= 50
                          ? 'text-[#F59E0B]'
                          : 'text-[#EF4444]'
                      }`}
                    >
                      {a.accuracy}%
                    </p>
                    <p className="text-xs text-[#94A3B8] font-mono tabular-nums">
                      {a.score} pts
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Achievements Strip */}
      {achievements.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
              <Award className="w-4.5 h-4.5 text-[#14B8A6]" />
              Achievements
            </h3>
            <span className="text-xs text-[#94A3B8] font-mono tabular-nums">
              {unlockedCount} / {achievements.length} unlocked
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {achievements.map((ach) => (
              <div
                key={ach.id}
                className={`p-4 rounded-xl border transition-colors ${
                  ach.unlocked
                    ? 'bg-[#111C2E] border-[#14B8A6]/40'
                    : 'bg-[#111C2E]/60 border-[#263449]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <p
                    className={`text-sm font-semibold ${
                      ach.unlocked ? 'text-[#F8FAFC]' : 'text-[#94A3B8]'
                    }`}
                  >
                    {ach.title}
                  </p>
                  <span
                    className={`text-xs font-mono tabular-nums shrink-0 ${
                      ach.unlocked ? 'text-[#22C55E]' : 'text-[#64748B]'
                    }`}
                  >
                    {ach.unlocked ? 'Unlocked' : ach.progressLabel}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#94A3B8] leading-relaxed">
                  {ach.description}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
