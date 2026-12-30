import crypto from 'node:crypto';
import type http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  LeaderboardEntry,
  QuizQuestion,
  QuizQuestionPublic,
  RoomParticipant,
  RoomRevealState,
  RoomSnapshot,
  TeamLeaderboardEntry,
} from '../src/shared/types';
import {
  TEAM_COLOR_PALETTE,
  hashToken,
  normalizeAnswer,
  store,
  type StoredRoom,
  type StoredRoomParticipant,
} from './store';

interface ClientMeta {
  ws: WebSocket;
  roomCode: string | null;
  userId: string | null;
  participantToken: string | null;
  participantId: string | null;
  isHost: boolean;
  isAlive: boolean;
}

export function toPublicQuestion(q: QuizQuestion): QuizQuestionPublic {
  return {
    id: q.id,
    type: q.type,
    prompt: q.prompt,
    options: q.options,
    topicTag: q.topicTag,
    difficulty: q.difficulty,
  };
}

export function computeLeaderboards(room: StoredRoom): {
  leaderboard: LeaderboardEntry[];
  teamLeaderboard: TeamLeaderboardEntry[];
} {
  const totalQuestions = room.questions.length;
  const teamMap = new Map(room.teams.map((t) => [t.id, t]));

  const entries: LeaderboardEntry[] = room.participants.map((p) => {
    const team = p.teamId ? teamMap.get(p.teamId) : undefined;
    const accuracy =
      totalQuestions > 0 ? Math.round((p.correctCount / totalQuestions) * 100) : 0;
    return {
      rank: 0,
      participantId: p.id,
      displayName: p.displayName,
      avatarColor: p.avatarColor,
      teamId: p.teamId,
      teamName: team?.name ?? null,
      teamColor: team?.color ?? null,
      score: p.score,
      correctCount: p.correctCount,
      answeredCount: p.answeredCount,
      totalQuestions,
      accuracy,
      totalTimeMs: p.totalTimeMs,
      completedIndependent: Boolean(p.independentSubmittedAt),
      status: p.status,
    };
  });

  // Sort: highest score, then most correct, then fastest completion time
  entries.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    return a.totalTimeMs - b.totalTimeMs;
  });

  entries.forEach((e, idx) => {
    e.rank = idx + 1;
  });

  const teamLeaderboard: TeamLeaderboardEntry[] = room.teams.map((team) => {
    const members = entries.filter((e) => e.teamId === team.id);
    const score = members.reduce((s, m) => s + m.score, 0);
    const correctCount = members.reduce((s, m) => s + m.correctCount, 0);
    const totalTimeMs = members.reduce((s, m) => s + m.totalTimeMs, 0);
    const averageAccuracy =
      members.length > 0
        ? Math.round(
            members.reduce((s, m) => s + m.accuracy, 0) / members.length
          )
        : 0;
    return {
      rank: 0,
      teamId: team.id,
      name: team.name,
      color: team.color,
      score,
      correctCount,
      memberCount: members.length,
      averageAccuracy,
      totalTimeMs,
    };
  });

  teamLeaderboard.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
    return a.totalTimeMs - b.totalTimeMs;
  });

  teamLeaderboard.forEach((t, idx) => {
    t.rank = idx + 1;
  });

  return { leaderboard: entries, teamLeaderboard };
}

export function buildRoomSnapshot(
  room: StoredRoom,
  viewer: { userId?: string | null; participantToken?: string | null }
): RoomSnapshot {
  const isHost = Boolean(viewer.userId && viewer.userId === room.hostUserId);
  let participant: StoredRoomParticipant | undefined;

  if (viewer.participantToken) {
    const tHash = hashToken(viewer.participantToken);
    participant = room.participants.find((p) => p.tokenHash === tHash);
  }
  if (!participant && viewer.userId) {
    participant = room.participants.find((p) => p.userId === viewer.userId);
  }

  const role: RoomSnapshot['viewer']['role'] = isHost
    ? 'host'
    : participant
    ? 'participant'
    : 'guest_preview';

  const currentQuestionRaw =
    room.config.mode === 'live' &&
    room.currentQuestionIndex >= 0 &&
    room.currentQuestionIndex < room.questions.length
      ? room.questions[room.currentQuestionIndex]
      : null;

  const participantCurrentAnswer =
    participant && currentQuestionRaw
      ? room.answers.find(
          (a) =>
            a.participantId === participant!.id &&
            a.questionId === currentQuestionRaw.id
        )
      : undefined;

  // Reveal state: only exposed when status is 'revealing' or 'finished'
  let reveal: RoomRevealState | null = null;
  if (
    currentQuestionRaw &&
    (room.status === 'revealing' || room.status === 'finished') &&
    room.revealQuestionId === currentQuestionRaw.id
  ) {
    const qAnswers = room.answers.filter(
      (a) => a.questionId === currentQuestionRaw.id
    );
    const distribution: Record<string, number> = {};
    for (const opt of currentQuestionRaw.options) {
      distribution[opt] = 0;
    }
    for (const a of qAnswers) {
      const k = a.selectedAnswer || '(No answer)';
      distribution[k] = (distribution[k] ?? 0) + 1;
    }
    reveal = {
      questionIndex: room.currentQuestionIndex,
      questionId: currentQuestionRaw.id,
      correctAnswer: currentQuestionRaw.correctAnswer,
      explanation: currentQuestionRaw.explanation,
      distribution,
    };
  }

  // Independent mode payload
  let independentQuestions: QuizQuestionPublic[] | null = null;
  let independentProgress: RoomSnapshot['independentProgress'] = null;
  if (room.config.mode === 'independent' && (room.status === 'active' || room.status === 'finished')) {
    if (participant) {
      const pAnswers = room.answers.filter(
        (a) => a.participantId === participant!.id
      );
      const answersMap: Record<string, string> = {};
      for (const a of pAnswers) answersMap[a.questionId] = a.selectedAnswer;
      independentProgress = {
        startedAt: participant.independentStartedAt,
        submittedAt: participant.independentSubmittedAt,
        answeredQuestionIds: pAnswers.map((a) => a.questionId),
        answersMap,
      };
      if (room.status === 'active' && !participant.independentSubmittedAt) {
        independentQuestions = room.questions.map(toPublicQuestion);
      }
    }
  }

  // Protected review questions: only after finished & permitted (or host after finish)
  let reviewQuestions: RoomSnapshot['reviewQuestions'] = null;
  if (room.status === 'finished' && (room.config.allowReviewAfter || isHost)) {
    const pAnswersMap = new Map(
      participant
        ? room.answers
            .filter((a) => a.participantId === participant!.id)
            .map((a) => [a.questionId, a])
        : []
    );
    reviewQuestions = room.questions.map((q) => {
      const a = pAnswersMap.get(q.id);
      return {
        ...q,
        userAnswer: a?.selectedAnswer ?? '',
        isCorrect: a?.isCorrect ?? false,
        pointsEarned: a?.pointsEarned ?? 0,
      };
    });
  }

  const { leaderboard, teamLeaderboard } = computeLeaderboards(room);
  const showLeaderboard =
    room.config.mode === 'live' ||
    room.status === 'finished' ||
    isHost;

  const participantDtos: RoomParticipant[] = room.participants.map((p) => {
    const hasAnsweredCurrent = Boolean(
      currentQuestionRaw &&
        room.answers.some(
          (a) =>
            a.participantId === p.id && a.questionId === currentQuestionRaw.id
        )
    );
    return {
      id: p.id,
      displayName: p.displayName,
      status: p.status,
      isReady: p.isReady,
      isHost: p.isHost,
      teamId: p.teamId,
      avatarColor: p.avatarColor,
      joinedAt: p.joinedAt,
      lastSeenAt: p.lastSeenAt,
      hasAnsweredCurrent,
      currentQuestionIndex: p.currentQuestionIndex,
      completedIndependent: Boolean(p.independentSubmittedAt),
      score: showLeaderboard ? p.score : 0,
      correctCount: showLeaderboard ? p.correctCount : 0,
      answeredCount: p.answeredCount,
      totalTimeMs: showLeaderboard ? p.totalTimeMs : 0,
    };
  });

  // Hide scores in leaderboard for independent non-host viewers while active
  const safeLeaderboard = showLeaderboard
    ? leaderboard
    : leaderboard.map((e) => ({
        ...e,
        score: 0,
        correctCount: 0,
        accuracy: 0,
        totalTimeMs: 0,
      }));

  const safeTeamLeaderboard = showLeaderboard
    ? teamLeaderboard
    : teamLeaderboard.map((t) => ({
        ...t,
        score: 0,
        correctCount: 0,
        averageAccuracy: 0,
        totalTimeMs: 0,
      }));

  return {
    id: room.id,
    code: room.code,
    invitePath: `/?room=${room.code}`,
    quizTitle: room.quizTitle,
    quizTopic: room.quizTopic,
    difficulty: room.difficulty,
    hostName: room.hostName,
    hostUserId: room.hostUserId,
    status: room.status,
    config: room.config,
    totalQuestions: room.questions.length,
    currentQuestionIndex: room.currentQuestionIndex,
    questionStartedAt: room.questionStartedAt,
    questionEndsAt: room.questionEndsAt,
    pausedRemainingMs: room.pausedRemainingMs,
    currentQuestion:
      role === 'guest_preview'
        ? null
        : currentQuestionRaw
        ? toPublicQuestion(currentQuestionRaw)
        : null,
    reveal: role === 'guest_preview' ? null : reveal,
    independentQuestions,
    independentProgress,
    reviewQuestions,
    participants: participantDtos,
    teams: room.teams,
    leaderboard: safeLeaderboard,
    teamLeaderboard: safeTeamLeaderboard,
    showLeaderboard,
    createdAt: room.createdAt,
    expiresAt: room.expiresAt,
    viewer: {
      role,
      participantId: participant?.id ?? null,
      displayName: participant?.displayName ?? null,
      hasAnsweredCurrent: Boolean(participantCurrentAnswer),
      submittedAnswerCurrent: participantCurrentAnswer?.selectedAnswer ?? null,
    },
  };
}

class MultiplayerHub {
  private wss: WebSocketServer | null = null;
  private clients = new Set<ClientMeta>();
  private roomClients = new Map<string, Set<ClientMeta>>();
  private tickInterval: NodeJS.Timeout | null = null;

  public attach(
    server: http.Server,
    parseCookies: (cookieHeader?: string) => Record<string, string>
  ): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws, req) => {
      const cookies = parseCookies(req.headers.cookie);
      const user = store.getUserBySessionToken(cookies['quizgen_session']);

      const meta: ClientMeta = {
        ws,
        roomCode: null,
        userId: user?.id ?? null,
        participantToken: null,
        participantId: null,
        isHost: false,
        isAlive: true,
      };
      this.clients.add(meta);

      ws.on('pong', () => {
        meta.isAlive = true;
      });

      ws.on('message', (data) => {
        try {
          const msg = JSON.parse(data.toString()) as {
            type: string;
            roomCode?: string;
            participantToken?: string;
          };
          if (msg.type === 'subscribe' && msg.roomCode) {
            this.subscribeClient(
              meta,
              msg.roomCode.toUpperCase(),
              msg.participantToken || cookies[`quizgen_room_${msg.roomCode.toUpperCase()}`] || null
            );
          } else if (msg.type === 'ping') {
            this.send(ws, { type: 'pong' });
          }
        } catch {
          // Ignore malformed message
        }
      });

      ws.on('close', () => {
        this.handleDisconnect(meta);
      });
    });

    // Server-side heartbeat & room timer loop
    this.tickInterval = setInterval(() => {
      this.runTick();
    }, 1000);
  }

  private subscribeClient(
    meta: ClientMeta,
    roomCode: string,
    participantToken: string | null
  ): void {
    // Unsubscribe from prior room
    if (meta.roomCode) {
      const prevSet = this.roomClients.get(meta.roomCode);
      if (prevSet) {
        prevSet.delete(meta);
        if (prevSet.size === 0) this.roomClients.delete(meta.roomCode);
      }
    }

    const room = store.db.rooms.find((r) => r.code === roomCode);
    if (!room) {
      this.send(meta.ws, {
        type: 'error',
        message: 'Room not found or expired.',
      });
      return;
    }

    meta.roomCode = roomCode;
    meta.participantToken = participantToken;
    meta.isHost = Boolean(meta.userId && meta.userId === room.hostUserId);

    let participant: StoredRoomParticipant | undefined;
    if (participantToken) {
      const tHash = hashToken(participantToken);
      participant = room.participants.find((p) => p.tokenHash === tHash);
    }
    if (!participant && meta.userId) {
      participant = room.participants.find((p) => p.userId === meta.userId);
    }

    meta.participantId = participant?.id ?? null;

    if (!this.roomClients.has(roomCode)) {
      this.roomClients.set(roomCode, new Set());
    }
    this.roomClients.get(roomCode)!.add(meta);

    if (participant) {
      const nowIso = new Date().toISOString();
      participant.lastSeenAt = nowIso;
      if (participant.status === 'disconnected') {
        participant.status = participant.independentSubmittedAt
          ? 'finished'
          : participant.isReady
          ? 'ready'
          : 'joined';
        store.saveSoon();
        this.broadcastRoom(roomCode);
        return;
      }
    }

    this.send(meta.ws, {
      type: 'room:state',
      snapshot: buildRoomSnapshot(room, {
        userId: meta.userId,
        participantToken: meta.participantToken,
      }),
    });
  }

  private handleDisconnect(meta: ClientMeta): void {
    this.clients.delete(meta);
    if (!meta.roomCode) return;

    const code = meta.roomCode;
    const set = this.roomClients.get(code);
    if (set) {
      set.delete(meta);
      if (set.size === 0) this.roomClients.delete(code);
    }

    if (meta.participantId) {
      // Check if participant still has another active socket open
      const stillConnected =
        set &&
        Array.from(set).some((c) => c.participantId === meta.participantId);
      if (!stillConnected) {
        const room = store.db.rooms.find((r) => r.code === code);
        const p = room?.participants.find((x) => x.id === meta.participantId);
        if (
          room &&
          p &&
          room.status !== 'finished' &&
          p.status !== 'waiting' &&
          !p.independentSubmittedAt
        ) {
          p.status = 'disconnected';
          p.lastSeenAt = new Date().toISOString();
          store.saveSoon();
          this.broadcastRoom(code);
        }
      }
    }
  }

  public broadcastRoom(roomCode: string): void {
    const room = store.db.rooms.find((r) => r.code === roomCode);
    const set = this.roomClients.get(roomCode);
    if (!room || !set) return;
    for (const meta of set) {
      if (meta.ws.readyState === WebSocket.OPEN) {
        this.send(meta.ws, {
          type: 'room:state',
          snapshot: buildRoomSnapshot(room, {
            userId: meta.userId,
            participantToken: meta.participantToken,
          }),
        });
      }
    }
  }

  public notifyParticipantRemoved(roomCode: string, participantId: string): void {
    const set = this.roomClients.get(roomCode);
    if (!set) return;
    for (const meta of set) {
      if (meta.participantId === participantId) {
        this.send(meta.ws, {
          type: 'room:removed',
          message: 'You were removed from this room by the host.',
        });
        meta.participantId = null;
        meta.participantToken = null;
      }
    }
  }

  private send(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private runTick(): void {
    const now = Date.now();
    for (const room of store.db.rooms) {
      // Room expiry
      if (
        room.status !== 'finished' &&
        room.status !== 'expired' &&
        new Date(room.expiresAt).getTime() <= now
      ) {
        room.status = 'expired';
        store.saveSoon();
        this.broadcastRoom(room.code);
        continue;
      }

      // Live battle timer expiration -> reveal answer automatically
      if (
        room.config.mode === 'live' &&
        room.status === 'active' &&
        room.questionEndsAt &&
        now >= new Date(room.questionEndsAt).getTime()
      ) {
        const q = room.questions[room.currentQuestionIndex];
        if (q) {
          room.status = 'revealing';
          room.revealQuestionId = q.id;
          room.questionEndsAt = null;
          store.saveSoon();
          this.broadcastRoom(room.code);
        }
      }

      // Independent competition closing window expiration
      if (
        room.config.mode === 'independent' &&
        room.status === 'active' &&
        room.config.closesAt &&
        now >= new Date(room.config.closesAt).getTime()
      ) {
        this.finalizeRoom(room);
      }
    }
  }

  public finalizeRoom(room: StoredRoom): void {
    room.status = 'finished';
    room.questionEndsAt = null;
    room.pausedRemainingMs = null;
    const lastQ = room.questions[room.currentQuestionIndex];
    if (lastQ) room.revealQuestionId = lastQ.id;

    for (const p of room.participants) {
      if (p.joinedAt) {
        p.status = 'finished';
        store.recordMultiplayerAttemptForUser(room, p);
      }
    }
    store.saveSoon();
    this.broadcastRoom(room.code);
  }

  public startLiveQuestion(room: StoredRoom, index: number): void {
    if (index < 0 || index >= room.questions.length) {
      this.finalizeRoom(room);
      return;
    }
    room.currentQuestionIndex = index;
    room.status = 'active';
    room.revealQuestionId = null;
    room.pausedRemainingMs = null;
    const now = Date.now();
    room.questionStartedAt = new Date(now).toISOString();
    room.questionEndsAt =
      room.config.timerSeconds > 0
        ? new Date(now + room.config.timerSeconds * 1000).toISOString()
        : null;
    store.saveSoon();
    this.broadcastRoom(room.code);
  }

  public evaluateAnswer(
    room: StoredRoom,
    question: QuizQuestion,
    selectedAnswer: string,
    elapsedMs: number
  ): { isCorrect: boolean; pointsEarned: number; speedBonus: number } {
    const isCorrect =
      normalizeAnswer(selectedAnswer) === normalizeAnswer(question.correctAnswer);
    if (!isCorrect) {
      return { isCorrect: false, pointsEarned: 0, speedBonus: 0 };
    }
    let speedBonus = 0;
    if (room.config.speedBonusEnabled && room.config.timerSeconds > 0) {
      const totalMs = room.config.timerSeconds * 1000;
      const clampedElapsed = Math.max(0, Math.min(totalMs, elapsedMs));
      speedBonus = Math.round(
        room.config.maxSpeedBonus * (1 - clampedElapsed / totalMs)
      );
    }
    return {
      isCorrect: true,
      pointsEarned: room.config.pointsPerCorrect + speedBonus,
      speedBonus,
    };
  }

  public autoDistributeTeams(room: StoredRoom): void {
    if (room.teams.length === 0) {
      room.teams = [
        { id: crypto.randomUUID(), name: 'Team Teal', color: TEAM_COLOR_PALETTE[0] },
        { id: crypto.randomUUID(), name: 'Team Cyan', color: TEAM_COLOR_PALETTE[1] },
      ];
    }
    room.participants.forEach((p, idx) => {
      p.teamId = room.teams[idx % room.teams.length].id;
    });
  }

  public close(): void {
    if (this.tickInterval) clearInterval(this.tickInterval);
    this.wss?.close();
  }
}

export const multiplayerHub = new MultiplayerHub();
