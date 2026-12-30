import { useMemo, useState } from 'react';
import {
  BookOpen,
  Copy,
  Lock,
  Pencil,
  PlusCircle,
  Search,
  Swords,
  Trash2,
} from 'lucide-react';
import { formatDateShort } from '../lib/api';
import type { Difficulty, QuizSummary } from '../shared/types';
import { ConfirmModal } from './BrandMark';

export function LibraryView({
  quizzes,
  loading,
  onCreateQuiz,
  onEditQuiz,
  onDuplicateQuiz,
  onDeleteQuiz,
  onStartPractice,
  onHostMultiplayer,
}: {
  quizzes: QuizSummary[];
  loading: boolean;
  onCreateQuiz: () => void;
  onEditQuiz: (quizId: string) => void;
  onDuplicateQuiz: (quizId: string) => void;
  onDeleteQuiz: (quizId: string) => void;
  onStartPractice: (quizId: string) => void;
  onHostMultiplayer: (quizId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [difficultyFilter, setDifficultyFilter] = useState<'ALL' | Difficulty>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'topic' | 'material' | 'manual'>('ALL');
  const [deleteTarget, setDeleteTarget] = useState<QuizSummary | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return quizzes.filter((item) => {
      if (difficultyFilter !== 'ALL' && item.difficulty !== difficultyFilter) return false;
      if (sourceFilter !== 'ALL' && item.sourceType !== sourceFilter) return false;
      if (q) {
        return (
          item.title.toLowerCase().includes(q) ||
          item.topic.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [quizzes, search, difficultyFilter, sourceFilter]);

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#F8FAFC]">My Private Quizzes</h2>
          <p className="mt-1 text-sm text-[#94A3B8] inline-flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#14B8A6]" />
            Visible only to you unless shared in a multiplayer room you host.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateQuiz}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold transition-colors self-start whitespace-nowrap"
        >
          <PlusCircle className="w-4 h-4" />
          Create Quiz
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, topic, or description..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#111C2E] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#14B8A6]"
          />
        </div>
        <select
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value as 'ALL' | Difficulty)}
          aria-label="Filter by difficulty"
          className="px-3.5 py-2.5 rounded-xl bg-[#111C2E] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
        >
          <option value="ALL">All Difficulties</option>
          <option value="Easy">Easy</option>
          <option value="Medium">Medium</option>
          <option value="Hard">Hard</option>
          <option value="Mixed">Mixed</option>
        </select>
        <select
          value={sourceFilter}
          onChange={(e) =>
            setSourceFilter(e.target.value as 'ALL' | 'topic' | 'material' | 'manual')
          }
          aria-label="Filter by creation source"
          className="px-3.5 py-2.5 rounded-xl bg-[#111C2E] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
        >
          <option value="ALL">All Sources</option>
          <option value="topic">AI Topic</option>
          <option value="material">Study Material</option>
          <option value="manual">Manual</option>
        </select>
      </div>

      {/* Quizzes Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-44 rounded-2xl bg-[#111C2E] border border-[#263449] animate-pulse"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-10 text-center">
          <p className="text-base font-semibold text-[#F8FAFC]">
            {quizzes.length === 0
              ? 'No saved quizzes yet'
              : 'No quizzes match your current search'}
          </p>
          <p className="mt-1.5 text-sm text-[#94A3B8] max-w-md mx-auto">
            {quizzes.length === 0
              ? 'Create your first quiz from a topic, uploaded document, or manual entry. Everything saved here remains completely private.'
              : 'Try adjusting your search keywords or resetting the filters.'}
          </p>
          {quizzes.length === 0 && (
            <button
              type="button"
              onClick={onCreateQuiz}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold transition-colors"
            >
              <PlusCircle className="w-4 h-4" />
              Create Quiz
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((quiz) => (
            <article
              key={quiz.id}
              className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 flex flex-col justify-between gap-4 hover:border-[#38BDF8]/40 transition-colors"
            >
              <div>
                <p className="text-xs text-[#94A3B8] flex flex-wrap items-center gap-x-2">
                  <span className="text-[#38BDF8] font-medium">{quiz.topic}</span>
                  <span aria-hidden="true">·</span>
                  <span>{quiz.difficulty}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{quiz.questionCount} questions</span>
                </p>
                <h3 className="mt-2 text-base font-semibold text-[#F8FAFC] leading-snug">
                  {quiz.title}
                </h3>
                {quiz.description && (
                  <p className="mt-1 text-xs text-[#94A3B8] line-clamp-2 leading-relaxed">
                    {quiz.description}
                  </p>
                )}
                <p className="mt-3 text-xs text-[#64748B] flex flex-wrap items-center gap-x-2">
                  <span>Created {formatDateShort(quiz.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {quiz.attemptCount} {quiz.attemptCount === 1 ? 'attempt' : 'attempts'}
                  </span>
                  {quiz.bestAccuracy !== null && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#14B8A6] tabular-nums">Best {quiz.bestAccuracy}%</span>
                    </>
                  )}
                </p>
              </div>

              <div className="pt-3 border-t border-[#263449] flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onStartPractice(quiz.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    Start Practice
                  </button>
                  <button
                    type="button"
                    onClick={() => onHostMultiplayer(quiz.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E293B] border border-[#263449] hover:border-[#38BDF8]/50 text-[#38BDF8] text-xs font-medium transition-colors whitespace-nowrap"
                  >
                    <Swords className="w-3.5 h-3.5" />
                    Multiplayer
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onEditQuiz(quiz.id)}
                    title="Edit quiz"
                    aria-label={`Edit ${quiz.title}`}
                    className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateQuiz(quiz.id)}
                    title="Duplicate quiz"
                    aria-label={`Duplicate ${quiz.title}`}
                    className="p-2 rounded-lg text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(quiz)}
                    title="Delete quiz"
                    aria-label={`Delete ${quiz.title}`}
                    className="p-2 rounded-lg text-[#94A3B8] hover:text-[#EF4444] hover:bg-[#1E293B] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete private quiz?"
        message={`"${deleteTarget?.title ?? ''}" will be permanently removed from your private library. Past attempt scores remain in your history.`}
        confirmLabel="Delete Quiz"
        variant="danger"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) onDeleteQuiz(deleteTarget.id);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
