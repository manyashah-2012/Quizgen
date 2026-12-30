import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  DoorOpen,
  History,
  Loader2,
  Plus,
  PlusCircle,
  Sparkles,
  Swords,
  Trash2,
  Users,
} from 'lucide-react';
import { apiRequest, formatDateShort } from '../lib/api';
import type {
  CompetitionMode,
  Difficulty,
  MultiplayerHistoryItem,
  QuizQuestion,
  QuizSummary,
  RoomSnapshot,
  UserProfile,
} from '../shared/types';
import type { ToastType } from './BrandMark';
import { RoomSessionView } from './RoomSessionView';

export function MultiplayerArenaView({
  user,
  quizzes,
  initialTab = 'home',
  initialQuizId,
  initialRoomCode,
  onNotify,
  onReturnDashboard,
}: {
  user: UserProfile | null;
  quizzes: QuizSummary[];
  initialTab?: 'home' | 'create' | 'join';
  initialQuizId?: string;
  initialRoomCode?: string;
  onNotify: (type: ToastType, text: string) => void;
  onReturnDashboard: () => void;
}) {
  const [tab, setTab] = useState<'home' | 'create' | 'join'>(
    initialRoomCode ? 'join' : initialTab
  );
  const [activeRoom, setActiveRoom] = useState<{
    snapshot: RoomSnapshot;
    participantToken: string | null;
  } | null>(null);
  const [history, setHistory] = useState<MultiplayerHistoryItem[]>([]);

  // Create Room state
  const [quizSource, setQuizSource] = useState<'existing' | 'generate'>(
    quizzes.length > 0 ? 'existing' : 'generate'
  );
  const [selectedQuizId, setSelectedQuizId] = useState(
    initialQuizId ?? quizzes[0]?.id ?? ''
  );
  const [genTopic, setGenTopic] = useState('');
  const [genDifficulty, setGenDifficulty] = useState<Difficulty>('Medium');
  const [genCount, setGenCount] = useState(8);
  const [generatedDraft, setGeneratedDraft] = useState<{
    title: string;
    topic: string;
    questions: QuizQuestion[];
  } | null>(null);
  const [generating, setGenerating] = useState(false);

  const [mode, setMode] = useState<CompetitionMode>('live');
  const [teamMode, setTeamMode] = useState(false);
  const [maxParticipants, setMaxParticipants] = useState(20);
  const [timerSeconds, setTimerSeconds] = useState(20);
  const [pointsPerCorrect, setPointsPerCorrect] = useState(10);
  const [speedBonusEnabled, setSpeedBonusEnabled] = useState(true);
  const [maxSpeedBonus, setMaxSpeedBonus] = useState(5);
  const [allowReviewAfter, setAllowReviewAfter] = useState(true);
  const [includeHostAsPlayer, setIncludeHostAsPlayer] = useState(false);
  const [closesAt, setClosesAt] = useState('');
  const [approvedInput, setApprovedInput] = useState('');
  const [approvedList, setApprovedList] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  // Join Room state
  const [joinCode, setJoinCode] = useState(initialRoomCode ?? '');
  const [previewRoom, setPreviewRoom] = useState<RoomSnapshot | null>(null);
  const [joinName, setJoinName] = useState(user?.displayName ?? '');
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState('');

  useEffect(() => {
    if (initialQuizId) {
      setQuizSource('existing');
      setSelectedQuizId(initialQuizId);
      setTab('create');
    }
  }, [initialQuizId]);

  useEffect(() => {
    if (initialTab && !initialRoomCode) setTab(initialTab);
  }, [initialTab, initialRoomCode]);

  useEffect(() => {
    if (!user) return;
    apiRequest<{ history: MultiplayerHistoryItem[] }>('/api/rooms/history')
      .then((res) => setHistory(res.history))
      .catch(() => {});
  }, [user, activeRoom]);

  // Auto-lookup invite link room code
  useEffect(() => {
    if (initialRoomCode) {
      void lookupRoom(initialRoomCode);
    }
  }, [initialRoomCode]);

  async function lookupRoom(rawCode: string) {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) {
      setJoinError('Enter a valid room code.');
      return;
    }
    setJoinError('');
    setJoinLoading(true);
    try {
      const res = await apiRequest<{ snapshot: RoomSnapshot }>(`/api/rooms/${clean}`);
      // If user is already host or joined participant, enter straight in
      if (
        res.snapshot.viewer.role === 'host' ||
        res.snapshot.viewer.role === 'participant'
      ) {
        setActiveRoom({ snapshot: res.snapshot, participantToken: null });
        return;
      }
      setPreviewRoom(res.snapshot);
    } catch (err) {
      setPreviewRoom(null);
      setJoinError(err instanceof Error ? err.message : 'Room not found.');
    } finally {
      setJoinLoading(false);
    }
  }

  async function handleJoinRoom(e: FormEvent) {
    e.preventDefault();
    if (!previewRoom) return;
    if (!joinName.trim()) {
      setJoinError('Select or enter your assigned display name.');
      return;
    }
    setJoinError('');
    setJoinLoading(true);
    try {
      const res = await apiRequest<{
        participantToken: string;
        snapshot: RoomSnapshot;
      }>(`/api/rooms/${previewRoom.code}/join`, {
        method: 'POST',
        body: JSON.stringify({ displayName: joinName.trim() }),
      });
      setActiveRoom({
        snapshot: res.snapshot,
        participantToken: res.participantToken,
      });
      onNotify('success', `Joined room ${res.snapshot.code}!`);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setJoinLoading(false);
    }
  }

  async function handleGenerateRoomQuiz() {
    if (!genTopic.trim()) {
      setCreateError('Enter a topic to generate competition questions.');
      return;
    }
    setCreateError('');
    setGenerating(true);
    try {
      const fd = new FormData();
      fd.append('mode', 'topic');
      fd.append('topic', genTopic.trim());
      fd.append('questionCount', String(genCount));
      fd.append('difficulty', genDifficulty);
      fd.append('questionType', 'mcq');
      fd.append('includeExplanations', 'true');
      const res = await apiRequest<{
        suggestedTitle: string;
        suggestedTopic: string;
        questions: QuizQuestion[];
      }>('/api/ai/generate-quiz', {
        method: 'POST',
        body: fd,
      });
      setGeneratedDraft({
        title: res.suggestedTitle,
        topic: res.suggestedTopic,
        questions: res.questions,
      });
      onNotify('success', `Generated ${res.questions.length} competition questions.`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'AI generation failed.');
    } finally {
      setGenerating(false);
    }
  }

  function addApprovedNames() {
    const parts = approvedInput
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setApprovedList((prev) => {
      const existing = new Set(prev.map((n) => n.toLowerCase()));
      const next = [...prev];
      for (const name of parts) {
        if (!existing.has(name.toLowerCase())) {
          existing.add(name.toLowerCase());
          next.push(name);
        }
      }
      return next;
    });
    setApprovedInput('');
  }

  async function handleCreateRoom(e: FormEvent) {
    e.preventDefault();
    setCreateError('');

    const payload: Record<string, unknown> = {
      mode,
      teamMode,
      maxParticipants,
      timerSeconds,
      pointsPerCorrect,
      speedBonusEnabled: mode === 'live' ? speedBonusEnabled : false,
      maxSpeedBonus,
      allowReviewAfter,
      includeHostAsPlayer,
      approvedParticipants: approvedList,
      closesAt: mode === 'independent' && closesAt ? new Date(closesAt).toISOString() : null,
    };

    if (quizSource === 'existing') {
      if (!selectedQuizId) {
        setCreateError('Select a quiz from your library or generate a new one.');
        return;
      }
      payload.quizId = selectedQuizId;
      payload.questionCount = genCount;
    } else {
      if (!generatedDraft) {
        setCreateError('Generate quiz questions first before creating the room.');
        return;
      }
      payload.quizTitle = generatedDraft.title;
      payload.quizTopic = generatedDraft.topic;
      payload.difficulty = genDifficulty;
      payload.questions = generatedDraft.questions;
    }

    setCreating(true);
    try {
      const res = await apiRequest<{ snapshot: RoomSnapshot }>('/api/rooms', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setActiveRoom({ snapshot: res.snapshot, participantToken: null });
      onNotify('success', `Room ${res.snapshot.code} created! Share the code or link.`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create room.');
    } finally {
      setCreating(false);
    }
  }

  // Active Room View
  if (activeRoom) {
    return (
      <RoomSessionView
        initialSnapshot={activeRoom.snapshot}
        participantToken={activeRoom.participantToken}
        onLeaveRoom={() => {
          setActiveRoom(null);
          setPreviewRoom(null);
        }}
        onNotify={onNotify}
        onReturnDashboard={onReturnDashboard}
      />
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#F8FAFC]">Multiplayer Arena</h2>
          <p className="mt-1 text-sm text-[#94A3B8]">
            Host live synchronized quiz battles, independent competitions, or team tournaments.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-[#111C2E] border border-[#263449] gap-1 self-start">
          <button
            type="button"
            onClick={() => setTab('home')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              tab === 'home' ? 'bg-[#1E293B] text-[#F8FAFC]' : 'text-[#94A3B8]'
            }`}
          >
            Arena Home
          </button>
          {user && (
            <button
              type="button"
              onClick={() => setTab('create')}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                tab === 'create' ? 'bg-[#14B8A6] text-[#0B1220]' : 'text-[#94A3B8]'
              }`}
            >
              Create Room
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('join')}
            className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
              tab === 'join' ? 'bg-[#38BDF8] text-[#0B1220]' : 'text-[#94A3B8]'
            }`}
          >
            Join Room
          </button>
        </div>
      </div>

      {/* ARENA HOME */}
      {tab === 'home' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {user && (
              <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 sm:p-7 flex flex-col justify-between gap-6 hover:border-[#14B8A6]/50 transition-colors">
                <div>
                  <div className="w-11 h-11 rounded-xl bg-[#14B8A6]/15 border border-[#14B8A6]/35 flex items-center justify-center mb-4">
                    <Swords className="w-5.5 h-5.5 text-[#14B8A6]" />
                  </div>
                  <h3 className="text-lg font-bold text-[#F8FAFC]">Create a Multiplayer Room</h3>
                  <p className="mt-2 text-sm text-[#94A3B8] leading-relaxed">
                    Use one of your private quizzes or generate a fresh set with AI. Control participant access, scoring rules, speed bonuses, and optional teams.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('create')}
                  className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold transition-colors glow-teal"
                >
                  <PlusCircle className="w-4 h-4" />
                  Create Room
                </button>
              </div>
            )}

            <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 sm:p-7 flex flex-col justify-between gap-6 hover:border-[#38BDF8]/50 transition-colors">
              <div>
                <div className="w-11 h-11 rounded-xl bg-[#38BDF8]/15 border border-[#38BDF8]/35 flex items-center justify-center mb-4">
                  <DoorOpen className="w-5.5 h-5.5 text-[#38BDF8]" />
                </div>
                <h3 className="text-lg font-bold text-[#F8FAFC]">Join an Existing Room</h3>
                <p className="mt-2 text-sm text-[#94A3B8] leading-relaxed">
                  Enter a 6-character room code or open an invitation link from your host. Select your approved display name to enter the waiting room immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('join')}
                className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#0B1220] text-sm font-semibold transition-colors"
              >
                Enter Room Code
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {user && (
            <section className="rounded-2xl bg-[#111C2E] border border-[#263449] overflow-hidden">
              <div className="px-6 py-4 border-b border-[#263449]">
                <h3 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <History className="w-4.5 h-4.5 text-[#94A3B8]" />
                  Recent Arena Rooms
                </h3>
              </div>
              {history.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#94A3B8]">
                  Rooms you host or join will appear here for quick re-entry and result review.
                </div>
              ) : (
                <div className="divide-y divide-[#263449]">
                  {history.map((item) => (
                    <div
                      key={item.roomId}
                      className="px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 hover:bg-[#1E293B]/35"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#F8FAFC] truncate">
                          {item.quizTitle}
                        </p>
                        <p className="mt-0.5 text-xs text-[#94A3B8]">
                          <span className="font-mono text-[#14B8A6]">{item.code}</span> ·{' '}
                          {item.mode === 'live' ? 'Live Battle' : 'Independent'}
                          {item.teamMode ? ' (Team)' : ''} · {item.status} ·{' '}
                          {formatDateShort(item.createdAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void lookupRoom(item.code)}
                        className="self-start sm:self-center px-3.5 py-1.5 rounded-lg bg-[#1E293B] border border-[#263449] hover:border-[#38BDF8] text-xs font-medium text-[#F8FAFC] whitespace-nowrap"
                      >
                        {item.status === 'finished' ? 'View Results' : 'Open Room'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* CREATE ROOM WIZARD */}
      {tab === 'create' && user && (
        <form onSubmit={handleCreateRoom} className="space-y-6">
          {/* Step 1: Quiz Selection */}
          <section className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-5">
            <h3 className="text-base font-semibold text-[#F8FAFC]">1. Select or Generate Quiz</h3>

            <div className="inline-flex p-1 rounded-xl bg-[#0B1220] border border-[#263449] gap-1">
              <button
                type="button"
                onClick={() => setQuizSource('existing')}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium ${
                  quizSource === 'existing' ? 'bg-[#1E293B] text-[#F8FAFC]' : 'text-[#94A3B8]'
                }`}
              >
                From My Private Library
              </button>
              <button
                type="button"
                onClick={() => setQuizSource('generate')}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium ${
                  quizSource === 'generate' ? 'bg-[#1E293B] text-[#14B8A6]' : 'text-[#94A3B8]'
                }`}
              >
                Generate Fresh with AI
              </button>
            </div>

            {quizSource === 'existing' ? (
              quizzes.length === 0 ? (
                <p className="text-sm text-[#94A3B8]">
                  You have no saved quizzes yet. Switch to “Generate Fresh with AI” above.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="room-quiz-select" className="block text-xs text-[#94A3B8] mb-1.5">
                      Choose Saved Quiz
                    </label>
                    <select
                      id="room-quiz-select"
                      value={selectedQuizId}
                      onChange={(e) => setSelectedQuizId(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC]"
                    >
                      {quizzes.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.title} ({q.questionCount} Qs · {q.difficulty})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="room-q-limit" className="block text-xs text-[#94A3B8] mb-1.5">
                      Questions to Use
                    </label>
                    <input
                      id="room-q-limit"
                      type="number"
                      min={1}
                      max={30}
                      value={genCount}
                      onChange={(e) => setGenCount(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC]"
                    />
                  </div>
                </div>
              )
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-1">
                    <label htmlFor="room-ai-topic" className="block text-xs text-[#94A3B8] mb-1.5">
                      Topic
                    </label>
                    <input
                      id="room-ai-topic"
                      type="text"
                      value={genTopic}
                      onChange={(e) => setGenTopic(e.target.value)}
                      placeholder="e.g. Solar System, Python Basics"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC]"
                    />
                  </div>
                  <div>
                    <label htmlFor="room-ai-diff" className="block text-xs text-[#94A3B8] mb-1.5">
                      Difficulty
                    </label>
                    <select
                      id="room-ai-diff"
                      value={genDifficulty}
                      onChange={(e) => setGenDifficulty(e.target.value as Difficulty)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC]"
                    >
                      <option value="Easy">Easy</option>
                      <option value="Medium">Medium</option>
                      <option value="Hard">Hard</option>
                      <option value="Mixed">Mixed</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="room-ai-count" className="block text-xs text-[#94A3B8] mb-1.5">
                      Questions (1–25)
                    </label>
                    <input
                      id="room-ai-count"
                      type="number"
                      min={1}
                      max={25}
                      value={genCount}
                      onChange={(e) => setGenCount(Number(e.target.value))}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => void handleGenerateRoomQuiz()}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1E293B] border border-[#14B8A6]/50 text-[#14B8A6] text-sm font-semibold hover:bg-[#14B8A6] hover:text-[#0B1220] transition-colors"
                  >
                    {generating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    {generating ? 'Generating...' : 'Generate Room Questions'}
                  </button>
                  {generatedDraft && (
                    <span className="text-xs text-[#22C55E]">
                      Ready: {generatedDraft.title} ({generatedDraft.questions.length} questions)
                    </span>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Step 2: Mode & Scoring */}
          <section className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-5">
            <h3 className="text-base font-semibold text-[#F8FAFC]">2. Competition Mode & Scoring</h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={() => {
                  setMode('live');
                  setTimerSeconds(20);
                }}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  mode === 'live'
                    ? 'bg-[#14B8A6]/12 border-[#14B8A6]'
                    : 'bg-[#0B1220] border-[#263449] hover:border-[#38BDF8]/40'
                }`}
              >
                <p className="text-sm font-semibold text-[#F8FAFC]">Live Quiz Battle</p>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Synchronized rounds, shared countdown, optional speed bonuses, and real-time leaderboard.
                </p>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('independent');
                  setTimerSeconds(300);
                }}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  mode === 'independent'
                    ? 'bg-[#38BDF8]/12 border-[#38BDF8]'
                    : 'bg-[#0B1220] border-[#263449] hover:border-[#38BDF8]/40'
                }`}
              >
                <p className="text-sm font-semibold text-[#F8FAFC]">Independent Competition</p>
                <p className="mt-1 text-xs text-[#94A3B8]">
                  Participants answer at their own pace with individual timers. Final rankings reveal on close.
                </p>
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="r-max" className="block text-xs text-[#94A3B8] mb-1.5">
                  Participant Limit
                </label>
                <input
                  id="r-max"
                  type="number"
                  min={2}
                  max={100}
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC]"
                />
              </div>
              <div>
                <label htmlFor="r-timer" className="block text-xs text-[#94A3B8] mb-1.5">
                  {mode === 'live' ? 'Sec / Question' : 'Total Quiz Sec'}
                </label>
                <input
                  id="r-timer"
                  type="number"
                  min={0}
                  max={3600}
                  value={timerSeconds}
                  onChange={(e) => setTimerSeconds(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC]"
                />
              </div>
              <div>
                <label htmlFor="r-pts" className="block text-xs text-[#94A3B8] mb-1.5">
                  Points / Correct
                </label>
                <input
                  id="r-pts"
                  type="number"
                  min={1}
                  max={1000}
                  value={pointsPerCorrect}
                  onChange={(e) => setPointsPerCorrect(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC]"
                />
              </div>
              {mode === 'live' ? (
                <div>
                  <label htmlFor="r-speed" className="block text-xs text-[#94A3B8] mb-1.5">
                    Max Speed Bonus
                  </label>
                  <input
                    id="r-speed"
                    type="number"
                    min={0}
                    max={500}
                    disabled={!speedBonusEnabled}
                    value={maxSpeedBonus}
                    onChange={(e) => setMaxSpeedBonus(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm font-mono tabular-nums text-[#F8FAFC] disabled:opacity-40"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="r-close" className="block text-xs text-[#94A3B8] mb-1.5">
                    Closes At (optional)
                  </label>
                  <input
                    id="r-close"
                    type="datetime-local"
                    value={closesAt}
                    onChange={(e) => setClosesAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-xs text-[#F8FAFC]"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-6">
              <label className="inline-flex items-center gap-2 text-sm text-[#F8FAFC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={teamMode}
                  onChange={(e) => setTeamMode(e.target.checked)}
                  className="w-4 h-4 accent-[#38BDF8]"
                />
                Enable Team Battle scoring
              </label>
              {mode === 'live' && (
                <label className="inline-flex items-center gap-2 text-sm text-[#F8FAFC] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={speedBonusEnabled}
                    onChange={(e) => setSpeedBonusEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#14B8A6]"
                  />
                  Enable speed bonus points
                </label>
              )}
              <label className="inline-flex items-center gap-2 text-sm text-[#F8FAFC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowReviewAfter}
                  onChange={(e) => setAllowReviewAfter(e.target.checked)}
                  className="w-4 h-4 accent-[#14B8A6]"
                />
                Allow answer review after competition
              </label>
              <label className="inline-flex items-center gap-2 text-sm text-[#F8FAFC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHostAsPlayer}
                  onChange={(e) => setIncludeHostAsPlayer(e.target.checked)}
                  className="w-4 h-4 accent-[#14B8A6]"
                />
                Participate as a player too
              </label>
            </div>
          </section>

          {/* Step 3: Approved Participants */}
          <section className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
                <Users className="w-4.5 h-4.5 text-[#14B8A6]" />
                3. Host-Approved Participant List
              </h3>
              <p className="mt-1 text-xs text-[#94A3B8]">
                Only people on this list can enter your room using the room code or invite link. You can also add or edit names in the waiting room.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={approvedInput}
                onChange={(e) => setApprovedInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addApprovedNames();
                  }
                }}
                placeholder="Enter names separated by commas (e.g. Alex, Maya, Sam)"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC]"
              />
              <button
                type="button"
                onClick={addApprovedNames}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1E293B] border border-[#263449] hover:border-[#14B8A6] text-sm font-medium text-[#F8FAFC]"
              >
                <Plus className="w-4 h-4 text-[#14B8A6]" />
                Add Names
              </button>
            </div>

            {approvedList.length > 0 && (
              <div className="divide-y divide-[#263449] rounded-xl bg-[#0B1220] border border-[#263449]">
                {approvedList.map((name) => (
                  <div
                    key={name}
                    className="px-4 py-2.5 flex items-center justify-between text-sm"
                  >
                    <span className="text-[#F8FAFC]">{name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setApprovedList((prev) => prev.filter((n) => n !== name))
                      }
                      aria-label={`Remove ${name}`}
                      className="text-[#94A3B8] hover:text-[#EF4444]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {createError && (
            <div className="text-sm text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl px-4 py-3">
              {createError}
            </div>
          )}

          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] disabled:opacity-60 text-[#0B1220] text-sm font-semibold glow-teal transition-colors"
          >
            {creating ? 'Creating Room...' : 'Launch Waiting Room'}
            {!creating && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      )}

      {/* JOIN ROOM */}
      {tab === 'join' && (
        <div className="max-w-xl space-y-5">
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 space-y-4">
            <h3 className="text-lg font-semibold text-[#F8FAFC]">Join with Room Code</h3>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={joinCode}
                onChange={(e) =>
                  setJoinCode(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)
                  )
                }
                placeholder="e.g. A7K9M2"
                className="flex-1 px-4 py-3 rounded-xl bg-[#0B1220] border border-[#263449] font-mono text-lg tracking-widest uppercase text-[#F8FAFC] focus:outline-none focus:border-[#38BDF8]"
              />
              <button
                type="button"
                disabled={joinLoading}
                onClick={() => void lookupRoom(joinCode)}
                className="px-5 py-3 rounded-xl bg-[#38BDF8] hover:bg-[#0EA5E9] disabled:opacity-60 text-[#0B1220] text-sm font-semibold whitespace-nowrap"
              >
                {joinLoading ? 'Checking...' : 'Find Room'}
              </button>
            </div>

            {joinError && (
              <p className="text-sm text-[#EF4444] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-xl px-3.5 py-2.5">
                {joinError}
              </p>
            )}
          </div>

          {previewRoom && (
            <form
              onSubmit={handleJoinRoom}
              className="rounded-2xl bg-[#111C2E] border border-[#14B8A6]/40 p-6 space-y-5 animate-fade-in"
            >
              <div>
                <p className="text-xs text-[#38BDF8] font-medium">
                  Room {previewRoom.code} ·{' '}
                  {previewRoom.config.mode === 'live' ? 'Live Battle' : 'Independent'}
                  {previewRoom.config.teamMode ? ' · Team Mode' : ''}
                </p>
                <h4 className="mt-1 text-xl font-bold text-[#F8FAFC]">
                  {previewRoom.quizTitle}
                </h4>
                <p className="text-xs text-[#94A3B8] mt-1">
                  Hosted by {previewRoom.hostName} · {previewRoom.totalQuestions} questions ·{' '}
                  {previewRoom.participants.length} approved participants
                </p>
              </div>

              <div>
                <label htmlFor="assigned-name-input" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Confirm Your Assigned Display Name
                </label>
                <input
                  id="assigned-name-input"
                  type="text"
                  required
                  value={joinName}
                  onChange={(e) => setJoinName(e.target.value)}
                  placeholder="Enter exact name added by host"
                  className="w-full px-4 py-3 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
                />
                {previewRoom.participants.some((p) => p.status === 'waiting') && (
                  <div className="mt-3 space-y-1.5">
                    <p className="text-xs text-[#94A3B8]">
                      Available approved names (click to select):
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {previewRoom.participants
                        .filter((p) => p.status === 'waiting')
                        .map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setJoinName(p.displayName)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                              joinName.toLowerCase() === p.displayName.toLowerCase()
                                ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#14B8A6]'
                                : 'bg-[#0B1220] border-[#263449] text-[#F8FAFC] hover:border-[#38BDF8]'
                            }`}
                          >
                            {p.displayName}
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={joinLoading}
                className="w-full py-3 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] disabled:opacity-60 text-[#0B1220] text-sm font-semibold flex items-center justify-center gap-2 glow-teal"
              >
                {joinLoading ? 'Entering...' : 'Enter Waiting Room'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
