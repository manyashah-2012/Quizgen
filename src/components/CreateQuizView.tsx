import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  FileText,
  Loader2,
  PenSquare,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  ConcreteQuestionType,
  Difficulty,
  QuestionType,
  Quiz,
  QuizQuestion,
  UserProfile,
} from '../shared/types';
import type { ToastType } from './BrandMark';

type CreationMethod = 'topic' | 'material' | 'manual';

const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'txt', 'md', 'png', 'jpg', 'jpeg', 'webp', 'gif'];

function makeBlankQuestion(topic = '', difficulty: Difficulty = 'Medium'): QuizQuestion {
  return {
    id: crypto.randomUUID(),
    type: 'mcq',
    prompt: '',
    options: ['', '', '', ''],
    correctAnswer: '',
    explanation: '',
    topicTag: topic || 'General',
    difficulty: difficulty === 'Mixed' ? 'Medium' : difficulty,
  };
}

export function CreateQuizView({
  user,
  editingQuiz,
  onClearEditing,
  onSaved,
  onNotify,
}: {
  user: UserProfile;
  editingQuiz: Quiz | null;
  onClearEditing: () => void;
  onSaved: (quiz: Quiz, action: 'saved' | 'practice') => void;
  onNotify: (type: ToastType, text: string) => void;
}) {
  const [method, setMethod] = useState<CreationMethod>(
    editingQuiz ? editingQuiz.sourceType : 'topic'
  );
  const [title, setTitle] = useState(editingQuiz?.title ?? '');
  const [topic, setTopic] = useState(editingQuiz?.topic ?? '');
  const [description, setDescription] = useState(editingQuiz?.description ?? '');
  const [pastedText, setPastedText] = useState('');
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [sourceSummary, setSourceSummary] = useState(editingQuiz?.sourceSummary ?? '');

  // Customization
  const [questionCount, setQuestionCount] = useState(
    editingQuiz?.questions.length ?? user.preferences.defaultQuestionCount
  );
  const [difficulty, setDifficulty] = useState<Difficulty>(
    editingQuiz?.difficulty ?? user.preferences.defaultDifficulty
  );
  const [questionType, setQuestionType] = useState<QuestionType>(
    editingQuiz?.questionType ?? 'mcq'
  );
  const [timerSeconds, setTimerSeconds] = useState(
    editingQuiz?.timerSeconds ?? user.preferences.defaultTimerSeconds
  );
  const [showExplanations, setShowExplanations] = useState(
    editingQuiz?.showExplanations ?? user.preferences.showExplanations
  );
  const [randomizeOrder, setRandomizeOrder] = useState(
    editingQuiz?.randomizeOrder ?? user.preferences.randomizeOrder
  );

  // Draft questions
  const [draftQuestions, setDraftQuestions] = useState<QuizQuestion[]>(
    editingQuiz?.questions ?? []
  );
  const [generating, setGenerating] = useState(false);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [previewMode, setPreviewMode] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      setError('Unsupported file format. Upload PDF, DOCX, TXT, PNG, JPG, WEBP, or GIF.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('File is too large. Maximum allowed size is 10 MB.');
      return;
    }
    setUploadedFile(file);
  }

  async function handleGenerate(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (method === 'topic' && !topic.trim()) {
      setError('Enter a topic or subject to generate questions.');
      return;
    }
    if (method === 'material' && !pastedText.trim() && !uploadedFile) {
      setError('Paste study notes or upload a supported file (PDF, DOCX, TXT, or image).');
      return;
    }

    setGenerating(true);
    try {
      const formData = new FormData();
      formData.append('mode', method);
      formData.append('topic', topic.trim());
      formData.append('pastedText', pastedText.trim());
      formData.append('questionCount', String(Math.max(1, Math.min(30, questionCount))));
      formData.append('difficulty', difficulty);
      formData.append('questionType', questionType);
      formData.append('includeExplanations', String(showExplanations));
      if (uploadedFile) {
        formData.append('file', uploadedFile);
      }

      const result = await apiRequest<{
        suggestedTitle: string;
        suggestedTopic: string;
        description: string;
        sourceSummary: string;
        questions: QuizQuestion[];
      }>('/api/ai/generate-quiz', {
        method: 'POST',
        body: formData,
      });

      setTitle(result.suggestedTitle);
      setTopic(result.suggestedTopic);
      setDescription(result.description);
      setSourceSummary(result.sourceSummary);
      setDraftQuestions(result.questions);
      setPreviewMode(false);
      onNotify(
        'success',
        `Generated ${result.questions.length} questions. Review and edit before saving.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI generation failed.';
      setError(msg);
      onNotify('error', msg);
    } finally {
      setGenerating(false);
    }
  }

  async function handleRegenerateOne(q: QuizQuestion) {
    setRegeneratingId(q.id);
    setError('');
    try {
      const res = await apiRequest<{ question: QuizQuestion }>(
        '/api/ai/regenerate-question',
        {
          method: 'POST',
          body: JSON.stringify({
            topic: topic.trim() || q.topicTag || 'General',
            difficulty,
            type: q.type,
            existingPrompts: draftQuestions.filter((d) => d.id !== q.id).map((d) => d.prompt),
          }),
        }
      );
      setDraftQuestions((prev) =>
        prev.map((item) => (item.id === q.id ? res.question : item))
      );
      onNotify('success', 'Replaced with a fresh AI-generated question.');
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'Could not regenerate question.'
      );
    } finally {
      setRegeneratingId(null);
    }
  }

  function updateQuestion(id: string, patch: Partial<QuizQuestion>) {
    setDraftQuestions((prev) =>
      prev.map((q) => (q.id === id ? { ...q, ...patch } : q))
    );
  }

  function changeQuestionType(id: string, nextType: ConcreteQuestionType) {
    setDraftQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== id) return q;
        if (nextType === 'true_false') {
          return { ...q, type: nextType, options: ['True', 'False'], correctAnswer: 'True' };
        }
        if (nextType === 'fill_blank') {
          return { ...q, type: nextType, options: [], correctAnswer: '' };
        }
        return {
          ...q,
          type: nextType,
          options: q.options.length >= 4 ? q.options : ['', '', '', ''],
          correctAnswer: '',
        };
      })
    );
  }

  function updateOption(qId: string, optIndex: number, value: string) {
    setDraftQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId) return q;
        const oldVal = q.options[optIndex];
        const nextOpts = q.options.map((o, i) => (i === optIndex ? value : o));
        return {
          ...q,
          options: nextOpts,
          correctAnswer: q.correctAnswer === oldVal ? value : q.correctAnswer,
        };
      })
    );
  }

  async function handleSave(afterSave: 'saved' | 'practice') {
    setError('');
    if (!title.trim()) {
      setError('Enter a quiz title before saving.');
      return;
    }
    if (!topic.trim()) {
      setError('Enter a topic before saving.');
      return;
    }
    const validQuestions = draftQuestions.filter((q) => {
      if (!q.prompt.trim() || !q.correctAnswer.trim()) return false;
      if (q.type === 'mcq' && q.options.filter((o) => o.trim()).length < 2) return false;
      return true;
    });
    if (validQuestions.length === 0) {
      setError('Add at least one complete question with a prompt and correct answer.');
      return;
    }

    setSaving(true);
    try {
      const cleanedQuestions = validQuestions.map((q) => ({
        ...q,
        prompt: q.prompt.trim(),
        options:
          q.type === 'true_false'
            ? ['True', 'False']
            : q.type === 'fill_blank'
            ? []
            : q.options.map((o) => o.trim()).filter(Boolean),
        correctAnswer: q.correctAnswer.trim(),
        explanation: q.explanation.trim(),
        topicTag: q.topicTag.trim() || topic.trim(),
      }));

      const payload = {
        title: title.trim(),
        topic: topic.trim(),
        description: description.trim(),
        sourceType: editingQuiz ? editingQuiz.sourceType : method,
        sourceSummary: sourceSummary || undefined,
        difficulty,
        questionType,
        timerSeconds: Math.max(0, timerSeconds),
        showExplanations,
        randomizeOrder,
        questions: cleanedQuestions,
      };

      const res = editingQuiz
        ? await apiRequest<{ quiz: Quiz }>(`/api/quizzes/${editingQuiz.id}`, {
            method: 'PUT',
            body: JSON.stringify(payload),
          })
        : await apiRequest<{ quiz: Quiz }>('/api/quizzes', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      onNotify(
        'success',
        editingQuiz
          ? 'Quiz updated in your private library.'
          : 'Quiz saved to your private library.'
      );
      onSaved(res.quiz, afterSave);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Quiz could not be saved.';
      setError(msg);
      onNotify('error', msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#F8FAFC]">
            {editingQuiz ? 'Edit Private Quiz' : 'Create a Private Quiz'}
          </h2>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Generate from a topic, extract questions from study material, or author manually.
          </p>
        </div>
        {editingQuiz && (
          <button
            type="button"
            onClick={onClearEditing}
            className="px-3.5 py-2 rounded-lg text-sm text-[#94A3B8] hover:text-[#F8FAFC] bg-[#1E293B] border border-[#263449] self-start"
          >
            Cancel Editing
          </button>
        )}
      </div>

      {/* Creation method selector (hidden while editing existing saved quiz) */}
      {!editingQuiz && (
        <div className="inline-flex p-1 rounded-xl bg-[#111C2E] border border-[#263449] gap-1 max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setMethod('topic')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              method === 'topic'
                ? 'bg-[#14B8A6] text-[#0B1220]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            From Topic
          </button>
          <button
            type="button"
            onClick={() => setMethod('material')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              method === 'material'
                ? 'bg-[#14B8A6] text-[#0B1220]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Upload className="w-4 h-4" />
            From Material
          </button>
          <button
            type="button"
            onClick={() => {
              setMethod('manual');
              if (draftQuestions.length === 0) {
                setDraftQuestions([makeBlankQuestion(topic, difficulty)]);
              }
            }}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              method === 'manual'
                ? 'bg-[#14B8A6] text-[#0B1220]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <PenSquare className="w-4 h-4" />
            Manual Builder
          </button>
        </div>
      )}

      {/* Generator / Configuration Panel */}
      <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-5">
        <form onSubmit={handleGenerate} className="space-y-5">
          {!editingQuiz && method === 'topic' && (
            <div>
              <label htmlFor="quiz-topic-input" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Topic or Subject
              </label>
              <input
                id="quiz-topic-input"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Photosynthesis, Computer Networks, World War II, Linear Algebra"
                className="w-full px-4 py-3 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
              />
            </div>
          )}

          {!editingQuiz && method === 'material' && (
            <div className="space-y-4">
              <div>
                <label htmlFor="material-topic-hint" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Subject or Focus Hint (optional)
                </label>
                <input
                  id="material-topic-hint"
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g. Chapter 4 Cell Respiration"
                  className="w-full px-4 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
                />
              </div>

              <div>
                <label htmlFor="material-upload" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Upload Study Material (PDF, DOCX, TXT, PNG, JPG, WEBP — max 10 MB)
                </label>
                <input
                  ref={fileInputRef}
                  id="material-upload"
                  type="file"
                  accept=".pdf,.docx,.txt,.md,.png,.jpg,.jpeg,.webp,.gif"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                {uploadedFile ? (
                  <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#0B1220] border border-[#14B8A6]/40">
                    <div className="flex items-center gap-3 min-w-0">
                      <FileText className="w-5 h-5 text-[#14B8A6] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F8FAFC] truncate">
                          {uploadedFile.name}
                        </p>
                        <p className="text-xs text-[#94A3B8]">
                          {(uploadedFile.size / 1024).toFixed(1)} KB
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadedFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#EF4444]"
                      aria-label="Remove uploaded file"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full py-7 px-4 rounded-xl border border-dashed border-[#263449] hover:border-[#14B8A6]/60 bg-[#0B1220]/70 transition-colors flex flex-col items-center justify-center gap-2 text-center"
                  >
                    <Upload className="w-6 h-6 text-[#38BDF8]" />
                    <span className="text-sm font-medium text-[#F8FAFC]">
                      Click to upload a study file
                    </span>
                    <span className="text-xs text-[#94A3B8]">
                      PDF documents, Word files, plain text, or photos of notes
                    </span>
                  </button>
                )}
              </div>

              <div>
                <label htmlFor="pasted-notes" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Or Paste Study Notes / Textbook Excerpt
                </label>
                <textarea
                  id="pasted-notes"
                  rows={5}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder="Paste notes, lecture summaries, or textbook paragraphs here..."
                  className="w-full px-4 py-3 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6] resize-y"
                />
              </div>
            </div>
          )}

          {/* Quiz Customization Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {!editingQuiz && method !== 'manual' && (
              <div>
                <label htmlFor="q-count" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Questions (1–30)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="q-count"
                    type="number"
                    min={1}
                    max={30}
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
                  />
                </div>
                <div className="mt-1.5 flex gap-1">
                  {[5, 10, 15, 20].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setQuestionCount(n)}
                      className={`px-2 py-0.5 rounded text-xs font-mono transition-colors ${
                        questionCount === n
                          ? 'bg-[#14B8A6]/20 text-[#14B8A6]'
                          : 'bg-[#1E293B] text-[#94A3B8] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="q-diff" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Difficulty
              </label>
              <select
                id="q-diff"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as Difficulty)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
                <option value="Mixed">Mixed</option>
              </select>
            </div>

            {!editingQuiz && method !== 'manual' && (
              <div>
                <label htmlFor="q-type" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Question Type
                </label>
                <select
                  id="q-type"
                  value={questionType}
                  onChange={(e) => setQuestionType(e.target.value as QuestionType)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
                >
                  <option value="mcq">Multiple Choice (MCQ)</option>
                  <option value="true_false">True / False</option>
                  <option value="fill_blank">Fill in the Blanks</option>
                  <option value="mixed">Mixed Types</option>
                </select>
              </div>
            )}

            <div>
              <label htmlFor="q-timer" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Timer (seconds per quiz, 0 = none)
              </label>
              <input
                id="q-timer"
                type="number"
                min={0}
                max={3600}
                value={timerSeconds}
                onChange={(e) => setTimerSeconds(Math.max(0, Number(e.target.value)))}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="inline-flex items-center gap-2 text-sm text-[#F8FAFC] cursor-pointer">
              <input
                type="checkbox"
                checked={showExplanations}
                onChange={(e) => setShowExplanations(e.target.checked)}
                className="w-4 h-4 rounded accent-[#14B8A6]"
              />
              Show explanations after practice
            </label>
            <label className="inline-flex items-center gap-2 text-sm text-[#F8FAFC] cursor-pointer">
              <input
                type="checkbox"
                checked={randomizeOrder}
                onChange={(e) => setRandomizeOrder(e.target.checked)}
                className="w-4 h-4 rounded accent-[#14B8A6]"
              />
              Randomize question & option order
            </label>
          </div>

          {error && (
            <div className="text-sm text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl px-4 py-3">
              {error}
            </div>
          )}

          {!editingQuiz && method !== 'manual' && (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={generating}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] disabled:opacity-60 text-[#0B1220] text-sm font-semibold transition-colors glow-teal"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Generating Questions...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Generate Quiz with AI
                  </>
                )}
              </button>
              {draftQuestions.length > 0 && (
                <span className="text-xs text-[#94A3B8]">
                  Draft ready below — edit freely before saving.
                </span>
              )}
            </div>
          )}
        </form>
      </div>

      {/* Draft Quiz Details & Question Editor / Preview */}
      {(draftQuestions.length > 0 || method === 'manual' || editingQuiz) && (
        <section className="space-y-5">
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-[#F8FAFC]">
                  Quiz Details & Question Review
                </h3>
                {sourceSummary && (
                  <p className="mt-0.5 text-xs text-[#38BDF8]">{sourceSummary}</p>
                )}
              </div>
              <div className="inline-flex p-1 rounded-lg bg-[#0B1220] border border-[#263449] gap-1 self-start">
                <button
                  type="button"
                  onClick={() => setPreviewMode(false)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    !previewMode ? 'bg-[#1E293B] text-[#F8FAFC]' : 'text-[#94A3B8]'
                  }`}
                >
                  Edit ({draftQuestions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode(true)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                    previewMode ? 'bg-[#1E293B] text-[#F8FAFC]' : 'text-[#94A3B8]'
                  }`}
                >
                  Preview Quiz
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="draft-title" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Quiz Title
                </label>
                <input
                  id="draft-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter quiz title"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
                />
              </div>
              <div>
                <label htmlFor="draft-topic" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Topic
                </label>
                <input
                  id="draft-topic"
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Subject or topic"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="draft-desc" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Description (optional)
              </label>
              <input
                id="draft-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief summary of this quiz"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
              />
            </div>
          </div>

          {/* Question Cards */}
          <div className="space-y-4">
            {draftQuestions.map((q, idx) => (
              <div
                key={q.id}
                className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                    <span className="font-mono font-semibold text-[#14B8A6] tabular-nums">
                      Q{idx + 1}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{q.difficulty}</span>
                    <span aria-hidden="true">·</span>
                    <span>{q.topicTag || topic || 'General'}</span>
                  </div>

                  {!previewMode && (
                    <div className="flex items-center gap-2">
                      <select
                        value={q.type}
                        onChange={(e) =>
                          changeQuestionType(q.id, e.target.value as ConcreteQuestionType)
                        }
                        aria-label={`Question ${idx + 1} type`}
                        className="px-2.5 py-1 rounded-lg bg-[#0B1220] border border-[#263449] text-xs text-[#F8FAFC]"
                      >
                        <option value="mcq">MCQ</option>
                        <option value="true_false">True / False</option>
                        <option value="fill_blank">Fill Blank</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRegenerateOne(q)}
                        disabled={regeneratingId === q.id}
                        title="Regenerate this question with AI"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1E293B] border border-[#263449] text-xs text-[#38BDF8] hover:border-[#38BDF8]/50 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            regeneratingId === q.id ? 'animate-spin' : ''
                          }`}
                        />
                        Regenerate
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftQuestions((prev) => prev.filter((item) => item.id !== q.id))
                        }
                        title="Delete question"
                        aria-label={`Delete question ${idx + 1}`}
                        className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#EF4444] hover:bg-[#1E293B]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>

                {previewMode ? (
                  <div className="space-y-3">
                    <p className="text-base font-medium text-[#F8FAFC] leading-relaxed">
                      {q.prompt || '(Untitled question)'}
                    </p>
                    {q.type === 'fill_blank' ? (
                      <p className="text-sm text-[#22C55E]">
                        Answer: <span className="font-semibold">{q.correctAnswer || '—'}</span>
                      </p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {q.options.map((opt, optIdx) => {
                          const isCorrect =
                            opt.trim().toLowerCase() === q.correctAnswer.trim().toLowerCase();
                          return (
                            <div
                              key={optIdx}
                              className={`px-3.5 py-2.5 rounded-xl border text-sm flex items-center justify-between gap-2 ${
                                isCorrect
                                  ? 'bg-[#22C55E]/10 border-[#22C55E]/40 text-[#F8FAFC]'
                                  : 'bg-[#0B1220] border-[#263449] text-[#94A3B8]'
                              }`}
                            >
                              <span>{opt || `Option ${optIdx + 1}`}</span>
                              {isCorrect && <Check className="w-4 h-4 text-[#22C55E] shrink-0" />}
                            </div>
                          );
                        })}
                      </div>
                    )}
                    {showExplanations && q.explanation && (
                      <p className="text-xs text-[#94A3B8] leading-relaxed pt-1">
                        Explanation: {q.explanation}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <textarea
                      rows={2}
                      value={q.prompt}
                      onChange={(e) => updateQuestion(q.id, { prompt: e.target.value })}
                      placeholder={
                        q.type === 'fill_blank'
                          ? 'Enter sentence with _____ for the missing word'
                          : 'Enter your question prompt'
                      }
                      className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
                    />

                    {q.type === 'mcq' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {q.options.map((opt, optIdx) => {
                          const isCorrect =
                            opt.trim() !== '' && opt === q.correctAnswer;
                          return (
                            <div key={optIdx} className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  updateQuestion(q.id, { correctAnswer: opt })
                                }
                                title="Mark as correct answer"
                                aria-label={`Mark option ${optIdx + 1} as correct`}
                                className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                                  isCorrect
                                    ? 'bg-[#22C55E] border-[#22C55E] text-[#0B1220]'
                                    : 'bg-[#0B1220] border-[#263449] text-[#64748B] hover:border-[#14B8A6]'
                                }`}
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <input
                                type="text"
                                value={opt}
                                onChange={(e) => updateOption(q.id, optIdx, e.target.value)}
                                placeholder={`Option ${optIdx + 1}`}
                                className="flex-1 px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {q.type === 'true_false' && (
                      <div className="flex gap-3">
                        {['True', 'False'].map((choice) => (
                          <button
                            key={choice}
                            type="button"
                            onClick={() => updateQuestion(q.id, { correctAnswer: choice })}
                            className={`px-4 py-2 rounded-lg text-sm font-medium border transition-colors ${
                              q.correctAnswer === choice
                                ? 'bg-[#22C55E]/15 border-[#22C55E]/60 text-[#22C55E]'
                                : 'bg-[#0B1220] border-[#263449] text-[#94A3B8] hover:text-[#F8FAFC]'
                            }`}
                          >
                            {choice}
                          </button>
                        ))}
                      </div>
                    )}

                    {q.type === 'fill_blank' && (
                      <div>
                        <label className="block text-xs text-[#94A3B8] mb-1">
                          Correct Answer
                        </label>
                        <input
                          type="text"
                          value={q.correctAnswer}
                          onChange={(e) =>
                            updateQuestion(q.id, { correctAnswer: e.target.value })
                          }
                          placeholder="Expected word or short phrase"
                          className="w-full sm:w-80 px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#22C55E]"
                        />
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                      <div className="md:col-span-2">
                        <input
                          type="text"
                          value={q.explanation}
                          onChange={(e) =>
                            updateQuestion(q.id, { explanation: e.target.value })
                          }
                          placeholder="Explanation (shown after submission when enabled)"
                          className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-xs text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#38BDF8]"
                        />
                      </div>
                      <input
                        type="text"
                        value={q.topicTag}
                        onChange={(e) =>
                          updateQuestion(q.id, { topicTag: e.target.value })
                        }
                        placeholder="Subtopic tag"
                        className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-xs text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#38BDF8]"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Footer Action Bar */}
          <div className="sticky bottom-20 lg:bottom-4 z-10 rounded-2xl bg-[#111C2E]/95 backdrop-blur border border-[#263449] p-4 flex flex-wrap items-center justify-between gap-3 shadow-2xl">
            <button
              type="button"
              onClick={() => {
                setPreviewMode(false);
                setDraftQuestions((prev) => [
                  ...prev,
                  makeBlankQuestion(topic, difficulty),
                ]);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1E293B] border border-[#263449] text-sm font-medium text-[#F8FAFC] hover:border-[#38BDF8]/50 transition-colors"
            >
              <Plus className="w-4 h-4 text-[#38BDF8]" />
              Add Question
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave('saved')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1E293B] border border-[#263449] hover:border-[#14B8A6] text-sm font-semibold text-[#F8FAFC] disabled:opacity-60 transition-colors"
              >
                <Save className="w-4 h-4 text-[#14B8A6]" />
                {saving ? 'Saving...' : editingQuiz ? 'Save Changes' : 'Save to My Quizzes'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave('practice')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold disabled:opacity-60 transition-colors"
              >
                Save & Practice
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
