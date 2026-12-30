import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActivityEventType,
  AnalyticsOverview,
  CompetitionMode,
  Difficulty,
  HostActivityEvent,
  HostOverview,
  HostRoomSummary,
  HostUserDetail,
  HostUserSummary,
  ParticipantStatus,
  Quiz,
  QuizAttempt,
  QuizQuestion,
  RoomConfig,
  RoomStatus,
  RoomTeam,
  UserProfile,
} from '../src/shared/types';

export interface StoredUser extends UserProfile {
  passwordHash: string;
  lastLoginAt?: string | null;
  lastActiveAt?: string | null;
}

export interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
}

export interface StoredAdminSession {
  tokenHash: string;
  email: string;
  createdAt: string;
  expiresAt: string;
}

export interface StoredAdminConfig {
  email: string;
  passwordHash: string;
  updatedAt: string;
}

export interface StoredRoomParticipant {
  id: string;
  displayName: string;
  normalizedName: string;
  userId: string | null;
  tokenHash: string | null;
  status: ParticipantStatus;
  isReady: boolean;
  isHost: boolean;
  teamId: string | null;
  avatarColor: string;
  joinedAt: string | null;
  lastSeenAt: string | null;
  currentQuestionIndex: number;
  independentStartedAt: string | null;
  independentSubmittedAt: string | null;
  score: number;
  correctCount: number;
  answeredCount: number;
  totalTimeMs: number;
}

export interface StoredRoomAnswer {
  id: string;
  participantId: string;
  questionId: string;
  selectedAnswer: string;
  isCorrect: boolean;
  pointsEarned: number;
  speedBonus: number;
  elapsedMs: number;
  submittedAt: string;
}

export interface StoredRoomEvent {
  id: string;
  type: string;
  message: string;
  createdAt: string;
}

export interface StoredRoom {
  id: string;
  code: string;
  hostUserId: string;
  hostName: string;
  sourceQuizId: string | null;
  quizTitle: string;
  quizTopic: string;
  difficulty: Difficulty;
  questions: QuizQuestion[];
  status: RoomStatus;
  config: RoomConfig;
  currentQuestionIndex: number;
  questionStartedAt: string | null;
  questionEndsAt: string | null;
  pausedRemainingMs: number | null;
  revealQuestionId: string | null;
  participants: StoredRoomParticipant[];
  teams: RoomTeam[];
  answers: StoredRoomAnswer[];
  events: StoredRoomEvent[];
  createdAt: string;
  expiresAt: string;
}

interface DatabaseSchema {
  users: StoredUser[];
  sessions: StoredSession[];
  adminSessions: StoredAdminSession[];
  adminConfig: StoredAdminConfig | null;
  activityLogs: HostActivityEvent[];
  quizzes: Quiz[];
  attempts: QuizAttempt[];
  rooms: StoredRoom[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'quizgen-store.json');

const AVATAR_COLORS = [
  '#14B8A6',
  '#38BDF8',
  '#22C55E',
  '#F59E0B',
  '#818CF8',
  '#FB7185',
  '#2DD4BF',
  '#60A5FA',
];

export const TEAM_COLOR_PALETTE = [
  '#14B8A6',
  '#38BDF8',
  '#22C55E',
  '#F59E0B',
  '#A78BFA',
  '#F43F5E',
];

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeAnswer(val: string): string {
  return val.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateRoomCode(existingCodes: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += chars[bytes[i] % chars.length];
    }
    if (!existingCodes.has(code)) return code;
  }
  return crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 8);
}

function emptyDb(): DatabaseSchema {
  return {
    users: [],
    sessions: [],
    adminSessions: [],
    adminConfig: null,
    activityLogs: [],
    quizzes: [],
    attempts: [],
    rooms: [],
  };
}

class DataStore {
  public db: DatabaseSchema;
  private saveTimer: NodeJS.Timeout | null = null;
  private isWriting = false;
  private writePending = false;

  constructor() {
    this.db = this.load();
    this.cleanupExpired();
  }

  private load(): DatabaseSchema {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (!fs.existsSync(DB_FILE)) {
        return emptyDb();
      }
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
      return {
        users: Array.isArray(parsed.users) ? parsed.users : [],
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
        adminSessions: Array.isArray(parsed.adminSessions) ? parsed.adminSessions : [],
        adminConfig:
          parsed.adminConfig &&
          typeof parsed.adminConfig.email === 'string' &&
          typeof parsed.adminConfig.passwordHash === 'string'
            ? parsed.adminConfig
            : null,
        activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : [],
        quizzes: Array.isArray(parsed.quizzes) ? parsed.quizzes : [],
        attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
        rooms: Array.isArray(parsed.rooms) ? parsed.rooms : [],
      };
    } catch {
      return emptyDb();
    }
  }

  public saveSoon(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.flushSync();
    }, 80);
  }

  public flushSync(): void {
    if (this.isWriting) {
      this.writePending = true;
      return;
    }
    this.isWriting = true;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.db), 'utf-8');
      fs.renameSync(tmp, DB_FILE);
    } catch (err) {
      console.error('Failed to persist store:', err);
    } finally {
      this.isWriting = false;
      if (this.writePending) {
        this.writePending = false;
        this.flushSync();
      }
    }
  }

  public cleanupExpired(): void {
    const now = Date.now();
    this.db.sessions = this.db.sessions.filter(
      (s) => new Date(s.expiresAt).getTime() > now
    );
    this.db.adminSessions = this.db.adminSessions.filter(
      (s) => new Date(s.expiresAt).getTime() > now
    );
    for (const room of this.db.rooms) {
      if (
        room.status !== 'finished' &&
        room.status !== 'expired' &&
        new Date(room.expiresAt).getTime() <= now
      ) {
        room.status = 'expired';
      }
    }
  }

  public sanitizeUser(user: StoredUser): UserProfile {
    const {
      passwordHash: _ignored,
      lastLoginAt: _ll,
      lastActiveAt: _la,
      ...safe
    } = user;
    return safe;
  }

  public createAdminSession(email: string): string {
    const rawToken = generateToken();
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 7); // 7 days
    this.db.adminSessions.push({
      tokenHash,
      email,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    });
    this.saveSoon();
    return rawToken;
  }

  public getAdminSession(rawToken: string | undefined): StoredAdminSession | null {
    if (!rawToken) return null;
    const tokenHash = hashToken(rawToken);
    const now = Date.now();
    return (
      this.db.adminSessions.find(
        (s) => s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > now
      ) ?? null
    );
  }

  public revokeAdminSession(rawToken: string | undefined): void {
    if (!rawToken) return;
    const tokenHash = hashToken(rawToken);
    this.db.adminSessions = this.db.adminSessions.filter(
      (s) => s.tokenHash !== tokenHash
    );
    this.saveSoon();
  }

  public logActivity(params: {
    user?: StoredUser | null;
    userName?: string;
    userEmail?: string | null;
    type: ActivityEventType;
    summary: string;
    metadata?: Record<string, string | number | boolean>;
  }): void {
    const nowIso = new Date().toISOString();
    if (params.user) {
      params.user.lastActiveAt = nowIso;
    }
    this.db.activityLogs.unshift({
      id: crypto.randomUUID(),
      userId: params.user?.id ?? null,
      userName: params.user?.displayName ?? params.userName ?? 'Guest',
      userEmail: params.user?.email ?? params.userEmail ?? null,
      type: params.type,
      summary: params.summary,
      metadata: params.metadata,
      createdAt: nowIso,
    });
    // Retain latest 2,000 events
    if (this.db.activityLogs.length > 2000) {
      this.db.activityLogs = this.db.activityLogs.slice(0, 2000);
    }
    this.saveSoon();
  }

  private buildHostUserSummary(user: StoredUser): HostUserSummary {
    const now = Date.now();
    const hasActiveSession = this.db.sessions.some(
      (s) => s.userId === user.id && new Date(s.expiresAt).getTime() > now
    );
    const lastActiveMs = user.lastActiveAt ? new Date(user.lastActiveAt).getTime() : 0;
    const isOnline = hasActiveSession && now - lastActiveMs < 1000 * 60 * 10; // active within 10 min

    const userQuizzes = this.db.quizzes.filter((q) => q.ownerId === user.id);
    const userAttempts = this.db.attempts.filter((a) => a.userId === user.id);
    const averageAccuracy =
      userAttempts.length > 0
        ? Math.round(
            userAttempts.reduce((sum, a) => sum + a.accuracy, 0) / userAttempts.length
          )
        : 0;
    const highestScore =
      userAttempts.length > 0
        ? Math.max(...userAttempts.map((a) => a.score))
        : 0;
    const roomsHosted = this.db.rooms.filter((r) => r.hostUserId === user.id).length;
    const roomsJoined = this.db.rooms.filter((r) =>
      r.participants.some((p) => p.userId === user.id)
    ).length;

    return {
      id: user.id,
      displayName: user.displayName,
      email: user.email,
      bio: user.bio,
      avatarColor: user.avatarColor,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt ?? null,
      lastActiveAt: user.lastActiveAt ?? null,
      hasActiveSession,
      isOnline,
      quizCount: userQuizzes.length,
      attemptCount: userAttempts.length,
      averageAccuracy,
      highestScore,
      roomsHosted,
      roomsJoined,
    };
  }

  public getHostOverview(): HostOverview {
    this.cleanupExpired();
    const users = this.db.users
      .map((u) => this.buildHostUserSummary(u))
      .sort((a, b) => {
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        if (a.hasActiveSession !== b.hasActiveSession) return a.hasActiveSession ? -1 : 1;
        const aTime = a.lastActiveAt ? new Date(a.lastActiveAt).getTime() : 0;
        const bTime = b.lastActiveAt ? new Date(b.lastActiveAt).getTime() : 0;
        return bTime - aTime;
      });

    const rooms: HostRoomSummary[] = [...this.db.rooms]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 100)
      .map((r) => ({
        id: r.id,
        code: r.code,
        quizTitle: r.quizTitle,
        quizTopic: r.quizTopic,
        hostName: r.hostName,
        hostUserId: r.hostUserId,
        mode: r.config.mode,
        teamMode: r.config.teamMode,
        status: r.status,
        participantCount: r.participants.length,
        joinedCount: r.participants.filter((p) => p.joinedAt !== null).length,
        totalQuestions: r.questions.length,
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
      }));

    const activeRooms = this.db.rooms.filter(
      (r) => r.status === 'waiting' || r.status === 'active' || r.status === 'paused' || r.status === 'revealing'
    ).length;

    return {
      stats: {
        totalUsers: users.length,
        loggedInUsers: users.filter((u) => u.hasActiveSession).length,
        onlineNow: users.filter((u) => u.isOnline).length,
        totalQuizzes: this.db.quizzes.length,
        totalAttempts: this.db.attempts.length,
        totalRooms: this.db.rooms.length,
        activeRooms,
        totalEvents: this.db.activityLogs.length,
      },
      users,
      recentActivity: this.db.activityLogs.slice(0, 150),
      rooms,
      generatedAt: new Date().toISOString(),
    };
  }

  public getHostUserDetail(userId: string): HostUserDetail | null {
    const user = this.db.users.find((u) => u.id === userId);
    if (!user) return null;

    const summary = this.buildHostUserSummary(user);
    const quizzes = this.db.quizzes
      .filter((q) => q.ownerId === userId)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    const attempts = this.db.attempts
      .filter((a) => a.userId === userId)
      .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());

    const rooms = this.db.rooms
      .filter(
        (r) =>
          r.hostUserId === userId ||
          r.participants.some((p) => p.userId === userId)
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((r) => {
        const sortedParticipants = [...r.participants].sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          if (b.correctCount !== a.correctCount) return b.correctCount - a.correctCount;
          return a.totalTimeMs - b.totalTimeMs;
        });
        const pIdx = sortedParticipants.findIndex((p) => p.userId === userId);
        const p = pIdx >= 0 ? sortedParticipants[pIdx] : null;
        return {
          roomId: r.id,
          code: r.code,
          quizTitle: r.quizTitle,
          quizTopic: r.quizTopic,
          mode: r.config.mode,
          teamMode: r.config.teamMode,
          status: r.status,
          role: (r.hostUserId === userId ? 'host' : 'participant') as 'host' | 'participant',
          score: p ? p.score : null,
          rank: p ? pIdx + 1 : null,
          participantCount: r.participants.length,
          createdAt: r.createdAt,
        };
      });

    const activity = this.db.activityLogs.filter((e) => e.userId === userId).slice(0, 200);

    return {
      user: summary,
      quizzes,
      attempts,
      rooms,
      activity,
    };
  }

  public getUserBySessionToken(rawToken: string | undefined): StoredUser | null {
    if (!rawToken) return null;
    const tokenHash = hashToken(rawToken);
    const now = Date.now();
    const session = this.db.sessions.find(
      (s) => s.tokenHash === tokenHash && new Date(s.expiresAt).getTime() > now
    );
    if (!session) return null;
    return this.db.users.find((u) => u.id === session.userId) ?? null;
  }

  public createSession(userId: string): string {
    const rawToken = generateToken();
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 30); // 30 days
    this.db.sessions.push({
      tokenHash,
      userId,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
    });
    this.saveSoon();
    return rawToken;
  }

  public revokeSession(rawToken: string | undefined): void {
    if (!rawToken) return;
    const tokenHash = hashToken(rawToken);
    this.db.sessions = this.db.sessions.filter((s) => s.tokenHash !== tokenHash);
    this.saveSoon();
  }

  public computeAnalytics(userId: string): AnalyticsOverview {
    const quizzes = this.db.quizzes.filter((q) => q.ownerId === userId);
    const attempts = this.db.attempts
      .filter((a) => a.userId === userId)
      .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());

    const totalAttempts = attempts.length;
    const practiceAttempts = attempts.filter((a) => a.mode === 'practice').length;
    const multiplayerAttempts = totalAttempts - practiceAttempts;

    const averageAccuracy =
      totalAttempts > 0
        ? Math.round(
            attempts.reduce((sum, a) => sum + a.accuracy, 0) / totalAttempts
          )
        : 0;

    const highestScore =
      totalAttempts > 0 ? Math.max(...attempts.map((a) => a.score)) : 0;

    const bestAccuracy =
      totalAttempts > 0 ? Math.max(...attempts.map((a) => a.accuracy)) : 0;

    const totalQuestionsAnswered = attempts.reduce(
      (sum, a) => sum + a.correctCount + a.incorrectCount,
      0
    );

    // Streak calculation (consecutive days with >= 1 attempt)
    const daySet = new Set(
      attempts.map((a) => new Date(a.completedAt).toISOString().slice(0, 10))
    );
    let currentStreakDays = 0;
    const today = new Date();
    for (let i = 0; i < 365; i++) {
      const d = new Date(today.getTime() - i * 86400000);
      const key = d.toISOString().slice(0, 10);
      if (daySet.has(key)) {
        currentStreakDays++;
      } else if (i === 0) {
        // Allow streak to continue if user played yesterday but not yet today
        continue;
      } else {
        break;
      }
    }

    // Score history (chronological, up to last 14 attempts)
    const scoreHistory = [...attempts]
      .slice(0, 14)
      .reverse()
      .map((a, idx) => ({
        id: a.id,
        date: new Date(a.completedAt).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
        }),
        label: `#${idx + 1}`,
        quizTitle: a.quizTitle,
        accuracy: a.accuracy,
        score: a.score,
        mode: a.mode,
      }));

    // Topic breakdown aggregated across all attempts
    const topicMap = new Map<
      string,
      { topic: string; correct: number; total: number; attempts: number }
    >();
    for (const attempt of attempts) {
      const seenTopics = new Set<string>();
      for (const ans of attempt.answers) {
        const key = (ans.topicTag || attempt.topic || 'General').trim();
        const existing = topicMap.get(key) ?? {
          topic: key,
          correct: 0,
          total: 0,
          attempts: 0,
        };
        existing.total += 1;
        if (ans.isCorrect) existing.correct += 1;
        if (!seenTopics.has(key)) {
          existing.attempts += 1;
          seenTopics.add(key);
        }
        topicMap.set(key, existing);
      }
    }

    const topicStats = Array.from(topicMap.values())
      .map((t) => ({
        ...t,
        accuracy: t.total > 0 ? Math.round((t.correct / t.total) * 100) : 0,
      }))
      .sort((a, b) => b.accuracy - a.accuracy);

    const recentAttempts = attempts.slice(0, 10).map((a) => ({
      id: a.id,
      quizId: a.quizId,
      quizTitle: a.quizTitle,
      topic: a.topic,
      mode: a.mode,
      score: a.score,
      maxScore: a.maxScore,
      accuracy: a.accuracy,
      correctCount: a.correctCount,
      totalQuestions: a.totalQuestions,
      timeTakenSeconds: a.timeTakenSeconds,
      completedAt: a.completedAt,
    }));

    const hostedRooms = this.db.rooms.filter((r) => r.hostUserId === userId).length;
    const perfectCount = attempts.filter((a) => a.accuracy === 100 && a.totalQuestions >= 3).length;

    const achievements = [
      {
        id: 'first_quiz',
        title: 'Quiz Creator',
        description: 'Save your first private quiz to your library.',
        unlocked: quizzes.length >= 1,
        progressLabel: `${Math.min(quizzes.length, 1)} / 1`,
      },
      {
        id: 'first_attempt',
        title: 'First Practice',
        description: 'Complete an individual or multiplayer quiz attempt.',
        unlocked: totalAttempts >= 1,
        progressLabel: `${Math.min(totalAttempts, 1)} / 1`,
      },
      {
        id: 'sharpshooter',
        title: 'Perfect Score',
        description: 'Achieve 100% accuracy on a quiz with 3+ questions.',
        unlocked: perfectCount >= 1,
        progressLabel: perfectCount >= 1 ? 'Unlocked' : '0 / 1',
      },
      {
        id: 'consistent',
        title: 'Dedicated Learner',
        description: 'Complete 5 quiz attempts across any mode.',
        unlocked: totalAttempts >= 5,
        progressLabel: `${Math.min(totalAttempts, 5)} / 5`,
      },
      {
        id: 'arena_host',
        title: 'Arena Host',
        description: 'Create your first multiplayer competition room.',
        unlocked: hostedRooms >= 1,
        progressLabel: `${Math.min(hostedRooms, 1)} / 1`,
      },
      {
        id: 'library_builder',
        title: 'Library Builder',
        description: 'Create 5 private quizzes in your personal library.',
        unlocked: quizzes.length >= 5,
        progressLabel: `${Math.min(quizzes.length, 5)} / 5`,
      },
    ];

    return {
      totalQuizzesCreated: quizzes.length,
      totalAttempts,
      practiceAttempts,
      multiplayerAttempts,
      averageAccuracy,
      highestScore,
      bestAccuracy,
      totalQuestionsAnswered,
      currentStreakDays,
      scoreHistory,
      topicStats,
      recentAttempts,
      achievements,
    };
  }

  public recordMultiplayerAttemptForUser(
    room: StoredRoom,
    participant: StoredRoomParticipant
  ): void {
    if (!participant.userId) return;
    // Prevent duplicate recording for same room & user
    const existing = this.db.attempts.find(
      (a) => a.userId === participant.userId && a.roomCode === room.code
    );
    if (existing) return;

    const answersMap = new Map(
      room.answers
        .filter((a) => a.participantId === participant.id)
        .map((a) => [a.questionId, a])
    );

    const details = room.questions.map((q) => {
      const a = answersMap.get(q.id);
      return {
        questionId: q.id,
        prompt: q.prompt,
        type: q.type,
        options: q.options,
        selectedAnswer: a?.selectedAnswer ?? '',
        correctAnswer: q.correctAnswer,
        isCorrect: a?.isCorrect ?? false,
        explanation: q.explanation,
        topicTag: q.topicTag || room.quizTopic,
      };
    });

    const correctCount = details.filter((d) => d.isCorrect).length;
    const unansweredCount = details.filter((d) => !d.selectedAnswer).length;
    const incorrectCount = details.length - correctCount - unansweredCount;
    const accuracy =
      details.length > 0 ? Math.round((correctCount / details.length) * 100) : 0;

    const topicMap = new Map<string, { correct: number; total: number }>();
    for (const d of details) {
      const key = d.topicTag || room.quizTopic;
      const cur = topicMap.get(key) ?? { correct: 0, total: 0 };
      cur.total += 1;
      if (d.isCorrect) cur.correct += 1;
      topicMap.set(key, cur);
    }

    const mode: QuizAttempt['mode'] = room.config.teamMode
      ? 'multiplayer_team'
      : room.config.mode === 'live'
      ? 'multiplayer_live'
      : 'multiplayer_independent';

    const maxScore =
      room.questions.length *
      (room.config.pointsPerCorrect +
        (room.config.speedBonusEnabled ? room.config.maxSpeedBonus : 0));

    this.db.attempts.push({
      id: crypto.randomUUID(),
      userId: participant.userId,
      quizId: room.sourceQuizId ?? `room:${room.id}`,
      quizTitle: room.quizTitle,
      topic: room.quizTopic,
      difficulty: room.difficulty,
      mode,
      score: participant.score,
      maxScore,
      correctCount,
      incorrectCount,
      unansweredCount,
      totalQuestions: details.length,
      accuracy,
      timeTakenSeconds: Math.max(1, Math.round(participant.totalTimeMs / 1000)),
      roomCode: room.code,
      answers: details,
      topicBreakdown: Array.from(topicMap.entries()).map(([topic, v]) => ({
        topic,
        correct: v.correct,
        total: v.total,
        accuracy: v.total > 0 ? Math.round((v.correct / v.total) * 100) : 0,
      })),
      completedAt: new Date().toISOString(),
    });
    this.saveSoon();
  }
}

export const store = new DataStore();
export type { CompetitionMode };
