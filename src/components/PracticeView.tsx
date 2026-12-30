import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Flag,
  PlusCircle,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { apiRequest, formatDuration } from '../lib/api';
import type { Quiz, QuizAttempt, QuizQuestion, QuizSummary } from '../shared/types';
import { ConfirmModal, type ToastType } from './BrandMark';

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function PracticeView({
  quizzes,
  activeQuiz,
  initialAttempt,
  onSelectQuiz,
  onClearSession,
  onCreateQuiz,
  onAttemptSaved,
  onBackDashboard,
  onNotify,
}: {
  quizzes: QuizSummary[];
  activeQuiz: Quiz | null;
  initialAttempt: QuizAttempt | null;
  onSelectQuiz: (quizId: string) => void;
  onClearSession: () => void;
  onCreateQuiz: () => void;
  onAttemptSaved: (attempt: QuizAttempt) => void;
  onBackDashboard: () => void;
  onNotify: (type: ToastType, text: string) => void;
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flagged, setFlagged] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<QuizAttempt | null>(initialAttempt);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const startedAtRef = useRef<number>(Date.now());
  const autoSubmittedRef = useRef(false);

  // Sync external initialAttempt (when viewing past attempt from dashboard/stats)
  useEffect(() => {
    setResult(initialAttempt);
  }, [initialAttempt]);

  // Prepare ordered questions (honoring randomizeOrder)
  const orderedQuestions = useMemo<QuizQuestion[]>(() => {
    if (!activeQuiz) return [];
    if (!activeQuiz.randomizeOrder) return activeQuiz.questions;
    return shuffleArray(activeQuiz.questions).map((q) => ({
      ...q,
      options: q.type === 'mcq' ? shuffleArray(q.options) : q.options,
    }));
  }, [activeQuiz]);

  // Reset session when activeQuiz changes
  useEffect(() => {
    if (!activeQuiz) return;
    setCurrentIndex(0);
    setAnswers({});
    setFlagged(new Set());
    setResult(null);
    autoSubmittedRef.current = false;
    startedAtRef.current = Date.now();
    setSecondsLeft(activeQuiz.timerSeconds > 0 ? activeQuiz.timerSeconds : null);
  }, [activeQuiz]);

  const submitAttempt = useCallback(async () => {
    if (!activeQuiz || submitting) return;
    setConfirmOpen(false);
    setSubmitting(true);
    try {
      const elapsedSeconds = Math.max(
        1,
        Math.round((Date.now() - startedAtRef.current) / 1000)
      );
      const res = await apiRequest<{ attempt: QuizAttempt }>('/api/attempts', {
        method: 'POST',
        body: JSON.stringify({
          quizId: activeQuiz.id,
          answers,
          timeTakenSeconds: elapsedSeconds,
        }),
      });
      setResult(res.attempt);
      onAttemptSaved(res.attempt);
      onNotify('success', `Quiz submitted! You scored ${res.attempt.accuracy}%.`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Submission failed. Please retry.'
      );
      autoSubmittedRef.current = false;
    } finally {
      setSubmitting(false);
    }
  }, [activeQuiz, answers, onAttemptSaved, onNotify, submitting]);

  // Countdown timer with automatic submission on expire
  useEffect(() => {
    if (!activeQuiz || result || secondsLeft === null) return;
    if (secondsLeft <= 0) {
      if (!autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        onNotify('warning', 'Time expired — submitting your answers automatically.');
        void submitAttempt();
      }
      return;
    }
    const id = setTimeout(() => setSecondsLeft((s) => (s !== null ? s - 1 : null)), 1000);
    return () => clearTimeout(id);
  }, [activeQuiz, result, secondsLeft, submitAttempt, onNotify]);

  // RESULTS VIEW
  if (result) {
    return (
      <div className="space-y-6 animate-fade-in">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs text-[#38BDF8] font-medium">Practice Results · {result.topic}</p>
            <h2 className="mt-1 text-2xl font-bold text-[#F8FAFC]">{result.quizTitle}</h2>
          </div>
          <div className="flex items-center gap-2.5">
            {activeQuiz && (
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setCurrentIndex(0);
                  setAnswers({});
                  setFlagged(new Set());
                  autoSubmittedRef.current = false;
                  startedAtRef.current = Date.now();
                  setSecondsLeft(
                    activeQuiz.timerSeconds > 0 ? activeQuiz.timerSeconds : null
                  );
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1E293B] border border-[#263449] hover:border-[#14B8A6] text-sm font-medium text-[#F8FAFC]"
              >
                <RotateCcw className="w-4 h-4 text-[#14B8A6]" />
                Retake
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onClearSession();
                onBackDashboard();
              }}
              className="px-4 py-2 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold"
            >
              Return to Dashboard
            </button>
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
            <p className="text-xs text-[#94A3B8]">Total Score</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#F8FAFC]">
              {result.score} <span className="text-sm font-normal text-[#94A3B8]">/ {result.maxScore}</span>
            </p>
          </div>
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
            <p className="text-xs text-[#94A3B8]">Accuracy</p>
            <p className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
              result.accuracy >= 80
                ? 'text-[#22C55E]'
                : result.accuracy >= 50
                ? 'text-[#F59E0B]'
                : 'text-[#EF4444]'
            }`}>
              {result.accuracy}%
            </p>
          </div>
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
            <p className="text-xs text-[#94A3B8]">Correct</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#22C55E]">
              {result.correctCount}
            </p>
          </div>
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5">
            <p className="text-xs text-[#94A3B8]">Incorrect / Skipped</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#F8FAFC]">
              <span className="text-[#EF4444]">{result.incorrectCount}</span>
              <span className="text-[#64748B] mx-1">/</span>
              <span className="text-[#F59E0B]">{result.unansweredCount}</span>
            </p>
          </div>
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 col-span-2 lg:col-span-1">
            <p className="text-xs text-[#94A3B8]">Time Taken</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#38BDF8]">
              {formatDuration(result.timeTakenSeconds)}
            </p>
          </div>
        </div>

        {/* Topic-wise Performance */}
        {result.topicBreakdown.length > 0 && (
          <section className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#F8FAFC]">Topic-wise Performance</h3>
            <div className="space-y-3">
              {result.topicBreakdown.map((t) => (
                <div key={t.topic} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-[#F8FAFC] font-medium">{t.topic}</span>
                    <span className="text-xs font-mono tabular-nums text-[#94A3B8]">
                      {t.correct}/{t.total} ({t.accuracy}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#1E293B] overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        t.accuracy >= 80
                          ? 'bg-[#22C55E]'
                          : t.accuracy >= 50
                          ? 'bg-[#14B8A6]'
                          : 'bg-[#EF4444]'
                      }`}
                      style={{ width: `${t.accuracy}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Answer Review */}
        <section className="space-y-4">
          <h3 className="text-base font-semibold text-[#F8FAFC]">Detailed Answer Review</h3>
          {result.answers.map((ans, idx) => (
            <div
              key={ans.questionId}
              className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs text-[#94A3B8]">
                    Question {idx + 1} · {ans.topicTag}
                  </p>
                  <p className="text-sm sm:text-base font-medium text-[#F8FAFC] leading-relaxed">
                    {ans.prompt}
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                    ans.isCorrect
                      ? 'text-[#22C55E]'
                      : !ans.selectedAnswer
                      ? 'text-[#F59E0B]'
                      : 'text-[#EF4444]'
                  }`}
                >
                  {ans.isCorrect ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      Correct
                    </>
                  ) : !ans.selectedAnswer ? (
                    'Unanswered'
                  ) : (
                    <>
                      <XCircle className="w-4 h-4" />
                      Incorrect
                    </>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm pt-1">
                <div className="p-3 rounded-xl bg-[#0B1220] border border-[#263449]">
                  <p className="text-xs text-[#94A3B8]">Your Answer</p>
                  <p className={`mt-0.5 font-medium ${
                    ans.isCorrect ? 'text-[#22C55E]' : ans.selectedAnswer ? 'text-[#EF4444]' : 'text-[#F59E0B]'
                  }`}>
                    {ans.selectedAnswer || 'No answer selected'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[#0B1220] border border-[#22C55E]/30">
                  <p className="text-xs text-[#94A3B8]">Correct Answer</p>
                  <p className="mt-0.5 font-medium text-[#22C55E]">{ans.correctAnswer}</p>
                </div>
              </div>

              {(activeQuiz?.showExplanations !== false) && ans.explanation && (
                <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed pt-1">
                  <span className="text-[#38BDF8] font-medium">Explanation:</span> {ans.explanation}
                </p>
              )}
            </div>
          ))}
        </section>
      </div>
    );
  }

  // QUIZ PICKER (when no quiz selected yet)
  if (!activeQuiz) {
    return (
      <div className="space-y-6 animate-fade-in">
        <div>
          <h2 className="text-xl font-bold text-[#F8FAFC]">Individual Practice</h2>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Choose any quiz from your private library to start a focused timed or untimed session.
          </p>
        </div>

        {quizzes.length === 0 ? (
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-10 text-center">
            <BookOpen className="w-8 h-8 text-[#14B8A6] mx-auto mb-3" />
            <h3 className="text-base font-semibold text-[#F8FAFC]">
              Create a quiz to start practicing
            </h3>
            <p className="mt-1 text-sm text-[#94A3B8] max-w-md mx-auto">
              Once you save a quiz to your private library, you can practice it here anytime and track your progress.
            </p>
            <button
              type="button"
              onClick={onCreateQuiz}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold"
            >
              <PlusCircle className="w-4 h-4" />
              Create Quiz
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {quizzes.map((q) => (
              <div
                key={q.id}
                className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 flex flex-col justify-between gap-4 hover:border-[#14B8A6]/50 transition-colors"
              >
                <div>
                  <p className="text-xs text-[#94A3B8]">
                    <span className="text-[#38BDF8] font-medium">{q.topic}</span> · {q.difficulty} ·{' '}
                    <span className="tabular-nums">{q.questionCount} questions</span>
                  </p>
                  <h3 className="mt-2 text-base font-semibold text-[#F8FAFC]">{q.title}</h3>
                  <p className="mt-1 text-xs text-[#94A3B8]">
                    {q.timerSeconds > 0
                      ? `Timer: ${formatDuration(q.timerSeconds)}`
                      : 'Untimed practice'}
                    {q.bestAccuracy !== null ? ` · Best ${q.bestAccuracy}%` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectQuiz(q.id)}
                  className="self-start inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold transition-colors"
                >
                  <BookOpen className="w-4 h-4" />
                  Start Session
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // ACTIVE QUIZ PLAYER
  const currentQ = orderedQuestions[currentIndex];
  const answeredCount = Object.values(answers).filter((v) => v.trim().length > 0).length;
  const progressPct =
    orderedQuestions.length > 0
      ? Math.round(((currentIndex + 1) / orderedQuestions.length) * 100)
      : 0;
  const isFlagged = currentQ ? flagged.has(currentQ.id) : false;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Status Strip */}
      <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-[#94A3B8] truncate">
              {activeQuiz.topic} · Question{' '}
              <span className="font-mono text-[#F8FAFC] tabular-nums">
                {currentIndex + 1} / {orderedQuestions.length}
              </span>
            </p>
            <h2 className="text-base sm:text-lg font-semibold text-[#F8FAFC] truncate">
              {activeQuiz.title}
            </h2>
          </div>

          <div className="flex items-center gap-3">
            {secondsLeft !== null && (
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-sm font-semibold tabular-nums ${
                  secondsLeft <= 30
                    ? 'bg-[#EF4444]/10 border-[#EF4444]/40 text-[#EF4444]'
                    : secondsLeft <= 60
                    ? 'bg-[#F59E0B]/10 border-[#F59E0B]/40 text-[#F59E0B]'
                    : 'bg-[#0B1220] border-[#263449] text-[#38BDF8]'
                }`}
              >
                <Clock className="w-4 h-4" />
                {formatDuration(secondsLeft)}
              </div>
            )}
            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting}
              className="px-4 py-1.5 rounded-lg bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold transition-colors whitespace-nowrap"
            >
              Submit Quiz
            </button>
          </div>
        </div>

        <div className="h-1.5 w-full rounded-full bg-[#1E293B] overflow-hidden">
          <div
            className="h-full bg-[#14B8A6] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Main Split: Question Card + Navigator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Question Card */}
        <section className="lg:col-span-8 rounded-2xl bg-[#111C2E] border border-[#263449] p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#38BDF8]">
              {currentQ.type === 'mcq'
                ? 'Multiple Choice'
                : currentQ.type === 'true_false'
                ? 'True or False'
                : 'Fill in the Blank'}{' '}
              · {currentQ.difficulty}
            </span>
            <button
              type="button"
              onClick={() => {
                setFlagged((prev) => {
                  const next = new Set(prev);
                  if (next.has(currentQ.id)) next.delete(currentQ.id);
                  else next.add(currentQ.id);
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium border transition-colors ${
                isFlagged
                  ? 'bg-[#F59E0B]/15 border-[#F59E0B]/50 text-[#F59E0B]'
                  : 'bg-[#0B1220] border-[#263449] text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              <Flag className="w-3.5 h-3.5" />
              {isFlagged ? 'Marked for Review' : 'Mark for Review'}
            </button>
          </div>

          <h3 className="text-lg sm:text-xl font-semibold text-[#F8FAFC] leading-relaxed">
            {currentQ.prompt}
          </h3>

          {/* Answer Controls */}
          {currentQ.type === 'fill_blank' ? (
            <div>
              <label htmlFor="practice-fill-blank" className="block text-xs font-medium text-[#94A3B8] mb-2">
                Type your answer
              </label>
              <input
                id="practice-fill-blank"
                type="text"
                value={answers[currentQ.id] ?? ''}
                onChange={(e) =>
                  setAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))
                }
                placeholder="Enter missing word or phrase..."
                className="w-full px-4 py-3.5 rounded-xl bg-[#0B1220] border border-[#263449] text-base text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
              />
            </div>
          ) : (
            <div className="space-y-3">
              {currentQ.options.map((opt, optIdx) => {
                const selected = answers[currentQ.id] === opt;
                const letter = String.fromCharCode(65 + optIdx);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => ({ ...prev, [currentQ.id]: opt }))
                    }
                    className={`w-full text-left px-4 py-3.5 rounded-xl border transition-all flex items-center gap-3.5 min-h-[52px] ${
                      selected
                        ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#F8FAFC] glow-teal'
                        : 'bg-[#0B1220] border-[#263449] text-[#F8FAFC] hover:border-[#38BDF8]/50'
                    }`}
                  >
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-mono font-semibold shrink-0 ${
                        selected
                          ? 'bg-[#14B8A6] text-[#0B1220]'
                          : 'bg-[#1E293B] text-[#94A3B8]'
                      }`}
                    >
                      {letter}
                    </span>
                    <span className="text-sm sm:text-base leading-snug">{opt}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Nav Buttons */}
          <div className="pt-4 border-t border-[#263449] flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1E293B] border border-[#263449] text-sm font-medium text-[#F8FAFC] disabled:opacity-40 hover:border-[#38BDF8]/50 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Previous
            </button>

            {currentIndex < orderedQuestions.length - 1 ? (
              <button
                type="button"
                onClick={() =>
                  setCurrentIndex((i) => Math.min(orderedQuestions.length - 1, i + 1))
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold transition-colors"
              >
                Next
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold transition-colors"
              >
                Finish & Submit
              </button>
            )}
          </div>
        </section>

        {/* Question Navigator */}
        <aside className="lg:col-span-4 rounded-2xl bg-[#111C2E] border border-[#263449] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#F8FAFC]">Question Navigator</h3>
            <span className="text-xs font-mono tabular-nums text-[#94A3B8]">
              {answeredCount} / {orderedQuestions.length} answered
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {orderedQuestions.map((q, idx) => {
              const isCurrent = idx === currentIndex;
              const isAns = Boolean(answers[q.id]?.trim());
              const isMark = flagged.has(q.id);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  className={`h-10 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                    isCurrent
                      ? 'border-[#38BDF8] bg-[#38BDF8]/15 text-[#F8FAFC]'
                      : isMark
                      ? 'border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#F59E0B]'
                      : isAns
                      ? 'border-[#14B8A6]/50 bg-[#14B8A6]/15 text-[#14B8A6]'
                      : 'border-[#263449] bg-[#0B1220] text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-[#263449] grid grid-cols-2 gap-2 text-xs text-[#94A3B8]">
            <span>Teal: Answered</span>
            <span>Amber: Review</span>
            <span>Cyan: Current</span>
            <span>Dark: Unanswered</span>
          </div>
        </aside>
      </div>

      <ConfirmModal
        open={confirmOpen}
        title="Submit quiz?"
        message={`You have answered ${answeredCount} of ${orderedQuestions.length} questions.${
          answeredCount < orderedQuestions.length
            ? ` ${orderedQuestions.length - answeredCount} unanswered will be marked incorrect.`
            : ''
        }${flagged.size > 0 ? ` (${flagged.size} marked for review.)` : ''}`}
        confirmLabel={submitting ? 'Submitting...' : 'Submit Answers'}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void submitAttempt()}
      />
    </div>
  );
}
