export type Difficulty = 'Easy' | 'Medium' | 'Hard' | 'Mixed';
export type QuestionType = 'mcq' | 'true_false' | 'fill_blank' | 'mixed';
export type ConcreteQuestionType = 'mcq' | 'true_false' | 'fill_blank';

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  bio: string;
  avatarColor: string;
  preferences: {
    defaultDifficulty: Difficulty;
    defaultQuestionCount: number;
    defaultTimerSeconds: number;
    showExplanations: boolean;
    randomizeOrder: boolean;
    soundEffects: boolean;
  };
  createdAt: string;
}

export interface QuizQuestion {
  id: string;
  type: ConcreteQuestionType;
  prompt: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  topicTag: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
}

export interface QuizQuestionPublic {
  id: string;
  type: ConcreteQuestionType;
  prompt: string;
  options: string[];
  topicTag: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
}

export interface Quiz {
  id: string;
  ownerId: string;
  title: string;
  topic: string;
  description: string;
  sourceType: 'topic' | 'material' | 'manual';
  sourceSummary?: string;
  difficulty: Difficulty;
  questionType: QuestionType;
  timerSeconds: number; // 0 = no timer
  showExplanations: boolean;
  randomizeOrder: boolean;
  questions: QuizQuestion[];
  createdAt: string;
  updatedAt: string;
}

export interface QuizSummary {
  id: string;
  title: string;
  topic: string;
  description: string;
  sourceType: 'topic' | 'material' | 'manual';
  difficulty: Difficulty;
  questionType: QuestionType;
  questionCount: number;
  timerSeconds: number;
  showExplanations: boolean;
  randomizeOrder: boolean;
  createdAt: string;
  updatedAt: string;
  attemptCount: number;
  bestAccuracy: number | null;
}

export interface AttemptAnswerDetail {
  questionId: string;
  prompt: string;
  type: ConcreteQuestionType;
  options: string[];
  selectedAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  explanation: string;
  topicTag: string;
}

export interface QuizAttempt {
  id: string;
  userId: string;
  quizId: string;
  quizTitle: string;
  topic: string;
  difficulty: Difficulty;
  mode: 'practice' | 'multiplayer_live' | 'multiplayer_independent' | 'multiplayer_team';
  score: number;
  maxScore: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  totalQuestions: number;
  accuracy: number;
  timeTakenSeconds: number;
  roomCode?: string;
  rank?: number;
  answers: AttemptAnswerDetail[];
  topicBreakdown: Array<{
    topic: string;
    correct: number;
    total: number;
    accuracy: number;
  }>;
  completedAt: string;
}

export interface AnalyticsOverview {
  totalQuizzesCreated: number;
  totalAttempts: number;
  practiceAttempts: number;
  multiplayerAttempts: number;
  averageAccuracy: number;
  highestScore: number;
  bestAccuracy: number;
  totalQuestionsAnswered: number;
  currentStreakDays: number;
  scoreHistory: Array<{
    id: string;
    date: string;
    label: string;
    quizTitle: string;
    accuracy: number;
    score: number;
    mode: string;
  }>;
  topicStats: Array<{
    topic: string;
    correct: number;
    total: number;
    accuracy: number;
    attempts: number;
  }>;
  recentAttempts: Array<{
    id: string;
    quizId: string;
    quizTitle: string;
    topic: string;
    mode: string;
    score: number;
    maxScore: number;
    accuracy: number;
    correctCount: number;
    totalQuestions: number;
    timeTakenSeconds: number;
    completedAt: string;
  }>;
  achievements: Array<{
    id: string;
    title: string;
    description: string;
    unlocked: boolean;
    progressLabel: string;
  }>;
}

export type CompetitionMode = 'live' | 'independent';
export type RoomStatus = 'waiting' | 'active' | 'paused' | 'revealing' | 'finished' | 'expired';
export type ParticipantStatus = 'waiting' | 'joined' | 'ready' | 'disconnected' | 'finished';

export interface RoomTeam {
  id: string;
  name: string;
  color: string;
}

export interface RoomParticipant {
  id: string;
  displayName: string;
  status: ParticipantStatus;
  isReady: boolean;
  isHost: boolean;
  teamId: string | null;
  avatarColor: string;
  joinedAt: string | null;
  lastSeenAt: string | null;
  hasAnsweredCurrent: boolean;
  currentQuestionIndex: number;
  completedIndependent: boolean;
  score: number;
  correctCount: number;
  answeredCount: number;
  totalTimeMs: number;
}

export interface RoomConfig {
  mode: CompetitionMode;
  teamMode: boolean;
  maxParticipants: number;
  timerSeconds: number; // per question in live mode, total quiz timer in independent mode
  pointsPerCorrect: number;
  speedBonusEnabled: boolean;
  maxSpeedBonus: number;
  allowReviewAfter: boolean;
  opensAt: string | null;
  closesAt: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  participantId: string;
  displayName: string;
  avatarColor: string;
  teamId: string | null;
  teamName: string | null;
  teamColor: string | null;
  score: number;
  correctCount: number;
  answeredCount: number;
  totalQuestions: number;
  accuracy: number;
  totalTimeMs: number;
  completedIndependent: boolean;
  status: ParticipantStatus;
}

export interface TeamLeaderboardEntry {
  rank: number;
  teamId: string;
  name: string;
  color: string;
  score: number;
  correctCount: number;
  memberCount: number;
  averageAccuracy: number;
  totalTimeMs: number;
}

export interface RoomRevealState {
  questionIndex: number;
  questionId: string;
  correctAnswer: string;
  explanation: string;
  distribution: Record<string, number>;
}

export interface RoomSnapshot {
  id: string;
  code: string;
  invitePath: string;
  quizTitle: string;
  quizTopic: string;
  difficulty: Difficulty;
  hostName: string;
  hostUserId: string;
  status: RoomStatus;
  config: RoomConfig;
  totalQuestions: number;
  currentQuestionIndex: number;
  questionStartedAt: string | null;
  questionEndsAt: string | null;
  pausedRemainingMs: number | null;
  currentQuestion: QuizQuestionPublic | null;
  reveal: RoomRevealState | null;
  // Only included for independent mode participants when active, without answer keys
  independentQuestions: QuizQuestionPublic[] | null;
  independentProgress: {
    startedAt: string | null;
    submittedAt: string | null;
    answeredQuestionIds: string[];
    answersMap: Record<string, string>;
  } | null;
  // Only provided when finished & allowReviewAfter is true (or to host)
  reviewQuestions: Array<QuizQuestion & { userAnswer?: string; isCorrect?: boolean; pointsEarned?: number }> | null;
  participants: RoomParticipant[];
  teams: RoomTeam[];
  leaderboard: LeaderboardEntry[];
  teamLeaderboard: TeamLeaderboardEntry[];
  showLeaderboard: boolean;
  createdAt: string;
  expiresAt: string;
  viewer: {
    role: 'host' | 'participant' | 'guest_preview';
    participantId: string | null;
    displayName: string | null;
    hasAnsweredCurrent: boolean;
    submittedAnswerCurrent: string | null;
  };
}

export interface MultiplayerHistoryItem {
  roomId: string;
  code: string;
  quizTitle: string;
  quizTopic: string;
  mode: CompetitionMode;
  teamMode: boolean;
  status: RoomStatus;
  participantCount: number;
  isHost: boolean;
  myRank: number | null;
  myScore: number | null;
  winnerName: string | null;
  createdAt: string;
}

export type AppSection =
  | 'dashboard'
  | 'create'
  | 'library'
  | 'practice'
  | 'arena'
  | 'performance'
  | 'settings';

export type ActivityEventType =
  | 'register'
  | 'login'
  | 'logout'
  | 'profile_updated'
  | 'password_changed'
  | 'quiz_created'
  | 'quiz_updated'
  | 'quiz_duplicated'
  | 'quiz_deleted'
  | 'attempt_completed'
  | 'room_created'
  | 'room_joined'
  | 'room_started'
  | 'room_ended';

export interface HostActivityEvent {
  id: string;
  userId: string | null;
  userName: string;
  userEmail: string | null;
  type: ActivityEventType;
  summary: string;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface HostUserSummary {
  id: string;
  displayName: string;
  email: string;
  bio: string;
  avatarColor: string;
  createdAt: string;
  lastLoginAt: string | null;
  lastActiveAt: string | null;
  hasActiveSession: boolean;
  isOnline: boolean;
  quizCount: number;
  attemptCount: number;
  averageAccuracy: number;
  highestScore: number;
  roomsHosted: number;
  roomsJoined: number;
}

export interface HostRoomSummary {
  id: string;
  code: string;
  quizTitle: string;
  quizTopic: string;
  hostName: string;
  hostUserId: string;
  mode: CompetitionMode;
  teamMode: boolean;
  status: RoomStatus;
  participantCount: number;
  joinedCount: number;
  totalQuestions: number;
  createdAt: string;
  expiresAt: string;
}

export interface HostOverview {
  stats: {
    totalUsers: number;
    loggedInUsers: number;
    onlineNow: number;
    totalQuizzes: number;
    totalAttempts: number;
    totalRooms: number;
    activeRooms: number;
    totalEvents: number;
  };
  users: HostUserSummary[];
  recentActivity: HostActivityEvent[];
  rooms: HostRoomSummary[];
  generatedAt: string;
}

export interface HostUserDetail {
  user: HostUserSummary;
  quizzes: Quiz[];
  attempts: QuizAttempt[];
  rooms: Array<{
    roomId: string;
    code: string;
    quizTitle: string;
    quizTopic: string;
    mode: CompetitionMode;
    teamMode: boolean;
    status: RoomStatus;
    role: 'host' | 'participant';
    score: number | null;
    rank: number | null;
    participantCount: number;
    createdAt: string;
  }>;
  activity: HostActivityEvent[];
}
