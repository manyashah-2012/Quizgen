import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, PlusCircle, TrendingDown, TrendingUp } from 'lucide-react';
import { formatDateShort, formatDuration, formatModeLabel } from '../lib/api';
import type { AnalyticsOverview } from '../shared/types';

export function PerformanceView({
  analytics,
  loading,
  onCreateQuiz,
  onViewAttempt,
}: {
  analytics: AnalyticsOverview | null;
  loading: boolean;
  onCreateQuiz: () => void;
  onViewAttempt: (attemptId: string) => void;
}) {
  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-2xl bg-[#111C2E] border border-[#263449] animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-[#111C2E] border border-[#263449] animate-pulse" />
      </div>
    );
  }

  if (!analytics || analytics.totalAttempts === 0) {
    return (
      <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-12 text-center animate-fade-in">
        <BarChart3 className="w-10 h-10 text-[#38BDF8] mx-auto mb-3" />
        <h2 className="text-xl font-bold text-[#F8FAFC]">No performance data yet</h2>
        <p className="mt-2 text-sm text-[#94A3B8] max-w-md mx-auto">
          All analytics are calculated strictly from your real completed quizzes. Finish an individual practice session or multiplayer battle to unlock charts and topic mastery insights.
        </p>
        <button
          type="button"
          onClick={onCreateQuiz}
          className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold"
        >
          <PlusCircle className="w-4 h-4" />
          Create Your First Quiz
        </button>
      </div>
    );
  }

  const strongest = analytics.topicStats.filter((t) => t.accuracy >= 70).slice(0, 5);
  const needsWork = [...analytics.topicStats]
    .filter((t) => t.accuracy < 70)
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, 5);

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h2 className="text-xl font-bold text-[#F8FAFC]">Performance Analytics</h2>
        <p className="mt-1 text-sm text-[#94A3B8]">
          Computed directly from your completed individual and multiplayer quiz attempts.
        </p>
      </div>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
          <p className="text-xs text-[#94A3B8]">Completed Quizzes</p>
          <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#F8FAFC]">
            {analytics.totalAttempts}
          </p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            {analytics.practiceAttempts} solo · {analytics.multiplayerAttempts} multiplayer
          </p>
        </div>
        <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
          <p className="text-xs text-[#94A3B8]">Average Accuracy</p>
          <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#14B8A6]">
            {analytics.averageAccuracy}%
          </p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Best: {analytics.bestAccuracy}%
          </p>
        </div>
        <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
          <p className="text-xs text-[#94A3B8]">Highest Score</p>
          <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#38BDF8]">
            {analytics.highestScore}
          </p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Points in a single session
          </p>
        </div>
        <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
          <p className="text-xs text-[#94A3B8]">Questions Answered</p>
          <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#F8FAFC]">
            {analytics.totalQuestionsAnswered}
          </p>
          <p className="mt-1 text-xs text-[#94A3B8]">
            {analytics.totalQuizzesCreated} private quizzes saved
          </p>
        </div>
      </section>

      {/* Charts Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Accuracy History */}
        <section className="lg:col-span-7 rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6">
          <h3 className="text-base font-semibold text-[#F8FAFC] mb-1">Accuracy History</h3>
          <p className="text-xs text-[#94A3B8] mb-5">Last {analytics.scoreHistory.length} attempts</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={analytics.scoreHistory}>
                <defs>
                  <linearGradient id="accGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#14B8A6" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#14B8A6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#263449" vertical={false} />
                <XAxis
                  dataKey="date"
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={{ stroke: '#263449' }}
                />
                <YAxis
                  domain={[0, 100]}
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={{ stroke: '#263449' }}
                  unit="%"
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B1220',
                    borderColor: '#263449',
                    borderRadius: '10px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="accuracy"
                  name="Accuracy (%)"
                  stroke="#14B8A6"
                  strokeWidth={2.5}
                  fill="url(#accGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Topic Accuracy Bar Chart */}
        <section className="lg:col-span-5 rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6">
          <h3 className="text-base font-semibold text-[#F8FAFC] mb-1">Topic Mastery</h3>
          <p className="text-xs text-[#94A3B8] mb-5">Accuracy across your studied topics</p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.topicStats.slice(0, 6)}
                layout="vertical"
                margin={{ left: 10, right: 16 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#263449" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={{ stroke: '#263449' }}
                  unit="%"
                />
                <YAxis
                  type="category"
                  dataKey="topic"
                  width={95}
                  tick={{ fill: '#F8FAFC', fontSize: 11 }}
                  axisLine={{ stroke: '#263449' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B1220',
                    borderColor: '#263449',
                    borderRadius: '10px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="accuracy" name="Accuracy (%)" radius={[0, 6, 6, 0]}>
                  {analytics.topicStats.slice(0, 6).map((entry) => (
                    <Cell
                      key={entry.topic}
                      fill={
                        entry.accuracy >= 80
                          ? '#22C55E'
                          : entry.accuracy >= 50
                          ? '#38BDF8'
                          : '#EF4444'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Strongest vs Needs Improvement */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-4">
          <h3 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
            <TrendingUp className="w-4.5 h-4.5 text-[#22C55E]" />
            Strongest Topics
          </h3>
          {strongest.length === 0 ? (
            <p className="text-sm text-[#94A3B8]">
              Score 70% or higher on a topic to see it highlighted here.
            </p>
          ) : (
            <div className="space-y-3">
              {strongest.map((t) => (
                <div key={t.topic} className="flex items-center justify-between text-sm">
                  <span className="text-[#F8FAFC] truncate pr-3">{t.topic}</span>
                  <span className="font-mono tabular-nums text-[#22C55E] shrink-0">
                    {t.accuracy}% ({t.correct}/{t.total})
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-4">
          <h3 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
            <TrendingDown className="w-4.5 h-4.5 text-[#F59E0B]" />
            Topics Needing Improvement
          </h3>
          {needsWork.length === 0 ? (
            <p className="text-sm text-[#94A3B8]">
              Great work — all tested topics are currently at 70% accuracy or above.
            </p>
          ) : (
            <div className="space-y-3">
              {needsWork.map((t) => (
                <div key={t.topic} className="flex items-center justify-between text-sm">
                  <span className="text-[#F8FAFC] truncate pr-3">{t.topic}</span>
                  <span className="font-mono tabular-nums text-[#F59E0B] shrink-0">
                    {t.accuracy}% ({t.correct}/{t.total})
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Attempt History Table */}
      <section className="rounded-2xl bg-[#111C2E] border border-[#263449] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#263449]">
          <h3 className="text-base font-semibold text-[#F8FAFC]">Recent Attempt History</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-[#94A3B8] border-b border-[#263449] bg-[#0B1220]/50">
              <tr>
                <th className="px-6 py-3 font-medium">Quiz</th>
                <th className="px-4 py-3 font-medium">Mode</th>
                <th className="px-4 py-3 font-medium text-right">Score</th>
                <th className="px-4 py-3 font-medium text-right">Accuracy</th>
                <th className="px-4 py-3 font-medium text-right">Time</th>
                <th className="px-6 py-3 font-medium text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#263449]">
              {analytics.recentAttempts.map((a) => (
                <tr
                  key={a.id}
                  onClick={() => onViewAttempt(a.id)}
                  className="hover:bg-[#1E293B]/40 cursor-pointer transition-colors"
                >
                  <td className="px-6 py-3.5">
                    <p className="font-medium text-[#F8FAFC]">{a.quizTitle}</p>
                    <p className="text-xs text-[#94A3B8]">{a.topic}</p>
                  </td>
                  <td className="px-4 py-3.5 text-[#94A3B8] whitespace-nowrap">
                    {formatModeLabel(a.mode)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#F8FAFC] whitespace-nowrap">
                    {a.score} pts
                  </td>
                  <td
                    className={`px-4 py-3.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                      a.accuracy >= 80
                        ? 'text-[#22C55E]'
                        : a.accuracy >= 50
                        ? 'text-[#F59E0B]'
                        : 'text-[#EF4444]'
                    }`}
                  >
                    {a.accuracy}%
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#94A3B8] whitespace-nowrap">
                    {formatDuration(a.timeTakenSeconds)}
                  </td>
                  <td className="px-6 py-3.5 text-right text-[#94A3B8] whitespace-nowrap">
                    {formatDateShort(a.completedAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
