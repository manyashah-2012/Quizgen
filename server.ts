import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import type {
  CompetitionMode,
  ConcreteQuestionType,
  Difficulty,
  MultiplayerHistoryItem,
  QuestionType,
  Quiz,
  QuizAttempt,
  QuizQuestion,
  QuizSummary,
} from './src/shared/types';
import { generateQuizWithAI, regenerateSingleQuestion } from './server/ai';
import {
  buildRoomSnapshot,
  computeLeaderboards,
  multiplayerHub,
} from './server/multiplayer';
import {
  TEAM_COLOR_PALETTE,
  generateRoomCode,
  generateToken,
  hashPassword,
  hashToken,
  normalizeAnswer,
  normalizeName,
  pickAvatarColor,
  store,
  verifyPassword,
  type StoredRoom,
  type StoredRoomParticipant,
  type StoredUser,
} from './server/store';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// Upload handling with 10MB cap in memory
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    result[key] = val;
  }
  return result;
}

function setAuthCookie(res: Response, name: string, value: string, maxAgeSeconds: number): void {
  const flags = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    'SameSite=None',
    'Secure',
    'Partitioned',
  ];
  res.append('Set-Cookie', flags.join('; '));
}

function clearAuthCookie(res: Response, name: string): void {
  setAuthCookie(res, name, '', 0);
}

// CSRF Origin check for cookie-authenticated mutations
function verifySameOrigin(req: Request, res: Response, next: NextFunction): void {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
  if (!host) return next();
  try {
    const originHost = new URL(origin).host;
    if (originHost !== host && !req.headers['x-requested-with']) {
      res.status(403).json({ error: 'Cross-origin request blocked.' });
      return;
    }
  } catch {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  next();
}

app.use('/api', verifySameOrigin);

interface AuthedRequest extends Request {
  user?: StoredUser;
  sessionToken?: string;
}

function attachUser(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : undefined;
  const token = bearer || cookies['quizgen_session'];
  if (token) {
    const user = store.getUserBySessionToken(token);
    if (user) {
      user.lastActiveAt = new Date().toISOString();
      req.user = user;
      req.sessionToken = token;
    }
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  attachUser(req, res, () => {
    if (!req.user) {
      res.status(401).json({ error: 'Please sign in to continue.' });
      return;
    }
    next();
  });
}

function getParticipantTokenForRoom(req: Request, roomCode: string): string | null {
  const headerToken = req.headers['x-participant-token'];
  if (typeof headerToken === 'string' && headerToken.trim()) {
    return headerToken.trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[`quizgen_room_${roomCode.toUpperCase()}`] || null;
}

function validateQuestionsArray(raw: unknown): QuizQuestion[] {
  if (!Array.isArray(raw)) return [];
  const valid: QuizQuestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const prompt = typeof obj.prompt === 'string' ? obj.prompt.trim() : '';
    const correctAnswer =
      typeof obj.correctAnswer === 'string' ? obj.correctAnswer.trim() : '';
    if (!prompt || !correctAnswer) continue;
    const qType: ConcreteQuestionType =
      obj.type === 'true_false'
        ? 'true_false'
        : obj.type === 'fill_blank'
        ? 'fill_blank'
        : 'mcq';
    let options: string[] = [];
    if (qType === 'true_false') {
      options = ['True', 'False'];
    } else if (qType === 'mcq') {
      options = Array.isArray(obj.options)
        ? obj.options
            .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
            .map((o) => o.trim())
        : [];
      if (options.length < 2) continue;
    }
    const diff =
      obj.difficulty === 'Easy' || obj.difficulty === 'Medium' || obj.difficulty === 'Hard'
        ? obj.difficulty
        : 'Medium';
    valid.push({
      id: typeof obj.id === 'string' && obj.id ? obj.id : crypto.randomUUID(),
      type: qType,
      prompt,
      options,
      correctAnswer,
      explanation: typeof obj.explanation === 'string' ? obj.explanation.trim() : '',
      topicTag:
        typeof obj.topicTag === 'string' && obj.topicTag.trim()
          ? obj.topicTag.trim()
          : 'General',
      difficulty: diff,
    });
  }
  return valid;
}

// ---------- HEALTH ----------
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

// ---------- AUTH ----------
app.get('/api/auth/me', attachUser, (req: AuthedRequest, res) => {
  if (!req.user) {
    res.json({ user: null });
    return;
  }
  res.json({ user: store.sanitizeUser(req.user) });
});

app.post('/api/auth/register', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const displayName =
    typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (displayName.length < 2) {
    res.status(400).json({ error: 'Display name must be at least 2 characters.' });
    return;
  }
  if (store.db.users.some((u) => u.email === email)) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const user: StoredUser = {
    id: crypto.randomUUID(),
    email,
    displayName: displayName.slice(0, 60),
    bio: '',
    avatarColor: pickAvatarColor(email),
    passwordHash: hashPassword(password),
    preferences: {
      defaultDifficulty: 'Medium',
      defaultQuestionCount: 10,
      defaultTimerSeconds: 30,
      showExplanations: true,
      randomizeOrder: false,
      soundEffects: true,
    },
    createdAt: nowIso,
    lastLoginAt: nowIso,
    lastActiveAt: nowIso,
  };

  store.db.users.push(user);
  const token = store.createSession(user.id);
  store.logActivity({
    user,
    type: 'register',
    summary: `Registered a new account (${user.email})`,
  });
  store.flushSync();

  setAuthCookie(res, 'quizgen_session', token, 60 * 60 * 24 * 30);
  res.status(201).json({ user: store.sanitizeUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  const user = store.db.users.find((u) => u.email === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const nowIso = new Date().toISOString();
  user.lastLoginAt = nowIso;
  user.lastActiveAt = nowIso;
  const token = store.createSession(user.id);
  store.logActivity({
    user,
    type: 'login',
    summary: `Signed in to QuizGen`,
  });
  setAuthCookie(res, 'quizgen_session', token, 60 * 60 * 24 * 30);
  res.json({ user: store.sanitizeUser(user) });
});

app.post('/api/auth/logout', attachUser, (req: AuthedRequest, res) => {
  if (req.user) {
    store.logActivity({
      user: req.user,
      type: 'logout',
      summary: `Signed out of QuizGen`,
    });
  }
  store.revokeSession(req.sessionToken);
  clearAuthCookie(res, 'quizgen_session');
  res.json({ ok: true });
});

app.patch('/api/settings/profile', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  if (typeof req.body?.displayName === 'string' && req.body.displayName.trim().length >= 2) {
    user.displayName = req.body.displayName.trim().slice(0, 60);
  }
  if (typeof req.body?.bio === 'string') {
    user.bio = req.body.bio.trim().slice(0, 240);
  }
  if (typeof req.body?.avatarColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.avatarColor)) {
    user.avatarColor = req.body.avatarColor;
  }
  if (req.body?.preferences && typeof req.body.preferences === 'object') {
    const p = req.body.preferences as Record<string, unknown>;
    if (['Easy', 'Medium', 'Hard', 'Mixed'].includes(String(p.defaultDifficulty))) {
      user.preferences.defaultDifficulty = p.defaultDifficulty as Difficulty;
    }
    if (typeof p.defaultQuestionCount === 'number') {
      user.preferences.defaultQuestionCount = Math.max(1, Math.min(30, Math.round(p.defaultQuestionCount)));
    }
    if (typeof p.defaultTimerSeconds === 'number') {
      user.preferences.defaultTimerSeconds = Math.max(0, Math.min(300, Math.round(p.defaultTimerSeconds)));
    }
    if (typeof p.showExplanations === 'boolean') {
      user.preferences.showExplanations = p.showExplanations;
    }
    if (typeof p.randomizeOrder === 'boolean') {
      user.preferences.randomizeOrder = p.randomizeOrder;
    }
    if (typeof p.soundEffects === 'boolean') {
      user.preferences.soundEffects = p.soundEffects;
    }
  }
  store.saveSoon();
  res.json({ user: store.sanitizeUser(user) });
});

app.post('/api/settings/password', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!verifyPassword(currentPassword, user.passwordHash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }
  if (newPassword.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }
  user.passwordHash = hashPassword(newPassword);
  store.saveSoon();
  res.json({ ok: true });
});

app.get('/api/settings/export', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const exportPayload = {
    exportedAt: new Date().toISOString(),
    profile: store.sanitizeUser(req.user!),
    quizzes: store.db.quizzes.filter((q) => q.ownerId === userId),
    attempts: store.db.attempts.filter((a) => a.userId === userId),
  };
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', 'attachment; filename="quizgen-data-export.json"');
  res.send(JSON.stringify(exportPayload, null, 2));
});

// ---------- AI QUIZ GENERATION ----------
app.post(
  '/api/ai/generate-quiz',
  requireAuth,
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(400).json({ error: 'File is too large. Maximum allowed size is 10 MB.' });
          return;
        }
        res.status(400).json({ error: err.message || 'File upload failed.' });
        return;
      }
      next();
    });
  },
  async (req: AuthedRequest, res) => {
    try {
      const mode = req.body?.mode === 'material' ? 'material' : 'topic';
      const topic = typeof req.body?.topic === 'string' ? req.body.topic : '';
      const pastedText = typeof req.body?.pastedText === 'string' ? req.body.pastedText : '';
      const questionCount = Number(req.body?.questionCount) || 10;
      const difficulty: Difficulty = ['Easy', 'Medium', 'Hard', 'Mixed'].includes(
        String(req.body?.difficulty)
      )
        ? (req.body.difficulty as Difficulty)
        : 'Medium';
      const questionType: QuestionType = [
        'mcq',
        'true_false',
        'fill_blank',
        'mixed',
      ].includes(String(req.body?.questionType))
        ? (req.body.questionType as QuestionType)
        : 'mcq';
      const includeExplanations =
        req.body?.includeExplanations === 'false' ||
        req.body?.includeExplanations === false
          ? false
          : true;

      const result = await generateQuizWithAI({
        mode,
        topic,
        pastedText,
        file: req.file,
        questionCount,
        difficulty,
        questionType,
        includeExplanations,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI generation failed. Please try again.';
      console.error('AI generation error:', err);
      res.status(500).json({ error: message });
    }
  }
);

app.post('/api/ai/regenerate-question', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : 'General Knowledge';
    const difficulty: Difficulty = ['Easy', 'Medium', 'Hard', 'Mixed'].includes(
      String(req.body?.difficulty)
    )
      ? (req.body.difficulty as Difficulty)
      : 'Medium';
    const type: ConcreteQuestionType =
      req.body?.type === 'true_false'
        ? 'true_false'
        : req.body?.type === 'fill_blank'
        ? 'fill_blank'
        : 'mcq';
    const existingPrompts = Array.isArray(req.body?.existingPrompts)
      ? req.body.existingPrompts.filter((p: unknown): p is string => typeof p === 'string')
      : [];

    const question = await regenerateSingleQuestion({
      topic,
      difficulty,
      type,
      existingPrompts,
    });
    res.json({ question });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not regenerate question.';
    res.status(500).json({ error: message });
  }
});

// ---------- PRIVATE QUIZZES CRUD (strictly owner-scoped) ----------
app.get('/api/quizzes', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const userQuizzes = store.db.quizzes
    .filter((q) => q.ownerId === userId)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  const summaries: QuizSummary[] = userQuizzes.map((q) => {
    const qAttempts = store.db.attempts.filter(
      (a) => a.userId === userId && a.quizId === q.id
    );
    const bestAccuracy =
      qAttempts.length > 0 ? Math.max(...qAttempts.map((a) => a.accuracy)) : null;
    return {
      id: q.id,
      title: q.title,
      topic: q.topic,
      description: q.description,
      sourceType: q.sourceType,
      difficulty: q.difficulty,
      questionType: q.questionType,
      questionCount: q.questions.length,
      timerSeconds: q.timerSeconds,
      showExplanations: q.showExplanations,
      randomizeOrder: q.randomizeOrder,
      createdAt: q.createdAt,
      updatedAt: q.updatedAt,
      attemptCount: qAttempts.length,
      bestAccuracy,
    };
  });

  res.json({ quizzes: summaries });
});

app.get('/api/quizzes/:id', requireAuth, (req: AuthedRequest, res) => {
  const quiz = store.db.quizzes.find(
    (q) => q.id === req.params.id && q.ownerId === req.user!.id
  );
  if (!quiz) {
    res.status(404).json({ error: 'Quiz not found in your private library.' });
    return;
  }
  res.json({ quiz });
});

app.post('/api/quizzes', requireAuth, (req: AuthedRequest, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim() : '';
  const questions = validateQuestionsArray(req.body?.questions);

  if (!title) {
    res.status(400).json({ error: 'Please provide a quiz title.' });
    return;
  }
  if (!topic) {
    res.status(400).json({ error: 'Please provide a quiz topic.' });
    return;
  }
  if (questions.length === 0) {
    res.status(400).json({ error: 'Add at least one valid question before saving.' });
    return;
  }

  const now = new Date().toISOString();
  const quiz: Quiz = {
    id: crypto.randomUUID(),
    ownerId: req.user!.id,
    title: title.slice(0, 120),
    topic: topic.slice(0, 80),
    description: typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 300) : '',
    sourceType: ['topic', 'material', 'manual'].includes(String(req.body?.sourceType))
      ? req.body.sourceType
      : 'manual',
    sourceSummary: typeof req.body?.sourceSummary === 'string' ? req.body.sourceSummary.slice(0, 300) : undefined,
    difficulty: ['Easy', 'Medium', 'Hard', 'Mixed'].includes(String(req.body?.difficulty))
      ? req.body.difficulty
      : 'Medium',
    questionType: ['mcq', 'true_false', 'fill_blank', 'mixed'].includes(String(req.body?.questionType))
      ? req.body.questionType
      : 'mcq',
    timerSeconds: Math.max(0, Math.min(3600, Number(req.body?.timerSeconds) || 0)),
    showExplanations: req.body?.showExplanations !== false,
    randomizeOrder: Boolean(req.body?.randomizeOrder),
    questions,
    createdAt: now,
    updatedAt: now,
  };

  store.db.quizzes.push(quiz);
  store.logActivity({
    user: req.user!,
    type: 'quiz_created',
    summary: `Created quiz "${quiz.title}" (${quiz.questions.length} questions, ${quiz.sourceType})`,
    metadata: { quizId: quiz.id, topic: quiz.topic, questionCount: quiz.questions.length },
  });
  store.flushSync();
  res.status(201).json({ quiz });
});

app.put('/api/quizzes/:id', requireAuth, (req: AuthedRequest, res) => {
  const quiz = store.db.quizzes.find(
    (q) => q.id === req.params.id && q.ownerId === req.user!.id
  );
  if (!quiz) {
    res.status(404).json({ error: 'Quiz not found in your private library.' });
    return;
  }

  const questions = validateQuestionsArray(req.body?.questions);
  if (questions.length === 0) {
    res.status(400).json({ error: 'Quiz must have at least one valid question.' });
    return;
  }

  if (typeof req.body?.title === 'string' && req.body.title.trim()) {
    quiz.title = req.body.title.trim().slice(0, 120);
  }
  if (typeof req.body?.topic === 'string' && req.body.topic.trim()) {
    quiz.topic = req.body.topic.trim().slice(0, 80);
  }
  if (typeof req.body?.description === 'string') {
    quiz.description = req.body.description.trim().slice(0, 300);
  }
  if (['Easy', 'Medium', 'Hard', 'Mixed'].includes(String(req.body?.difficulty))) {
    quiz.difficulty = req.body.difficulty;
  }
  if (['mcq', 'true_false', 'fill_blank', 'mixed'].includes(String(req.body?.questionType))) {
    quiz.questionType = req.body.questionType;
  }
  if (typeof req.body?.timerSeconds === 'number') {
    quiz.timerSeconds = Math.max(0, Math.min(3600, Math.round(req.body.timerSeconds)));
  }
  if (typeof req.body?.showExplanations === 'boolean') {
    quiz.showExplanations = req.body.showExplanations;
  }
  if (typeof req.body?.randomizeOrder === 'boolean') {
    quiz.randomizeOrder = req.body.randomizeOrder;
  }

  quiz.questions = questions;
  quiz.updatedAt = new Date().toISOString();
  store.logActivity({
    user: req.user!,
    type: 'quiz_updated',
    summary: `Updated quiz "${quiz.title}" (${quiz.questions.length} questions)`,
    metadata: { quizId: quiz.id },
  });
  store.flushSync();
  res.json({ quiz });
});

app.post('/api/quizzes/:id/duplicate', requireAuth, (req: AuthedRequest, res) => {
  const source = store.db.quizzes.find(
    (q) => q.id === req.params.id && q.ownerId === req.user!.id
  );
  if (!source) {
    res.status(404).json({ error: 'Quiz not found in your private library.' });
    return;
  }
  const now = new Date().toISOString();
  const copy: Quiz = {
    ...source,
    id: crypto.randomUUID(),
    title: `${source.title} (Copy)`.slice(0, 120),
    questions: source.questions.map((q) => ({ ...q, id: crypto.randomUUID() })),
    createdAt: now,
    updatedAt: now,
  };
  store.db.quizzes.push(copy);
  store.logActivity({
    user: req.user!,
    type: 'quiz_duplicated',
    summary: `Duplicated quiz "${source.title}"`,
    metadata: { quizId: copy.id },
  });
  store.flushSync();
  res.status(201).json({ quiz: copy });
});

app.delete('/api/quizzes/:id', requireAuth, (req: AuthedRequest, res) => {
  const idx = store.db.quizzes.findIndex(
    (q) => q.id === req.params.id && q.ownerId === req.user!.id
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Quiz not found in your private library.' });
    return;
  }
  const removed = store.db.quizzes[idx];
  store.db.quizzes.splice(idx, 1);
  store.logActivity({
    user: req.user!,
    type: 'quiz_deleted',
    summary: `Deleted quiz "${removed.title}"`,
    metadata: { quizId: removed.id },
  });
  store.flushSync();
  res.json({ ok: true });
});

// ---------- PRACTICE ATTEMPTS & ANALYTICS ----------
app.post('/api/attempts', requireAuth, (req: AuthedRequest, res) => {
  const quizId = typeof req.body?.quizId === 'string' ? req.body.quizId : '';
  const quiz = store.db.quizzes.find(
    (q) => q.id === quizId && q.ownerId === req.user!.id
  );
  if (!quiz) {
    res.status(404).json({ error: 'Quiz not found.' });
    return;
  }

  const submittedMap =
    req.body?.answers && typeof req.body.answers === 'object'
      ? (req.body.answers as Record<string, string>)
      : {};
  const timeTakenSeconds = Math.max(
    1,
    Math.min(86400, Math.round(Number(req.body?.timeTakenSeconds) || 1))
  );

  // Server-side grading
  const details = quiz.questions.map((q) => {
    const rawAns = submittedMap[q.id];
    const selectedAnswer = typeof rawAns === 'string' ? rawAns.trim() : '';
    const isCorrect =
      selectedAnswer.length > 0 &&
      normalizeAnswer(selectedAnswer) === normalizeAnswer(q.correctAnswer);
    return {
      questionId: q.id,
      prompt: q.prompt,
      type: q.type,
      options: q.options,
      selectedAnswer,
      correctAnswer: q.correctAnswer,
      isCorrect,
      explanation: q.explanation,
      topicTag: q.topicTag || quiz.topic,
    };
  });

  const correctCount = details.filter((d) => d.isCorrect).length;
  const unansweredCount = details.filter((d) => !d.selectedAnswer).length;
  const incorrectCount = details.length - correctCount - unansweredCount;
  const accuracy =
    details.length > 0 ? Math.round((correctCount / details.length) * 100) : 0;

  const topicMap = new Map<string, { correct: number; total: number }>();
  for (const d of details) {
    const key = d.topicTag || quiz.topic;
    const cur = topicMap.get(key) ?? { correct: 0, total: 0 };
    cur.total += 1;
    if (d.isCorrect) cur.correct += 1;
    topicMap.set(key, cur);
  }

  const attempt: QuizAttempt = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    quizId: quiz.id,
    quizTitle: quiz.title,
    topic: quiz.topic,
    difficulty: quiz.difficulty,
    mode: 'practice',
    score: correctCount * 10,
    maxScore: details.length * 10,
    correctCount,
    incorrectCount,
    unansweredCount,
    totalQuestions: details.length,
    accuracy,
    timeTakenSeconds,
    answers: details,
    topicBreakdown: Array.from(topicMap.entries()).map(([topic, v]) => ({
      topic,
      correct: v.correct,
      total: v.total,
      accuracy: v.total > 0 ? Math.round((v.correct / v.total) * 100) : 0,
    })),
    completedAt: new Date().toISOString(),
  };

  store.db.attempts.push(attempt);
  store.logActivity({
    user: req.user!,
    type: 'attempt_completed',
    summary: `Completed "${quiz.title}" — ${accuracy}% accuracy (${attempt.score}/${attempt.maxScore} pts)`,
    metadata: { quizId: quiz.id, attemptId: attempt.id, accuracy, score: attempt.score },
  });
  store.flushSync();
  res.status(201).json({ attempt });
});

app.get('/api/attempts', requireAuth, (req: AuthedRequest, res) => {
  const attempts = store.db.attempts
    .filter((a) => a.userId === req.user!.id)
    .sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());
  res.json({ attempts });
});

app.get('/api/attempts/:id', requireAuth, (req: AuthedRequest, res) => {
  const attempt = store.db.attempts.find(
    (a) => a.id === req.params.id && a.userId === req.user!.id
  );
  if (!attempt) {
    res.status(404).json({ error: 'Attempt not found.' });
    return;
  }
  res.json({ attempt });
});

app.get('/api/analytics', requireAuth, (req: AuthedRequest, res) => {
  res.json(store.computeAnalytics(req.user!.id));
});

// ---------- MULTIPLAYER ARENA REST ROUTES ----------
function getRoomByCode(code: string): StoredRoom | null {
  return store.db.rooms.find((r) => r.code === code.toUpperCase()) ?? null;
}

function assertHost(req: AuthedRequest, res: Response, room: StoredRoom | null): room is StoredRoom {
  if (!room) {
    res.status(404).json({ error: 'Multiplayer room not found.' });
    return false;
  }
  if (!req.user || room.hostUserId !== req.user.id) {
    res.status(403).json({ error: 'Only the room host can perform this action.' });
    return false;
  }
  return true;
}

app.get('/api/rooms/history', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const items: MultiplayerHistoryItem[] = store.db.rooms
    .filter(
      (r) =>
        r.hostUserId === userId ||
        r.participants.some((p) => p.userId === userId)
    )
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 20)
    .map((r) => {
      const { leaderboard } = computeLeaderboards(r);
      const myParticipant = r.participants.find((p) => p.userId === userId);
      const myEntry = myParticipant
        ? leaderboard.find((e) => e.participantId === myParticipant.id)
        : undefined;
      return {
        roomId: r.id,
        code: r.code,
        quizTitle: r.quizTitle,
        quizTopic: r.quizTopic,
        mode: r.config.mode,
        teamMode: r.config.teamMode,
        status: r.status,
        participantCount: r.participants.length,
        isHost: r.hostUserId === userId,
        myRank: myEntry ? myEntry.rank : null,
        myScore: myEntry ? myEntry.score : null,
        winnerName:
          r.status === 'finished' && leaderboard.length > 0
            ? leaderboard[0].displayName
            : null,
        createdAt: r.createdAt,
      };
    });

  res.json({ history: items });
});

app.post('/api/rooms', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  let quizTitle = '';
  let quizTopic = '';
  let difficulty: Difficulty = 'Medium';
  let questions: QuizQuestion[] = [];
  let sourceQuizId: string | null = null;

  if (typeof req.body?.quizId === 'string' && req.body.quizId.trim()) {
    const owned = store.db.quizzes.find(
      (q) => q.id === req.body.quizId && q.ownerId === user.id
    );
    if (!owned) {
      res.status(404).json({ error: 'Selected quiz was not found in your private library.' });
      return;
    }
    sourceQuizId = owned.id;
    quizTitle = owned.title;
    quizTopic = owned.topic;
    difficulty = owned.difficulty;
    const requestedCount = Number(req.body?.questionCount) || owned.questions.length;
    questions = owned.questions.slice(0, Math.max(1, requestedCount)).map((q) => ({ ...q }));
  } else {
    quizTitle = typeof req.body?.quizTitle === 'string' ? req.body.quizTitle.trim() : '';
    quizTopic = typeof req.body?.quizTopic === 'string' ? req.body.quizTopic.trim() : '';
    difficulty = ['Easy', 'Medium', 'Hard', 'Mixed'].includes(String(req.body?.difficulty))
      ? req.body.difficulty
      : 'Medium';
    questions = validateQuestionsArray(req.body?.questions);
  }

  if (!quizTitle || !quizTopic || questions.length === 0) {
    res.status(400).json({ error: 'Select a saved quiz or generate valid questions first.' });
    return;
  }

  const mode: CompetitionMode =
    req.body?.mode === 'independent' ? 'independent' : 'live';
  const teamMode = Boolean(req.body?.teamMode);
  const maxParticipants = Math.max(2, Math.min(100, Number(req.body?.maxParticipants) || 20));
  const timerSeconds = Math.max(0, Math.min(3600, Number(req.body?.timerSeconds ?? (mode === 'live' ? 20 : 300))));
  const pointsPerCorrect = Math.max(1, Math.min(1000, Number(req.body?.pointsPerCorrect) || 10));
  const speedBonusEnabled = req.body?.speedBonusEnabled !== false;
  const maxSpeedBonus = Math.max(0, Math.min(500, Number(req.body?.maxSpeedBonus ?? 5)));
  const allowReviewAfter = req.body?.allowReviewAfter !== false;
  const opensAt = typeof req.body?.opensAt === 'string' && req.body.opensAt ? req.body.opensAt : null;
  const closesAt = typeof req.body?.closesAt === 'string' && req.body.closesAt ? req.body.closesAt : null;

  const existingCodes = new Set(store.db.rooms.map((r) => r.code));
  const code = generateRoomCode(existingCodes);
  const now = new Date();
  const expiresAt = closesAt
    ? new Date(Math.max(now.getTime() + 3600000, new Date(closesAt).getTime() + 3600000))
    : new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const includeHostAsPlayer = Boolean(req.body?.includeHostAsPlayer);
  const approvedNames: string[] = Array.isArray(req.body?.approvedParticipants)
    ? req.body.approvedParticipants.filter(
        (n: unknown): n is string => typeof n === 'string' && n.trim().length > 0
      )
    : [];

  const participants: StoredRoomParticipant[] = [];
  const seenNames = new Set<string>();

  if (includeHostAsPlayer) {
    const nKey = normalizeName(user.displayName);
    seenNames.add(nKey);
    participants.push({
      id: crypto.randomUUID(),
      displayName: user.displayName,
      normalizedName: nKey,
      userId: user.id,
      tokenHash: null,
      status: 'ready',
      isReady: true,
      isHost: true,
      teamId: null,
      avatarColor: user.avatarColor,
      joinedAt: now.toISOString(),
      lastSeenAt: now.toISOString(),
      currentQuestionIndex: 0,
      independentStartedAt: null,
      independentSubmittedAt: null,
      score: 0,
      correctCount: 0,
      answeredCount: 0,
      totalTimeMs: 0,
    });
  }

  for (const rawName of approvedNames) {
    const clean = rawName.trim().slice(0, 40);
    const nKey = normalizeName(clean);
    if (!clean || seenNames.has(nKey)) continue;
    if (participants.length >= maxParticipants) break;
    seenNames.add(nKey);
    participants.push({
      id: crypto.randomUUID(),
      displayName: clean,
      normalizedName: nKey,
      userId: null,
      tokenHash: null,
      status: 'waiting',
      isReady: false,
      isHost: false,
      teamId: null,
      avatarColor: pickAvatarColor(clean),
      joinedAt: null,
      lastSeenAt: null,
      currentQuestionIndex: 0,
      independentStartedAt: null,
      independentSubmittedAt: null,
      score: 0,
      correctCount: 0,
      answeredCount: 0,
      totalTimeMs: 0,
    });
  }

  const room: StoredRoom = {
    id: crypto.randomUUID(),
    code,
    hostUserId: user.id,
    hostName: user.displayName,
    sourceQuizId,
    quizTitle,
    quizTopic,
    difficulty,
    questions,
    status: 'waiting',
    config: {
      mode,
      teamMode,
      maxParticipants,
      timerSeconds,
      pointsPerCorrect,
      speedBonusEnabled,
      maxSpeedBonus,
      allowReviewAfter,
      opensAt,
      closesAt,
    },
    currentQuestionIndex: -1,
    questionStartedAt: null,
    questionEndsAt: null,
    pausedRemainingMs: null,
    revealQuestionId: null,
    participants,
    teams: teamMode
      ? [
          { id: crypto.randomUUID(), name: 'Team Teal', color: TEAM_COLOR_PALETTE[0] },
          { id: crypto.randomUUID(), name: 'Team Cyan', color: TEAM_COLOR_PALETTE[1] },
        ]
      : [],
    answers: [],
    events: [
      {
        id: crypto.randomUUID(),
        type: 'room_created',
        message: `${user.displayName} created the room.`,
        createdAt: now.toISOString(),
      },
    ],
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };

  if (teamMode && participants.length > 0) {
    multiplayerHub.autoDistributeTeams(room);
  }

  store.db.rooms.push(room);
  store.logActivity({
    user,
    type: 'room_created',
    summary: `Created multiplayer room ${room.code} for "${room.quizTitle}" (${room.config.mode}${room.config.teamMode ? ', team mode' : ''})`,
    metadata: { roomCode: room.code, mode: room.config.mode },
  });
  store.flushSync();

  res.status(201).json({
    snapshot: buildRoomSnapshot(room, { userId: user.id }),
  });
});

app.get('/api/rooms/:code', attachUser, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) {
    res.status(404).json({ error: 'Room not found. Check the code and try again.' });
    return;
  }
  if (
    room.status !== 'finished' &&
    room.status !== 'expired' &&
    new Date(room.expiresAt).getTime() <= Date.now()
  ) {
    room.status = 'expired';
    store.saveSoon();
  }
  const participantToken = getParticipantTokenForRoom(req, room.code);
  res.json({
    snapshot: buildRoomSnapshot(room, {
      userId: req.user?.id ?? null,
      participantToken,
    }),
  });
});

// Guest / signed-in participant joins via approved name
app.post('/api/rooms/:code/join', attachUser, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) {
    res.status(404).json({ error: 'Invalid room code. Room not found.' });
    return;
  }
  if (room.status === 'expired' || new Date(room.expiresAt).getTime() <= Date.now()) {
    room.status = 'expired';
    store.saveSoon();
    res.status(410).json({ error: 'This room has expired.' });
    return;
  }
  if (room.status === 'finished') {
    res.status(409).json({ error: 'This competition has already ended.' });
    return;
  }

  const rawName = typeof req.body?.displayName === 'string' ? req.body.displayName.trim() : '';
  if (!rawName) {
    res.status(400).json({ error: 'Please select or enter your assigned display name.' });
    return;
  }
  const norm = normalizeName(rawName);
  const entry = room.participants.find((p) => p.normalizedName === norm);
  if (!entry) {
    res.status(403).json({
      error:
        'Your name is not on the host’s approved participant list for this room. Contact the host to be added.',
    });
    return;
  }

  const existingToken = getParticipantTokenForRoom(req, room.code);
  const isReturningSelf =
    (existingToken && entry.tokenHash && hashToken(existingToken) === entry.tokenHash) ||
    (req.user && entry.userId === req.user.id);

  if (entry.tokenHash && !isReturningSelf) {
    res.status(409).json({
      error: `"${entry.displayName}" has already joined this room. Duplicate names are not allowed.`,
    });
    return;
  }

  const rawToken = isReturningSelf && existingToken ? existingToken : generateToken();
  entry.tokenHash = hashToken(rawToken);
  if (req.user && !entry.userId) {
    entry.userId = req.user.id;
  }
  entry.joinedAt = entry.joinedAt || new Date().toISOString();
  entry.lastSeenAt = new Date().toISOString();
  entry.status = entry.independentSubmittedAt
    ? 'finished'
    : entry.isReady
    ? 'ready'
    : 'joined';

  setAuthCookie(res, `quizgen_room_${room.code}`, rawToken, 60 * 60 * 24);
  store.logActivity({
    user: req.user ?? null,
    userName: entry.displayName,
    userEmail: req.user?.email ?? null,
    type: 'room_joined',
    summary: `Joined multiplayer room ${room.code} ("${room.quizTitle}")`,
    metadata: { roomCode: room.code },
  });
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);

  res.json({
    participantToken: rawToken,
    snapshot: buildRoomSnapshot(room, {
      userId: req.user?.id ?? null,
      participantToken: rawToken,
    }),
  });
});

app.post('/api/rooms/:code/ready', attachUser, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }
  const token = getParticipantTokenForRoom(req, room.code);
  let participant: StoredRoomParticipant | undefined;
  if (token) {
    const tHash = hashToken(token);
    participant = room.participants.find((p) => p.tokenHash === tHash);
  }
  if (!participant && req.user) {
    participant = room.participants.find((p) => p.userId === req.user!.id);
  }
  if (!participant) {
    res.status(403).json({ error: 'Join the room first to update your readiness.' });
    return;
  }
  participant.isReady = Boolean(req.body?.isReady);
  participant.status = participant.isReady ? 'ready' : 'joined';
  participant.lastSeenAt = new Date().toISOString();
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({
    snapshot: buildRoomSnapshot(room, {
      userId: req.user?.id ?? null,
      participantToken: token,
    }),
  });
});

// Host participant list management
app.post('/api/rooms/:code/participants', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  if (room.status === 'finished' || room.status === 'expired') {
    res.status(409).json({ error: 'Cannot add participants after the room has ended.' });
    return;
  }

  const namesInput: string[] = Array.isArray(req.body?.names)
    ? req.body.names
    : typeof req.body?.displayName === 'string'
    ? [req.body.displayName]
    : [];

  const added: string[] = [];
  for (const raw of namesInput) {
    if (typeof raw !== 'string') continue;
    const clean = raw.trim().slice(0, 40);
    if (!clean) continue;
    if (room.participants.length >= room.config.maxParticipants) {
      res.status(409).json({
        error: `Room is full (limit: ${room.config.maxParticipants} participants).`,
      });
      return;
    }
    const norm = normalizeName(clean);
    if (room.participants.some((p) => p.normalizedName === norm)) {
      if (namesInput.length === 1) {
        res.status(409).json({ error: `"${clean}" is already on the participant list.` });
        return;
      }
      continue;
    }
    const newP: StoredRoomParticipant = {
      id: crypto.randomUUID(),
      displayName: clean,
      normalizedName: norm,
      userId: null,
      tokenHash: null,
      status: 'waiting',
      isReady: false,
      isHost: false,
      teamId: room.config.teamMode && room.teams.length > 0
        ? room.teams[room.participants.length % room.teams.length].id
        : null,
      avatarColor: pickAvatarColor(clean),
      joinedAt: null,
      lastSeenAt: null,
      currentQuestionIndex: 0,
      independentStartedAt: null,
      independentSubmittedAt: null,
      score: 0,
      correctCount: 0,
      answeredCount: 0,
      totalTimeMs: 0,
    };
    room.participants.push(newP);
    added.push(clean);
  }

  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({
    added,
    snapshot: buildRoomSnapshot(room, { userId: req.user!.id }),
  });
});

app.patch('/api/rooms/:code/participants/:participantId', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  const p = room.participants.find((x) => x.id === req.params.participantId);
  if (!p) {
    res.status(404).json({ error: 'Participant not found.' });
    return;
  }

  if (typeof req.body?.displayName === 'string' && req.body.displayName.trim()) {
    const clean = req.body.displayName.trim().slice(0, 40);
    const norm = normalizeName(clean);
    if (room.participants.some((x) => x.id !== p.id && x.normalizedName === norm)) {
      res.status(409).json({ error: `Another participant is already named "${clean}".` });
      return;
    }
    p.displayName = clean;
    p.normalizedName = norm;
  }

  if (req.body?.teamId === null || typeof req.body?.teamId === 'string') {
    if (req.body.teamId === null || room.teams.some((t) => t.id === req.body.teamId)) {
      p.teamId = req.body.teamId;
    }
  }

  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.delete('/api/rooms/:code/participants/:participantId', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  const idx = room.participants.findIndex((x) => x.id === req.params.participantId);
  if (idx === -1) {
    res.status(404).json({ error: 'Participant not found.' });
    return;
  }
  room.participants.splice(idx, 1);
  room.answers = room.answers.filter((a) => a.participantId !== req.params.participantId);
  store.saveSoon();
  multiplayerHub.notifyParticipantRemoved(room.code, req.params.participantId);
  multiplayerHub.broadcastRoom(room.code);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

// Host team management
app.post('/api/rooms/:code/teams', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 32) : '';
  if (!name) {
    res.status(400).json({ error: 'Team name is required.' });
    return;
  }
  const color =
    typeof req.body?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(req.body.color)
      ? req.body.color
      : TEAM_COLOR_PALETTE[room.teams.length % TEAM_COLOR_PALETTE.length];
  room.teams.push({ id: crypto.randomUUID(), name, color });
  room.config.teamMode = true;
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.delete('/api/rooms/:code/teams/:teamId', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  room.teams = room.teams.filter((t) => t.id !== req.params.teamId);
  for (const p of room.participants) {
    if (p.teamId === req.params.teamId) p.teamId = null;
  }
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.post('/api/rooms/:code/teams/auto-distribute', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  room.config.teamMode = true;
  multiplayerHub.autoDistributeTeams(room);
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

// Host competition controls
app.post('/api/rooms/:code/start', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  if (room.status === 'expired') {
    res.status(410).json({ error: 'This room has expired.' });
    return;
  }
  if (room.participants.length === 0) {
    res.status(400).json({ error: 'Add at least one participant before starting.' });
    return;
  }

  if (room.config.mode === 'live') {
    multiplayerHub.startLiveQuestion(room, 0);
  } else {
    room.status = 'active';
    if (!room.config.opensAt) {
      room.config.opensAt = new Date().toISOString();
    }
    store.saveSoon();
    multiplayerHub.broadcastRoom(room.code);
  }

  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.post('/api/rooms/:code/reveal', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  const q = room.questions[room.currentQuestionIndex];
  if (!q) {
    res.status(400).json({ error: 'No active question to reveal.' });
    return;
  }
  room.status = 'revealing';
  room.revealQuestionId = q.id;
  room.questionEndsAt = null;
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.post('/api/rooms/:code/next', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  const nextIndex = room.currentQuestionIndex + 1;
  multiplayerHub.startLiveQuestion(room, nextIndex);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.post('/api/rooms/:code/pause', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  if (room.status !== 'active') {
    res.status(400).json({ error: 'Competition is not currently active.' });
    return;
  }
  room.status = 'paused';
  if (room.questionEndsAt) {
    room.pausedRemainingMs = Math.max(
      1000,
      new Date(room.questionEndsAt).getTime() - Date.now()
    );
    room.questionEndsAt = null;
  }
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.post('/api/rooms/:code/resume', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  if (room.status !== 'paused') {
    res.status(400).json({ error: 'Competition is not paused.' });
    return;
  }
  room.status = 'active';
  if (room.pausedRemainingMs && room.pausedRemainingMs > 0) {
    room.questionEndsAt = new Date(Date.now() + room.pausedRemainingMs).toISOString();
    room.pausedRemainingMs = null;
  }
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.post('/api/rooms/:code/end', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  multiplayerHub.finalizeRoom(room);
  store.logActivity({
    user: req.user!,
    type: 'room_ended',
    summary: `Ended multiplayer room ${room.code} ("${room.quizTitle}")`,
    metadata: { roomCode: room.code },
  });
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.post('/api/rooms/:code/rematch', requireAuth, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  room.status = 'waiting';
  room.currentQuestionIndex = -1;
  room.questionStartedAt = null;
  room.questionEndsAt = null;
  room.pausedRemainingMs = null;
  room.revealQuestionId = null;
  room.answers = [];
  for (const p of room.participants) {
    p.score = 0;
    p.correctCount = 0;
    p.answeredCount = 0;
    p.totalTimeMs = 0;
    p.currentQuestionIndex = 0;
    p.independentStartedAt = null;
    p.independentSubmittedAt = null;
    if (p.joinedAt) {
      p.isReady = p.isHost;
      p.status = p.isHost ? 'ready' : 'joined';
    }
  }
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
});

app.post('/api/rooms/:code/regenerate-questions', requireAuth, async (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!assertHost(req, res, room)) return;
  try {
    const generated = await generateQuizWithAI({
      mode: 'topic',
      topic: req.body?.topic || room.quizTopic,
      questionCount: Number(req.body?.questionCount) || room.questions.length,
      difficulty: room.difficulty,
      questionType: 'mcq',
      includeExplanations: true,
    });
    room.questions = generated.questions;
    room.quizTopic = generated.suggestedTopic;
    room.quizTitle = req.body?.topic ? generated.suggestedTitle : room.quizTitle;
    room.status = 'waiting';
    room.currentQuestionIndex = -1;
    room.revealQuestionId = null;
    room.answers = [];
    for (const p of room.participants) {
      p.score = 0;
      p.correctCount = 0;
      p.answeredCount = 0;
      p.totalTimeMs = 0;
      p.independentStartedAt = null;
      p.independentSubmittedAt = null;
    }
    store.saveSoon();
    multiplayerHub.broadcastRoom(room.code);
    res.json({ snapshot: buildRoomSnapshot(room, { userId: req.user!.id }) });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate new questions.',
    });
  }
});

// Live Quiz Battle answer submission
app.post('/api/rooms/:code/answer', attachUser, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }
  if (room.config.mode !== 'live' || room.status !== 'active') {
    res.status(409).json({ error: 'Answers are locked right now.' });
    return;
  }

  const token = getParticipantTokenForRoom(req, room.code);
  let participant: StoredRoomParticipant | undefined;
  if (token) {
    const tHash = hashToken(token);
    participant = room.participants.find((p) => p.tokenHash === tHash);
  }
  if (!participant && req.user) {
    participant = room.participants.find((p) => p.userId === req.user!.id);
  }
  if (!participant) {
    res.status(403).json({ error: 'You are not a joined participant in this room.' });
    return;
  }

  const question = room.questions[room.currentQuestionIndex];
  if (!question) {
    res.status(400).json({ error: 'No active question.' });
    return;
  }
  if (req.body?.questionId && req.body.questionId !== question.id) {
    res.status(409).json({ error: 'This question is no longer active.' });
    return;
  }

  // Prevent duplicate answers
  if (
    room.answers.some(
      (a) => a.participantId === participant!.id && a.questionId === question.id
    )
  ) {
    res.status(409).json({ error: 'You have already submitted an answer for this question.' });
    return;
  }

  const selectedAnswer =
    typeof req.body?.selectedAnswer === 'string' ? req.body.selectedAnswer.trim() : '';
  const now = Date.now();
  const startedMs = room.questionStartedAt
    ? new Date(room.questionStartedAt).getTime()
    : now;
  const elapsedMs = Math.max(0, now - startedMs);

  const { isCorrect, pointsEarned, speedBonus } = multiplayerHub.evaluateAnswer(
    room,
    question,
    selectedAnswer,
    elapsedMs
  );

  room.answers.push({
    id: crypto.randomUUID(),
    participantId: participant.id,
    questionId: question.id,
    selectedAnswer,
    isCorrect,
    pointsEarned,
    speedBonus,
    elapsedMs,
    submittedAt: new Date(now).toISOString(),
  });

  participant.score += pointsEarned;
  if (isCorrect) participant.correctCount += 1;
  participant.answeredCount += 1;
  participant.totalTimeMs += elapsedMs;
  participant.lastSeenAt = new Date(now).toISOString();

  // If all joined participants answered, automatically reveal
  const joinedParticipants = room.participants.filter((p) => p.joinedAt !== null);
  const allAnswered =
    joinedParticipants.length > 0 &&
    joinedParticipants.every((p) =>
      room.answers.some(
        (a) => a.participantId === p.id && a.questionId === question.id
      )
    );
  if (allAnswered) {
    room.status = 'revealing';
    room.revealQuestionId = question.id;
    room.questionEndsAt = null;
  }

  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);
  res.json({
    accepted: true,
    snapshot: buildRoomSnapshot(room, {
      userId: req.user?.id ?? null,
      participantToken: token,
    }),
  });
});

// Independent competition: start, save answer, final submit
app.post('/api/rooms/:code/independent/start', attachUser, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room || room.config.mode !== 'independent' || room.status !== 'active') {
    res.status(409).json({ error: 'This competition is not currently open.' });
    return;
  }
  const token = getParticipantTokenForRoom(req, room.code);
  const participant = token
    ? room.participants.find((p) => p.tokenHash === hashToken(token))
    : req.user
    ? room.participants.find((p) => p.userId === req.user!.id)
    : undefined;
  if (!participant) {
    res.status(403).json({ error: 'Join the room first.' });
    return;
  }
  if (!participant.independentStartedAt) {
    participant.independentStartedAt = new Date().toISOString();
    store.saveSoon();
  }
  multiplayerHub.broadcastRoom(room.code);
  res.json({
    snapshot: buildRoomSnapshot(room, {
      userId: req.user?.id ?? null,
      participantToken: token,
    }),
  });
});

app.post('/api/rooms/:code/independent/submit', attachUser, (req: AuthedRequest, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room || room.config.mode !== 'independent') {
    res.status(404).json({ error: 'Independent competition not found.' });
    return;
  }
  if (room.status !== 'active') {
    res.status(409).json({ error: 'This competition has already closed.' });
    return;
  }
  const token = getParticipantTokenForRoom(req, room.code);
  const participant = token
    ? room.participants.find((p) => p.tokenHash === hashToken(token))
    : req.user
    ? room.participants.find((p) => p.userId === req.user!.id)
    : undefined;
  if (!participant) {
    res.status(403).json({ error: 'Join the room first.' });
    return;
  }
  if (participant.independentSubmittedAt) {
    res.status(409).json({ error: 'You have already submitted your attempt.' });
    return;
  }

  const submittedAnswers =
    req.body?.answers && typeof req.body.answers === 'object'
      ? (req.body.answers as Record<string, string>)
      : {};
  const now = Date.now();
  const startedMs = participant.independentStartedAt
    ? new Date(participant.independentStartedAt).getTime()
    : now;
  const elapsedMs = Math.max(1000, now - startedMs);

  let totalScore = 0;
  let correctCount = 0;
  let answeredCount = 0;

  for (const q of room.questions) {
    const raw = submittedAnswers[q.id];
    const selectedAnswer = typeof raw === 'string' ? raw.trim() : '';
    if (selectedAnswer) answeredCount += 1;
    const isCorrect =
      selectedAnswer.length > 0 &&
      normalizeAnswer(selectedAnswer) === normalizeAnswer(q.correctAnswer);
    const pointsEarned = isCorrect ? room.config.pointsPerCorrect : 0;
    if (isCorrect) correctCount += 1;
    totalScore += pointsEarned;

    room.answers.push({
      id: crypto.randomUUID(),
      participantId: participant.id,
      questionId: q.id,
      selectedAnswer,
      isCorrect,
      pointsEarned,
      speedBonus: 0,
      elapsedMs: Math.round(elapsedMs / Math.max(1, room.questions.length)),
      submittedAt: new Date(now).toISOString(),
    });
  }

  participant.score = totalScore;
  participant.correctCount = correctCount;
  participant.answeredCount = answeredCount;
  participant.totalTimeMs = elapsedMs;
  participant.independentSubmittedAt = new Date(now).toISOString();
  participant.status = 'finished';

  store.recordMultiplayerAttemptForUser(room, participant);
  store.saveSoon();
  multiplayerHub.broadcastRoom(room.code);

  res.json({
    snapshot: buildRoomSnapshot(room, {
      userId: req.user?.id ?? null,
      participantToken: token,
    }),
  });
});

// ---------- HOST MONITORING CONSOLE (/host.html) ----------
function timingSafeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function getHostAuthState() {
  const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const envPassword = process.env.ADMIN_PASSWORD || '';
  const envConfigured = envPassword.length > 0;
  const claimed = Boolean(store.db.adminConfig);
  const needsSetup = !envConfigured && !claimed;
  const adminEmail = envEmail || store.db.adminConfig?.email || '';
  return { envEmail, envPassword, envConfigured, claimed, needsSetup, adminEmail };
}

function requireHostAdmin(req: Request, res: Response, next: NextFunction): void {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies['quizgen_admin_session'];
  const session = store.getAdminSession(token);
  if (!session) {
    res.status(401).json({ error: 'Host authentication required.' });
    return;
  }
  next();
}

app.get('/api/host/status', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const session = store.getAdminSession(cookies['quizgen_admin_session']);
  const state = getHostAuthState();
  res.json({
    authenticated: Boolean(session),
    needsSetup: state.needsSetup,
    envConfigured: state.envConfigured,
    adminEmail: session ? session.email : state.adminEmail,
  });
});

// One-time bootstrap claim when ADMIN_PASSWORD env var is not configured
app.post('/api/host/setup', (req, res) => {
  const state = getHostAuthState();
  if (!state.needsSetup) {
    res.status(409).json({
      error: 'Host account is already configured. Please sign in.',
    });
    return;
  }
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: 'Enter a valid host email address.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Host password must be at least 8 characters.' });
    return;
  }

  store.db.adminConfig = {
    email,
    passwordHash: hashPassword(password),
    updatedAt: new Date().toISOString(),
  };
  const token = store.createAdminSession(email);
  store.flushSync();
  setAuthCookie(res, 'quizgen_admin_session', token, 60 * 60 * 24 * 7);
  res.status(201).json({ ok: true, email });
});

app.post('/api/host/login', (req, res) => {
  const state = getHostAuthState();
  if (state.needsSetup) {
    res.status(409).json({
      needsSetup: true,
      error: 'Host credentials have not been set up yet.',
    });
    return;
  }

  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Enter both email and password.' });
    return;
  }

  let valid = false;
  if (state.envConfigured) {
    const emailMatches = !state.envEmail || timingSafeEqualStrings(email, state.envEmail);
    const passMatches = timingSafeEqualStrings(password, state.envPassword);
    valid = emailMatches && passMatches;
  } else if (store.db.adminConfig) {
    const emailMatches = timingSafeEqualStrings(email, store.db.adminConfig.email);
    const passMatches = verifyPassword(password, store.db.adminConfig.passwordHash);
    valid = emailMatches && passMatches;
  }

  if (!valid) {
    res.status(401).json({ error: 'Invalid host email or password.' });
    return;
  }

  const token = store.createAdminSession(email);
  setAuthCookie(res, 'quizgen_admin_session', token, 60 * 60 * 24 * 7);
  res.json({ ok: true, email });
});

app.post('/api/host/logout', (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  store.revokeAdminSession(cookies['quizgen_admin_session']);
  clearAuthCookie(res, 'quizgen_admin_session');
  res.json({ ok: true });
});

app.get('/api/host/overview', requireHostAdmin, (_req, res) => {
  res.json(store.getHostOverview());
});

app.get('/api/host/users/:id', requireHostAdmin, (req, res) => {
  const detail = store.getHostUserDetail(req.params.id);
  if (!detail) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  res.json(detail);
});

app.get('/api/host/rooms/:code', requireHostAdmin, (req, res) => {
  const room = getRoomByCode(req.params.code);
  if (!room) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }
  const { leaderboard, teamLeaderboard } = computeLeaderboards(room);
  res.json({
    room: {
      id: room.id,
      code: room.code,
      quizTitle: room.quizTitle,
      quizTopic: room.quizTopic,
      difficulty: room.difficulty,
      hostName: room.hostName,
      status: room.status,
      config: room.config,
      totalQuestions: room.questions.length,
      currentQuestionIndex: room.currentQuestionIndex,
      createdAt: room.createdAt,
      expiresAt: room.expiresAt,
      participants: room.participants.map((p) => ({
        id: p.id,
        displayName: p.displayName,
        status: p.status,
        isReady: p.isReady,
        isHost: p.isHost,
        score: p.score,
        correctCount: p.correctCount,
        answeredCount: p.answeredCount,
        joinedAt: p.joinedAt,
        lastSeenAt: p.lastSeenAt,
      })),
      leaderboard,
      teamLeaderboard,
    },
  });
});

// Start HTTP server + WebSocket + Vite
async function start() {
  const server = http.createServer(app);
  multiplayerHub.attach(server, parseCookies);

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(['/host', '/host.html'], (_req, res) => {
      res.sendFile(path.join(distDir, 'host.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`QuizGen server listening on http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start QuizGen server:', err);
  process.exit(1);
});
