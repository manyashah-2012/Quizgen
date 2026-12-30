import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Link2,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  Shuffle,
  Square,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { apiRequest, formatDuration } from '../lib/api';
import type {
  ParticipantStatus,
  RoomSnapshot,
} from '../shared/types';
import { ConfirmModal, UserAvatar, type ToastType } from './BrandMark';

const TEAM_COLORS = ['#14B8A6', '#38BDF8', '#22C55E', '#F59E0B', '#A78BFA', '#F43F5E'];

function statusText(status: ParticipantStatus): { label: string; color: string } {
  switch (status) {
    case 'ready':
      return { label: 'Ready', color: 'text-[#22C55E]' };
    case 'joined':
      return { label: 'Joined', color: 'text-[#38BDF8]' };
    case 'finished':
      return { label: 'Submitted', color: 'text-[#14B8A6]' };
    case 'disconnected':
      return { label: 'Disconnected', color: 'text-[#F59E0B]' };
    default:
      return { label: 'Waiting', color: 'text-[#94A3B8]' };
  }
}

export function RoomSessionView({
  initialSnapshot,
  participantToken,
  onLeaveRoom,
  onNotify,
  onReturnDashboard,
}: {
  initialSnapshot: RoomSnapshot;
  participantToken: string | null;
  onLeaveRoom: () => void;
  onNotify: (type: ToastType, text: string) => void;
  onReturnDashboard: () => void;
}) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot>(initialSnapshot);
  const [wsConnected, setWsConnected] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Host waiting room controls
  const [newPlayerName, setNewPlayerName] = useState('');
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [editingPlayerName, setEditingPlayerName] = useState('');
  const [newTeamName, setNewTeamName] = useState('');
  const [newTeamColor, setNewTeamColor] = useState(TEAM_COLORS[2]);
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [regenTopic, setRegenTopic] = useState(initialSnapshot.quizTopic);
  const [showRegenPanel, setShowRegenPanel] = useState(false);

  // Live Battle player answer input
  const [selectedFillBlank, setSelectedFillBlank] = useState('');
  const [submittingAnswer, setSubmittingAnswer] = useState(false);

  // Independent mode state
  const [indIndex, setIndIndex] = useState(0);
  const [indAnswers, setIndAnswers] = useState<Record<string, string>>({});
  const [indConfirmOpen, setIndConfirmOpen] = useState(false);
  const indAutoSubmitRef = useRef(false);

  // Final results tabs
  const [resultsTab, setResultsTab] = useState<'standings' | 'teams' | 'review'>('standings');

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const isHost = snapshot.viewer.role === 'host';
  const inviteUrl = `${window.location.origin}${snapshot.invitePath}`;

  // Clear fill-blank input on question change
  useEffect(() => {
    setSelectedFillBlank('');
  }, [snapshot.currentQuestionIndex, snapshot.status]);

  // Real-time WebSocket connection with automatic reconnect & state sync
  useEffect(() => {
    let unmounted = false;

    function connect() {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (unmounted) return;
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'subscribe',
            roomCode: snapshot.code,
            participantToken: participantToken || undefined,
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            snapshot?: RoomSnapshot;
            message?: string;
          };
          if (msg.type === 'room:state' && msg.snapshot) {
            setSnapshot(msg.snapshot);
          } else if (msg.type === 'room:removed') {
            onNotify('warning', msg.message || 'You were removed from the room.');
            onLeaveRoom();
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (unmounted) return;
        setWsConnected(false);
        reconnectTimerRef.current = window.setTimeout(connect, 2000);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [snapshot.code, participantToken, onLeaveRoom, onNotify]);

  // Local clock tick for countdown displays (synced to server timestamps)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const liveSecondsLeft = useMemo(() => {
    if (snapshot.status === 'paused' && snapshot.pausedRemainingMs !== null) {
      return Math.ceil(snapshot.pausedRemainingMs / 1000);
    }
    if (!snapshot.questionEndsAt) return null;
    return Math.max(
      0,
      Math.ceil((new Date(snapshot.questionEndsAt).getTime() - nowMs) / 1000)
    );
  }, [snapshot.status, snapshot.pausedRemainingMs, snapshot.questionEndsAt, nowMs]);

  const independentSecondsLeft = useMemo(() => {
    if (
      snapshot.config.mode !== 'independent' ||
      snapshot.status !== 'active' ||
      snapshot.config.timerSeconds <= 0 ||
      !snapshot.independentProgress?.startedAt ||
      snapshot.independentProgress.submittedAt
    ) {
      return null;
    }
    const started = new Date(snapshot.independentProgress.startedAt).getTime();
    const ends = started + snapshot.config.timerSeconds * 1000;
    return Math.max(0, Math.ceil((ends - nowMs) / 1000));
  }, [snapshot, nowMs]);

  // Auto-submit independent quiz on timer expire
  useEffect(() => {
    if (
      independentSecondsLeft === 0 &&
      !indAutoSubmitRef.current &&
      snapshot.independentQuestions &&
      !snapshot.independentProgress?.submittedAt
    ) {
      indAutoSubmitRef.current = true;
      onNotify('warning', 'Your timer expired — submitting your answers automatically.');
      void handleIndependentSubmit();
    }
  }, [independentSecondsLeft]);

  async function copyText(text: string, field: 'code' | 'link') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      onNotify('success', field === 'code' ? 'Room code copied.' : 'Invitation link copied.');
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      onNotify('error', 'Could not copy automatically. Select and copy manually.');
    }
  }

  async function callRoomAction(
    path: string,
    method: 'POST' | 'PATCH' | 'DELETE',
    body?: unknown,
    actionKey?: string
  ) {
    if (actionKey) setBusyAction(actionKey);
    try {
      const res = await apiRequest<{ snapshot: RoomSnapshot }>(path, {
        method,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        participantToken,
      });
      setSnapshot(res.snapshot);
      return true;
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Action failed.');
      return false;
    } finally {
      if (actionKey) setBusyAction(null);
    }
  }

  async function handleAddParticipants() {
    const names = newPlayerName
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    const ok = await callRoomAction(
      `/api/rooms/${snapshot.code}/participants`,
      'POST',
      { names },
      'add_participant'
    );
    if (ok) {
      setNewPlayerName('');
      onNotify('success', `Added ${names.length} participant${names.length > 1 ? 's' : ''}.`);
    }
  }

  async function handleLiveAnswer(answer: string) {
    if (!snapshot.currentQuestion || submittingAnswer || snapshot.viewer.hasAnsweredCurrent) return;
    const clean = answer.trim();
    if (!clean) return;
    setSubmittingAnswer(true);
    try {
      const res = await apiRequest<{ snapshot: RoomSnapshot }>(
        `/api/rooms/${snapshot.code}/answer`,
        {
          method: 'POST',
          participantToken,
          body: JSON.stringify({
            questionId: snapshot.currentQuestion.id,
            selectedAnswer: clean,
          }),
        }
      );
      setSnapshot(res.snapshot);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Answer submission failed.');
    } finally {
      setSubmittingAnswer(false);
    }
  }

  async function handleIndependentSubmit() {
    setIndConfirmOpen(false);
    setBusyAction('ind_submit');
    try {
      const res = await apiRequest<{ snapshot: RoomSnapshot }>(
        `/api/rooms/${snapshot.code}/independent/submit`,
        {
          method: 'POST',
          participantToken,
          body: JSON.stringify({ answers: indAnswers }),
        }
      );
      setSnapshot(res.snapshot);
      onNotify('success', 'Answers submitted! Final rankings unlock when the competition closes.');
    } catch (err) {
      indAutoSubmitRef.current = false;
      onNotify('error', err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      setBusyAction(null);
    }
  }

  const joinedCount = snapshot.participants.filter((p) => p.joinedAt !== null).length;
  const readyCount = snapshot.participants.filter((p) => p.isReady).length;
  const myParticipant = snapshot.participants.find(
    (p) => p.id === snapshot.viewer.participantId
  );

  // Room Expired state
  if (snapshot.status === 'expired') {
    return (
      <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-10 text-center space-y-4">
        <Clock className="w-10 h-10 text-[#F59E0B] mx-auto" />
        <h2 className="text-xl font-bold text-[#F8FAFC]">This room has expired</h2>
        <p className="text-sm text-[#94A3B8]">
          Room <span className="font-mono text-[#F8FAFC]">{snapshot.code}</span> is no longer accepting participants or answers.
        </p>
        <button
          type="button"
          onClick={onLeaveRoom}
          className="px-5 py-2.5 rounded-xl bg-[#14B8A6] text-[#0B1220] text-sm font-semibold"
        >
          Back to Arena
        </button>
      </div>
    );
  }

  // Common Room Header
  const roomHeader = (
    <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#94A3B8]">
          <button
            type="button"
            onClick={onLeaveRoom}
            className="text-[#38BDF8] hover:underline inline-flex items-center gap-1 mr-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Arena
          </button>
          <span aria-hidden="true">·</span>
          <span>
            {snapshot.config.mode === 'live' ? 'Live Quiz Battle' : 'Independent Competition'}
          </span>
          {snapshot.config.teamMode && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#14B8A6]">Team Mode</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            {wsConnected ? (
              <>
                <span className="w-2 h-2 rounded-full bg-[#22C55E]" aria-hidden="true" />
                <Wifi className="w-3 h-3 text-[#22C55E]" />
                Live
              </>
            ) : (
              <>
                <WifiOff className="w-3 h-3 text-[#F59E0B]" />
                Reconnecting...
              </>
            )}
          </span>
        </div>
        <h2 className="mt-1 text-lg sm:text-xl font-bold text-[#F8FAFC] truncate">
          {snapshot.quizTitle}
        </h2>
        <p className="text-xs text-[#94A3B8]">
          Host: {snapshot.hostName} · {snapshot.quizTopic} · {snapshot.totalQuestions} questions
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void copyText(snapshot.code, 'code')}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0B1220] border border-[#263449] hover:border-[#14B8A6] text-xs sm:text-sm font-mono font-bold tracking-wider text-[#14B8A6] transition-colors"
        >
          {copiedField === 'code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {snapshot.code}
        </button>
        <button
          type="button"
          onClick={() => void copyText(inviteUrl, 'link')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1E293B] border border-[#263449] hover:border-[#38BDF8] text-xs sm:text-sm font-medium text-[#F8FAFC] transition-colors"
        >
          {copiedField === 'link' ? (
            <Check className="w-3.5 h-3.5 text-[#22C55E]" />
          ) : (
            <Link2 className="w-3.5 h-3.5 text-[#38BDF8]" />
          )}
          Copy Link
        </button>
      </div>
    </div>
  );

  // ======================== WAITING ROOM ========================
  if (snapshot.status === 'waiting') {
    return (
      <div className="space-y-6 animate-fade-in">
        {roomHeader}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Participant Roster */}
          <section className="lg:col-span-7 rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Users className="w-4.5 h-4.5 text-[#14B8A6]" />
                  Approved Participants
                </h3>
                <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">
                  {joinedCount} of {snapshot.participants.length} joined · {readyCount} ready · Limit {snapshot.config.maxParticipants}
                </p>
              </div>
              {myParticipant && (
                <button
                  type="button"
                  onClick={() =>
                    void callRoomAction(
                      `/api/rooms/${snapshot.code}/ready`,
                      'POST',
                      { isReady: !myParticipant.isReady },
                      'ready'
                    )
                  }
                  disabled={busyAction === 'ready'}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                    myParticipant.isReady
                      ? 'bg-[#22C55E]/15 border border-[#22C55E]/50 text-[#22C55E]'
                      : 'bg-[#14B8A6] text-[#0B1220] hover:bg-[#0D9488]'
                  }`}
                >
                  {myParticipant.isReady ? 'Ready — Cancel' : 'Mark as Ready'}
                </button>
              )}
            </div>

            {/* Host add approved names */}
            {isHost && (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newPlayerName}
                  onChange={(e) => setNewPlayerName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddParticipants();
                    }
                  }}
                  placeholder="Add participant name(s), comma separated..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC] placeholder:text-[#475569] focus:outline-none focus:border-[#14B8A6]"
                />
                <button
                  type="button"
                  onClick={() => void handleAddParticipants()}
                  disabled={busyAction === 'add_participant'}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1E293B] border border-[#263449] hover:border-[#14B8A6] text-sm font-medium text-[#F8FAFC] whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4 text-[#14B8A6]" />
                  Add
                </button>
              </div>
            )}

            {snapshot.participants.length === 0 ? (
              <p className="text-sm text-[#94A3B8] py-6 text-center">
                No participants added yet. {isHost ? 'Add approved participant names above so players can join with the room code.' : 'Waiting for host to configure participants.'}
              </p>
            ) : (
              <div className="divide-y divide-[#263449] rounded-xl bg-[#0B1220]/50 border border-[#263449]">
                {snapshot.participants.map((p) => {
                  const st = statusText(p.status);
                  const team = p.teamId
                    ? snapshot.teams.find((t) => t.id === p.teamId)
                    : null;
                  const isEditingThis = editingPlayerId === p.id;
                  return (
                    <div
                      key={p.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <UserAvatar name={p.displayName} color={p.avatarColor} size="sm" />
                        <div className="min-w-0 flex-1">
                          {isEditingThis ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="text"
                                value={editingPlayerName}
                                onChange={(e) => setEditingPlayerName(e.target.value)}
                                className="px-2.5 py-1 rounded bg-[#111C2E] border border-[#14B8A6] text-sm text-[#F8FAFC]"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  const ok = await callRoomAction(
                                    `/api/rooms/${snapshot.code}/participants/${p.id}`,
                                    'PATCH',
                                    { displayName: editingPlayerName.trim() }
                                  );
                                  if (ok) setEditingPlayerId(null);
                                }}
                                className="text-xs text-[#14B8A6] font-medium"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPlayerId(null)}
                                className="text-xs text-[#94A3B8]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <p className="text-sm font-medium text-[#F8FAFC] truncate">
                              {p.displayName}
                              {p.isHost && (
                                <span className="ml-2 text-xs text-[#38BDF8] font-normal">
                                  Host
                                </span>
                              )}
                            </p>
                          )}
                          <p className="text-xs text-[#94A3B8] flex items-center gap-2">
                            <span className={st.color}>{st.label}</span>
                            {team && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span style={{ color: team.color }}>{team.name}</span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      {isHost && (
                        <div className="flex items-center gap-2 shrink-0">
                          {snapshot.config.teamMode && snapshot.teams.length > 0 && (
                            <select
                              value={p.teamId ?? ''}
                              onChange={(e) =>
                                void callRoomAction(
                                  `/api/rooms/${snapshot.code}/participants/${p.id}`,
                                  'PATCH',
                                  { teamId: e.target.value || null }
                                )
                              }
                              aria-label={`Assign team for ${p.displayName}`}
                              className="px-2 py-1 rounded-lg bg-[#111C2E] border border-[#263449] text-xs text-[#F8FAFC]"
                            >
                              <option value="">No team</option>
                              {snapshot.teams.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlayerId(p.id);
                              setEditingPlayerName(p.displayName);
                            }}
                            className="text-xs text-[#94A3B8] hover:text-[#F8FAFC] px-2 py-1"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void callRoomAction(
                                `/api/rooms/${snapshot.code}/participants/${p.id}`,
                                'DELETE'
                              )
                            }
                            aria-label={`Remove ${p.displayName}`}
                            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#EF4444]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right: Start Panel + Team Management */}
          <aside className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-semibold text-[#F8FAFC]">Competition Settings</h3>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs text-[#94A3B8]">Mode</dt>
                  <dd className="font-medium text-[#F8FAFC]">
                    {snapshot.config.mode === 'live' ? 'Live Battle' : 'Independent'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#94A3B8]">Timer</dt>
                  <dd className="font-mono tabular-nums text-[#F8FAFC]">
                    {snapshot.config.timerSeconds > 0
                      ? snapshot.config.mode === 'live'
                        ? `${snapshot.config.timerSeconds}s / question`
                        : formatDuration(snapshot.config.timerSeconds)
                      : 'Untimed'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#94A3B8]">Base Scoring</dt>
                  <dd className="font-mono tabular-nums text-[#14B8A6]">
                    +{snapshot.config.pointsPerCorrect} pts
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#94A3B8]">Speed Bonus</dt>
                  <dd className="font-mono tabular-nums text-[#38BDF8]">
                    {snapshot.config.speedBonusEnabled && snapshot.config.mode === 'live'
                      ? `Up to +${snapshot.config.maxSpeedBonus}`
                      : 'Disabled'}
                  </dd>
                </div>
              </dl>

              {isHost ? (
                <div className="pt-2 space-y-2.5">
                  <button
                    type="button"
                    disabled={busyAction === 'start' || snapshot.participants.length === 0}
                    onClick={() =>
                      void callRoomAction(
                        `/api/rooms/${snapshot.code}/start`,
                        'POST',
                        {},
                        'start'
                      )
                    }
                    className="w-full py-3 px-4 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] disabled:opacity-50 text-[#0B1220] text-sm font-semibold flex items-center justify-center gap-2 glow-teal transition-colors"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    {busyAction === 'start' ? 'Starting...' : 'Start Competition'}
                  </button>
                  <p className="text-xs text-center text-[#94A3B8]">
                    Only you as host can start, pause, or end this room.
                  </p>
                </div>
              ) : (
                <div className="pt-2 px-4 py-3 rounded-xl bg-[#0B1220] border border-[#263449] text-center">
                  <p className="text-sm font-medium text-[#38BDF8]">
                    Waiting for host to start...
                  </p>
                  <p className="text-xs text-[#94A3B8] mt-1">
                    Mark yourself ready so {snapshot.hostName} knows you’re set.
                  </p>
                </div>
              )}
            </div>

            {/* Host Team Management */}
            {(isHost || snapshot.config.teamMode) && (
              <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-[#F8FAFC] flex items-center gap-2">
                    <Shield className="w-4 h-4 text-[#38BDF8]" />
                    Teams ({snapshot.teams.length})
                  </h3>
                  {isHost && snapshot.participants.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        void callRoomAction(
                          `/api/rooms/${snapshot.code}/teams/auto-distribute`,
                          'POST'
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#38BDF8] hover:underline"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      Auto-distribute
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  {snapshot.teams.map((team) => {
                    const count = snapshot.participants.filter(
                      (p) => p.teamId === team.id
                    ).length;
                    return (
                      <div
                        key={team.id}
                        className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449]"
                      >
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-3 h-3 rounded-full shrink-0"
                            style={{ backgroundColor: team.color }}
                          />
                          <span className="text-sm font-medium text-[#F8FAFC]">
                            {team.name}
                          </span>
                          <span className="text-xs text-[#94A3B8] tabular-nums">
                            {count} {count === 1 ? 'member' : 'members'}
                          </span>
                        </div>
                        {isHost && (
                          <button
                            type="button"
                            onClick={() =>
                              void callRoomAction(
                                `/api/rooms/${snapshot.code}/teams/${team.id}`,
                                'DELETE'
                              )
                            }
                            className="text-[#94A3B8] hover:text-[#EF4444] p-1"
                            aria-label={`Delete ${team.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {isHost && (
                  <div className="space-y-2 pt-1">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newTeamName}
                        onChange={(e) => setNewTeamName(e.target.value)}
                        placeholder="New team name"
                        className="flex-1 px-3 py-2 rounded-lg bg-[#0B1220] border border-[#263449] text-sm text-[#F8FAFC]"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          if (!newTeamName.trim()) return;
                          const ok = await callRoomAction(
                            `/api/rooms/${snapshot.code}/teams`,
                            'POST',
                            { name: newTeamName.trim(), color: newTeamColor }
                          );
                          if (ok) {
                            setNewTeamName('');
                            setNewTeamColor(
                              TEAM_COLORS[(snapshot.teams.length + 1) % TEAM_COLORS.length]
                            );
                          }
                        }}
                        className="px-3.5 py-2 rounded-lg bg-[#1E293B] border border-[#263449] hover:border-[#38BDF8] text-xs font-semibold text-[#F8FAFC]"
                      >
                        Add Team
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {TEAM_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setNewTeamColor(hex)}
                          aria-label={`Team color ${hex}`}
                          className={`w-5 h-5 rounded-full ${
                            newTeamColor === hex ? 'ring-2 ring-[#F8FAFC] ring-offset-1 ring-offset-[#111C2E]' : ''
                          }`}
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      </div>
    );
  }

  // ======================== LIVE QUIZ BATTLE ========================
  if (
    snapshot.config.mode === 'live' &&
    (snapshot.status === 'active' ||
      snapshot.status === 'paused' ||
      snapshot.status === 'revealing')
  ) {
    const q = snapshot.currentQuestion;
    const isReveal = snapshot.status === 'revealing' && Boolean(snapshot.reveal);
    const totalAnswered = snapshot.participants.filter((p) => p.hasAnsweredCurrent).length;
    const joinedTotal = Math.max(
      1,
      snapshot.participants.filter((p) => p.joinedAt !== null).length
    );

    return (
      <div className="space-y-6 animate-fade-in">
        {roomHeader}

        {/* Host Control Bar */}
        {isHost && (
          <div className="rounded-xl bg-[#111C2E] border border-[#38BDF8]/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[#38BDF8]">
              Host Controls · {totalAnswered}/{joinedTotal} answered
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {snapshot.status === 'active' && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void callRoomAction(`/api/rooms/${snapshot.code}/pause`, 'POST', {}, 'pause')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E293B] border border-[#263449] text-xs font-medium text-[#F59E0B] hover:border-[#F59E0B]"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    Pause
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void callRoomAction(`/api/rooms/${snapshot.code}/reveal`, 'POST', {}, 'reveal')
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#38BDF8] text-[#0B1220] text-xs font-semibold hover:bg-[#0EA5E9]"
                  >
                    Reveal Answer
                  </button>
                </>
              )}
              {snapshot.status === 'paused' && (
                <button
                  type="button"
                  onClick={() =>
                    void callRoomAction(`/api/rooms/${snapshot.code}/resume`, 'POST', {}, 'resume')
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#14B8A6] text-[#0B1220] text-xs font-semibold"
                >
                  <Play className="w-3.5 h-3.5" />
                  Resume
                </button>
              )}
              {snapshot.status === 'revealing' && (
                <button
                  type="button"
                  onClick={() =>
                    void callRoomAction(`/api/rooms/${snapshot.code}/next`, 'POST', {}, 'next')
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#14B8A6] text-[#0B1220] text-xs font-semibold hover:bg-[#0D9488]"
                >
                  {snapshot.currentQuestionIndex + 1 < snapshot.totalQuestions ? (
                    <>
                      Next Question
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    'Show Final Results'
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setEndConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs font-medium text-[#EF4444] hover:bg-[#EF4444]/25"
              >
                <Square className="w-3 h-3 fill-current" />
                End
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Active Question Stage */}
          <section className="lg:col-span-8 rounded-2xl bg-[#111C2E] border border-[#263449] p-6 sm:p-8 space-y-6">
            <div className="flex items-center justify-between gap-4">
              <div className="text-xs font-medium text-[#94A3B8]">
                Question{' '}
                <span className="font-mono text-[#F8FAFC] tabular-nums">
                  {snapshot.currentQuestionIndex + 1} / {snapshot.totalQuestions}
                </span>
                {q && <> · {q.topicTag}</>}
              </div>

              {liveSecondsLeft !== null && (
                <div
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border font-mono text-base font-bold tabular-nums ${
                    snapshot.status === 'paused'
                      ? 'bg-[#F59E0B]/15 border-[#F59E0B]/50 text-[#F59E0B]'
                      : liveSecondsLeft <= 5
                      ? 'bg-[#EF4444]/15 border-[#EF4444]/50 text-[#EF4444]'
                      : 'bg-[#0B1220] border-[#263449] text-[#38BDF8]'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  {snapshot.status === 'paused' ? 'PAUSED' : `${liveSecondsLeft}s`}
                </div>
              )}
            </div>

            {snapshot.status === 'paused' && (
              <div className="p-4 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 text-sm text-[#F59E0B]">
                Competition is paused by the host. Answers are temporarily locked.
              </div>
            )}

            {q && (
              <>
                <h3 className="text-xl sm:text-2xl font-semibold text-[#F8FAFC] leading-snug">
                  {q.prompt}
                </h3>

                {q.type === 'fill_blank' ? (
                  <div className="space-y-3">
                    {!isReveal && !snapshot.viewer.hasAnsweredCurrent && snapshot.viewer.participantId && snapshot.status === 'active' ? (
                      <div className="flex flex-col sm:flex-row gap-3">
                        <input
                          type="text"
                          value={selectedFillBlank}
                          onChange={(e) => setSelectedFillBlank(e.target.value)}
                          placeholder="Type your answer..."
                          className="flex-1 px-4 py-3 rounded-xl bg-[#0B1220] border border-[#263449] text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
                        />
                        <button
                          type="button"
                          disabled={submittingAnswer || !selectedFillBlank.trim()}
                          onClick={() => void handleLiveAnswer(selectedFillBlank)}
                          className="px-6 py-3 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] disabled:opacity-50 text-[#0B1220] font-semibold text-sm"
                        >
                          Lock Answer
                        </button>
                      </div>
                    ) : (
                      <div className="p-4 rounded-xl bg-[#0B1220] border border-[#263449] text-sm">
                        {isReveal ? (
                          <p className="text-[#22C55E] font-semibold">
                            Correct Answer: {snapshot.reveal?.correctAnswer}
                          </p>
                        ) : snapshot.viewer.hasAnsweredCurrent ? (
                          <p className="text-[#14B8A6]">
                            Answer locked: <span className="font-semibold text-[#F8FAFC]">{snapshot.viewer.submittedAnswerCurrent}</span>. Waiting for round reveal...
                          </p>
                        ) : (
                          <p className="text-[#94A3B8]">Viewing as host — waiting for players to answer.</p>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {q.options.map((opt, idx) => {
                      const isMyChoice = snapshot.viewer.submittedAnswerCurrent === opt;
                      const isCorrectOpt =
                        isReveal &&
                        snapshot.reveal?.correctAnswer.toLowerCase() === opt.toLowerCase();
                      const count = isReveal ? snapshot.reveal?.distribution[opt] ?? 0 : 0;
                      const disabled =
                        !snapshot.viewer.participantId ||
                        snapshot.viewer.hasAnsweredCurrent ||
                        snapshot.status !== 'active' ||
                        submittingAnswer;

                      let cls =
                        'bg-[#0B1220] border-[#263449] text-[#F8FAFC] hover:border-[#38BDF8]/60';
                      if (isReveal) {
                        if (isCorrectOpt) {
                          cls = 'bg-[#22C55E]/15 border-[#22C55E] text-[#F8FAFC]';
                        } else if (isMyChoice) {
                          cls = 'bg-[#EF4444]/15 border-[#EF4444] text-[#F8FAFC]';
                        } else {
                          cls = 'bg-[#0B1220]/60 border-[#263449] text-[#64748B]';
                        }
                      } else if (isMyChoice) {
                        cls = 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#F8FAFC]';
                      }

                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={disabled}
                          onClick={() => void handleLiveAnswer(opt)}
                          className={`text-left p-4 rounded-xl border transition-all flex items-center justify-between gap-3 min-h-[58px] ${cls} ${
                            disabled && !isMyChoice && !isCorrectOpt ? 'cursor-default' : ''
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-7 h-7 rounded-lg bg-[#1E293B] text-xs font-mono font-semibold flex items-center justify-center shrink-0">
                              {String.fromCharCode(65 + idx)}
                            </span>
                            <span className="text-sm sm:text-base leading-snug">{opt}</span>
                          </div>
                          {isReveal && (
                            <span className="font-mono text-xs tabular-nums shrink-0 text-[#94A3B8]">
                              {count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {snapshot.viewer.hasAnsweredCurrent && !isReveal && (
                  <p className="text-sm text-[#14B8A6] font-medium">
                    Answer locked. Waiting for other players or reveal...
                  </p>
                )}

                {isReveal && snapshot.reveal && (
                  <div className="p-4 rounded-xl bg-[#0B1220] border border-[#22C55E]/35 space-y-1.5">
                    <p className="text-sm font-semibold text-[#22C55E]">
                      Correct Answer: {snapshot.reveal.correctAnswer}
                    </p>
                    {snapshot.reveal.explanation && (
                      <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
                        {snapshot.reveal.explanation}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </section>

          {/* Real-time Leaderboard Sidebar */}
          <aside className="lg:col-span-4 space-y-4">
            {snapshot.config.teamMode && snapshot.teamLeaderboard.length > 0 && (
              <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 space-y-3">
                <h3 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                  <Shield className="w-4 h-4 text-[#38BDF8]" />
                  Live Team Standings
                </h3>
                <div className="space-y-2">
                  {snapshot.teamLeaderboard.map((t) => (
                    <div
                      key={t.teamId}
                      className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs text-[#94A3B8] w-4">{t.rank}.</span>
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: t.color }}
                        />
                        <span className="text-sm font-medium text-[#F8FAFC] truncate">
                          {t.name}
                        </span>
                      </div>
                      <span className="font-mono text-sm font-bold tabular-nums text-[#F8FAFC]">
                        {t.score}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#F8FAFC] flex items-center gap-2">
                <Trophy className="w-4 h-4 text-[#14B8A6]" />
                Live Leaderboard
              </h3>
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {snapshot.leaderboard.map((entry) => {
                  const pMeta = snapshot.participants.find(
                    (p) => p.id === entry.participantId
                  );
                  return (
                    <div
                      key={entry.participantId}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[#0B1220] border border-[#263449]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono text-xs text-[#94A3B8] w-4 shrink-0">
                          {entry.rank}.
                        </span>
                        <UserAvatar
                          name={entry.displayName}
                          color={entry.avatarColor}
                          size="xs"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#F8FAFC] truncate">
                            {entry.displayName}
                          </p>
                          <p className="text-[11px] text-[#94A3B8]">
                            {pMeta?.hasAnsweredCurrent ? (
                              <span className="text-[#22C55E]">Answered</span>
                            ) : pMeta?.status === 'disconnected' ? (
                              <span className="text-[#F59E0B]">Disconnected</span>
                            ) : (
                              'Thinking...'
                            )}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-sm font-bold tabular-nums text-[#14B8A6] shrink-0">
                        {entry.score}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </aside>
        </div>

        <ConfirmModal
          open={endConfirmOpen}
          title="End competition now?"
          message="This will lock remaining questions, calculate final rankings, and show the final podium to all participants."
          confirmLabel="End Competition"
          variant="danger"
          onCancel={() => setEndConfirmOpen(false)}
          onConfirm={() => {
            setEndConfirmOpen(false);
            void callRoomAction(`/api/rooms/${snapshot.code}/end`, 'POST', {}, 'end');
          }}
        />
      </div>
    );
  }

  // ======================== INDEPENDENT COMPETITION ========================
  if (snapshot.config.mode === 'independent' && snapshot.status === 'active') {
    const started = Boolean(snapshot.independentProgress?.startedAt);
    const submitted = Boolean(snapshot.independentProgress?.submittedAt);
    const indQuestions = snapshot.independentQuestions ?? [];
    const currentIndQ = indQuestions[indIndex];
    const indAnsweredCount = Object.values(indAnswers).filter((v) => v.trim()).length;

    return (
      <div className="space-y-6 animate-fade-in">
        {roomHeader}

        {isHost && (
          <div className="rounded-xl bg-[#111C2E] border border-[#38BDF8]/30 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[#38BDF8]">
                Host Independent Monitor
              </p>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                {snapshot.participants.filter((p) => p.completedIndependent).length} of{' '}
                {snapshot.participants.length} submitted. Rankings stay hidden from players until you close the competition.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEndConfirmOpen(true)}
              className="px-4 py-2 rounded-lg bg-[#EF4444]/15 border border-[#EF4444]/40 text-xs font-semibold text-[#EF4444] hover:bg-[#EF4444]/25"
            >
              Close Competition & Reveal Rankings
            </button>
          </div>
        )}

        {submitted ? (
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-10 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-[#22C55E] mx-auto" />
            <h3 className="text-xl font-bold text-[#F8FAFC]">Your attempt is submitted</h3>
            <p className="text-sm text-[#94A3B8] max-w-md mx-auto">
              Final rankings and detailed results will appear here automatically once {snapshot.hostName} closes the competition.
            </p>
          </div>
        ) : !snapshot.viewer.participantId && isHost ? (
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#F8FAFC]">Participant Progress</h3>
            <div className="divide-y divide-[#263449]">
              {snapshot.leaderboard.map((entry) => (
                <div key={entry.participantId} className="py-3 flex items-center justify-between text-sm">
                  <div className="flex items-center gap-3">
                    <UserAvatar name={entry.displayName} color={entry.avatarColor} size="sm" />
                    <div>
                      <p className="font-medium text-[#F8FAFC]">{entry.displayName}</p>
                      <p className="text-xs text-[#94A3B8]">
                        {entry.completedIndependent ? 'Submitted' : 'In progress / waiting'}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-[#14B8A6]">
                    {entry.completedIndependent ? `${entry.score} pts` : '—'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : !started ? (
          <div className="rounded-2xl bg-[#111C2E] border border-[#263449] p-10 text-center space-y-4">
            <Clock className="w-10 h-10 text-[#38BDF8] mx-auto" />
            <h3 className="text-xl font-bold text-[#F8FAFC]">Ready to begin?</h3>
            <p className="text-sm text-[#94A3B8] max-w-md mx-auto">
              This is an independent competition with {snapshot.totalQuestions} questions.
              {snapshot.config.timerSeconds > 0
                ? ` Once you start, you have ${formatDuration(snapshot.config.timerSeconds)} to finish.`
                : ' Complete at your own pace before the host closes the window.'}
            </p>
            <button
              type="button"
              disabled={busyAction === 'ind_start'}
              onClick={() =>
                void callRoomAction(
                  `/api/rooms/${snapshot.code}/independent/start`,
                  'POST',
                  {},
                  'ind_start'
                )
              }
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold glow-teal"
            >
              <Play className="w-4 h-4 fill-current" />
              Start My Attempt
            </button>
          </div>
        ) : currentIndQ ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-8 rounded-2xl bg-[#111C2E] border border-[#263449] p-6 sm:p-8 space-y-6">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[#94A3B8]">
                  Question{' '}
                  <span className="font-mono text-[#F8FAFC]">
                    {indIndex + 1} / {indQuestions.length}
                  </span>
                </span>
                {independentSecondsLeft !== null && (
                  <span className="font-mono text-sm font-bold text-[#38BDF8] tabular-nums">
                    {formatDuration(independentSecondsLeft)}
                  </span>
                )}
              </div>

              <h3 className="text-lg sm:text-xl font-semibold text-[#F8FAFC] leading-relaxed">
                {currentIndQ.prompt}
              </h3>

              {currentIndQ.type === 'fill_blank' ? (
                <input
                  type="text"
                  value={indAnswers[currentIndQ.id] ?? ''}
                  onChange={(e) =>
                    setIndAnswers((prev) => ({
                      ...prev,
                      [currentIndQ.id]: e.target.value,
                    }))
                  }
                  placeholder="Type your answer..."
                  className="w-full px-4 py-3 rounded-xl bg-[#0B1220] border border-[#263449] text-[#F8FAFC] focus:outline-none focus:border-[#14B8A6]"
                />
              ) : (
                <div className="space-y-3">
                  {currentIndQ.options.map((opt, idx) => {
                    const selected = indAnswers[currentIndQ.id] === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() =>
                          setIndAnswers((prev) => ({
                            ...prev,
                            [currentIndQ.id]: opt,
                          }))
                        }
                        className={`w-full text-left p-4 rounded-xl border flex items-center gap-3 ${
                          selected
                            ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#F8FAFC]'
                            : 'bg-[#0B1220] border-[#263449] text-[#F8FAFC] hover:border-[#38BDF8]/60'
                        }`}
                      >
                        <span className="w-7 h-7 rounded-lg bg-[#1E293B] text-xs font-mono font-semibold flex items-center justify-center shrink-0">
                          {String.fromCharCode(65 + idx)}
                        </span>
                        <span className="text-sm sm:text-base">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="pt-4 border-t border-[#263449] flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={indIndex === 0}
                  onClick={() => setIndIndex((i) => Math.max(0, i - 1))}
                  className="px-4 py-2 rounded-xl bg-[#1E293B] border border-[#263449] text-sm font-medium disabled:opacity-40"
                >
                  Previous
                </button>
                {indIndex < indQuestions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setIndIndex((i) => Math.min(indQuestions.length - 1, i + 1))}
                    className="px-5 py-2 rounded-xl bg-[#14B8A6] text-[#0B1220] text-sm font-semibold"
                  >
                    Next
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIndConfirmOpen(true)}
                    className="px-5 py-2 rounded-xl bg-[#14B8A6] text-[#0B1220] text-sm font-semibold"
                  >
                    Submit Attempt
                  </button>
                )}
              </div>
            </section>

            <aside className="lg:col-span-4 rounded-2xl bg-[#111C2E] border border-[#263449] p-5 space-y-4">
              <div className="flex items-center justify-between text-sm">
                <span className="font-semibold text-[#F8FAFC]">Progress</span>
                <span className="font-mono text-xs text-[#94A3B8]">
                  {indAnsweredCount}/{indQuestions.length}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-2">
                {indQuestions.map((iq, idx) => (
                  <button
                    key={iq.id}
                    type="button"
                    onClick={() => setIndIndex(idx)}
                    className={`h-9 rounded-lg font-mono text-xs font-semibold border ${
                      idx === indIndex
                        ? 'border-[#38BDF8] bg-[#38BDF8]/15 text-[#F8FAFC]'
                        : indAnswers[iq.id]?.trim()
                        ? 'border-[#14B8A6]/50 bg-[#14B8A6]/15 text-[#14B8A6]'
                        : 'border-[#263449] bg-[#0B1220] text-[#94A3B8]'
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setIndConfirmOpen(true)}
                className="w-full py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold"
              >
                Finish & Submit
              </button>
            </aside>
          </div>
        ) : null}

        <ConfirmModal
          open={indConfirmOpen}
          title="Submit independent attempt?"
          message={`You answered ${indAnsweredCount} of ${indQuestions.length} questions. Submissions cannot be edited once sent.`}
          confirmLabel={busyAction === 'ind_submit' ? 'Submitting...' : 'Submit Attempt'}
          onCancel={() => setIndConfirmOpen(false)}
          onConfirm={() => void handleIndependentSubmit()}
        />

        <ConfirmModal
          open={endConfirmOpen}
          title="Close competition and reveal rankings?"
          message="Participants who have not submitted yet will be locked out and final standings will be displayed immediately."
          confirmLabel="Close Competition"
          variant="danger"
          onCancel={() => setEndConfirmOpen(false)}
          onConfirm={() => {
            setEndConfirmOpen(false);
            void callRoomAction(`/api/rooms/${snapshot.code}/end`, 'POST', {}, 'end');
          }}
        />
      </div>
    );
  }

  // ======================== FINAL RESULTS & PODIUM ========================
  const top3 = snapshot.leaderboard.slice(0, 3);
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean);
  const winningTeam =
    snapshot.config.teamMode && snapshot.teamLeaderboard.length > 0
      ? snapshot.teamLeaderboard[0]
      : null;

  return (
    <div className="space-y-6 animate-fade-in">
      {roomHeader}

      {/* Winner Spotlight & Podium */}
      <section className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-1.5">
          <p className="text-xs font-semibold text-[#38BDF8] uppercase tracking-wider">
            Final Results
          </p>
          <h3 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
            {winningTeam
              ? `${winningTeam.name} Wins!`
              : top3[0]
              ? `${top3[0].displayName} Takes First Place`
              : 'Competition Complete'}
          </h3>
          {winningTeam && (
            <p className="text-sm text-[#94A3B8]">
              Combined team score:{' '}
              <span className="font-mono font-bold text-[#14B8A6]">
                {winningTeam.score} pts
              </span>
            </p>
          )}
        </div>

        {/* Podium Display */}
        {top3.length > 0 && (
          <div className="flex flex-col sm:flex-row items-end justify-center gap-4 pt-4">
            {podiumOrder.map((entry) => {
              const isFirst = entry.rank === 1;
              const isSecond = entry.rank === 2;
              const heightClass = isFirst
                ? 'sm:min-h-[210px] border-[#14B8A6]/60 bg-[#14B8A6]/10 glow-teal'
                : isSecond
                ? 'sm:min-h-[175px] border-[#38BDF8]/45 bg-[#38BDF8]/8'
                : 'sm:min-h-[145px] border-[#263449] bg-[#0B1220]';
              return (
                <div
                  key={entry.participantId}
                  className={`w-full sm:w-52 rounded-2xl border p-5 flex flex-col items-center justify-center text-center gap-2 ${heightClass}`}
                >
                  {isFirst && <Crown className="w-6 h-6 text-[#F59E0B]" />}
                  <span className="font-mono text-xs font-bold text-[#94A3B8]">
                    #{entry.rank}
                  </span>
                  <UserAvatar
                    name={entry.displayName}
                    color={entry.avatarColor}
                    size={isFirst ? 'lg' : 'md'}
                  />
                  <p className="text-sm font-semibold text-[#F8FAFC] truncate max-w-full">
                    {entry.displayName}
                  </p>
                  <p className="text-xl font-bold font-mono tabular-nums text-[#14B8A6]">
                    {entry.score} pts
                  </p>
                  <p className="text-xs text-[#94A3B8] tabular-nums">
                    {entry.accuracy}% accuracy
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          {isHost && (
            <>
              <button
                type="button"
                disabled={busyAction === 'rematch'}
                onClick={() =>
                  void callRoomAction(`/api/rooms/${snapshot.code}/rematch`, 'POST', {}, 'rematch')
                }
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1220] text-sm font-semibold"
              >
                <RotateCcw className="w-4 h-4" />
                Start Rematch
              </button>
              <button
                type="button"
                onClick={() => setShowRegenPanel((v) => !v)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#1E293B] border border-[#263449] hover:border-[#38BDF8] text-sm font-medium text-[#38BDF8]"
              >
                <RefreshCw className="w-4 h-4" />
                Generate New Questions
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onReturnDashboard}
            className="px-4 py-2.5 rounded-xl bg-[#1E293B] border border-[#263449] text-sm font-medium text-[#F8FAFC] hover:border-[#14B8A6]"
          >
            Return to Dashboard
          </button>
        </div>

        {isHost && showRegenPanel && (
          <div className="max-w-lg mx-auto p-4 rounded-xl bg-[#0B1220] border border-[#263449] flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={regenTopic}
              onChange={(e) => setRegenTopic(e.target.value)}
              placeholder="Topic for new round"
              className="flex-1 px-3 py-2 rounded-lg bg-[#111C2E] border border-[#263449] text-sm text-[#F8FAFC]"
            />
            <button
              type="button"
              disabled={busyAction === 'regen'}
              onClick={async () => {
                const ok = await callRoomAction(
                  `/api/rooms/${snapshot.code}/regenerate-questions`,
                  'POST',
                  { topic: regenTopic.trim() },
                  'regen'
                );
                if (ok) {
                  setShowRegenPanel(false);
                  onNotify('success', 'Fresh AI questions ready in waiting room!');
                }
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#14B8A6] text-[#0B1220] text-sm font-semibold whitespace-nowrap"
            >
              {busyAction === 'regen' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Generate
            </button>
          </div>
        )}
      </section>

      {/* Tabs: Final Leaderboard | Team Results | Answer Review */}
      <div className="inline-flex p-1 rounded-xl bg-[#111C2E] border border-[#263449] gap-1">
        <button
          type="button"
          onClick={() => setResultsTab('standings')}
          className={`px-4 py-2 rounded-lg text-sm font-medium ${
            resultsTab === 'standings'
              ? 'bg-[#1E293B] text-[#F8FAFC]'
              : 'text-[#94A3B8] hover:text-[#F8FAFC]'
          }`}
        >
          Final Leaderboard
        </button>
        {snapshot.config.teamMode && snapshot.teamLeaderboard.length > 0 && (
          <button
            type="button"
            onClick={() => setResultsTab('teams')}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${
              resultsTab === 'teams'
                ? 'bg-[#1E293B] text-[#F8FAFC]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Team Results
          </button>
        )}
        {snapshot.reviewQuestions && (
          <button
            type="button"
            onClick={() => setResultsTab('review')}
            className={`px-4 py-2 rounded-lg text-sm font-medium ${
              resultsTab === 'review'
                ? 'bg-[#1E293B] text-[#F8FAFC]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Answer Review
          </button>
        )}
      </div>

      {resultsTab === 'standings' && (
        <section className="rounded-2xl bg-[#111C2E] border border-[#263449] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-[#94A3B8] border-b border-[#263449] bg-[#0B1220]/50">
                <tr>
                  <th className="px-6 py-3 font-medium">Rank</th>
                  <th className="px-4 py-3 font-medium">Participant</th>
                  {snapshot.config.teamMode && (
                    <th className="px-4 py-3 font-medium">Team</th>
                  )}
                  <th className="px-4 py-3 font-medium text-right">Points</th>
                  <th className="px-4 py-3 font-medium text-right">Correct</th>
                  <th className="px-4 py-3 font-medium text-right">Accuracy</th>
                  <th className="px-6 py-3 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#263449]">
                {snapshot.leaderboard.map((e) => (
                  <tr key={e.participantId} className="hover:bg-[#1E293B]/30">
                    <td className="px-6 py-3.5 font-mono font-bold text-[#94A3B8]">
                      #{e.rank}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <UserAvatar name={e.displayName} color={e.avatarColor} size="xs" />
                        <span className="font-medium text-[#F8FAFC]">{e.displayName}</span>
                      </div>
                    </td>
                    {snapshot.config.teamMode && (
                      <td className="px-4 py-3.5" style={{ color: e.teamColor ?? '#94A3B8' }}>
                        {e.teamName ?? '—'}
                      </td>
                    )}
                    <td className="px-4 py-3.5 text-right font-mono font-bold tabular-nums text-[#14B8A6]">
                      {e.score}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#F8FAFC]">
                      {e.correctCount}/{e.totalQuestions}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#38BDF8]">
                      {e.accuracy}%
                    </td>
                    <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[#94A3B8]">
                      {formatDuration(e.totalTimeMs / 1000)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {resultsTab === 'teams' && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {snapshot.teamLeaderboard.map((t) => (
            <div
              key={t.teamId}
              className="rounded-2xl bg-[#111C2E] border border-[#263449] p-6 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-3.5 h-3.5 rounded-full"
                    style={{ backgroundColor: t.color }}
                  />
                  <h4 className="text-lg font-bold text-[#F8FAFC]">{t.name}</h4>
                </div>
                <span className="font-mono text-sm text-[#94A3B8]">Rank #{t.rank}</span>
              </div>
              <p className="text-3xl font-bold font-mono tabular-nums" style={{ color: t.color }}>
                {t.score} pts
              </p>
              <p className="text-xs text-[#94A3B8]">
                {t.memberCount} members · {t.correctCount} total correct · {t.averageAccuracy}% avg accuracy
              </p>
            </div>
          ))}
        </section>
      )}

      {resultsTab === 'review' && snapshot.reviewQuestions && (
        <section className="space-y-4">
          {snapshot.reviewQuestions.map((rq, idx) => (
            <div
              key={rq.id}
              className="rounded-2xl bg-[#111C2E] border border-[#263449] p-5 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm sm:text-base font-medium text-[#F8FAFC]">
                  {idx + 1}. {rq.prompt}
                </p>
                {rq.isCorrect ? (
                  <CheckCircle2 className="w-4.5 h-4.5 text-[#22C55E] shrink-0" />
                ) : (
                  <XCircle className="w-4.5 h-4.5 text-[#EF4444] shrink-0" />
                )}
              </div>
              <p className="text-xs text-[#94A3B8]">
                Correct Answer:{' '}
                <span className="text-[#22C55E] font-medium">{rq.correctAnswer}</span>
                {rq.userAnswer && (
                  <>
                    {' '}
                    · Your Answer:{' '}
                    <span className={rq.isCorrect ? 'text-[#22C55E]' : 'text-[#EF4444]'}>
                      {rq.userAnswer}
                    </span>
                  </>
                )}
              </p>
              {rq.explanation && (
                <p className="text-xs text-[#94A3B8] leading-relaxed">{rq.explanation}</p>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
