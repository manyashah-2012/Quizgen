import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import mammoth from 'mammoth';
import type {
  ConcreteQuestionType,
  Difficulty,
  QuestionType,
  QuizQuestion,
} from '../src/shared/types';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'AI generation is not configured on this server. Set GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const QUESTION_LIST_SCHEMA = {
  type: 'object',
  properties: {
    suggestedTitle: {
      type: 'string',
      description: 'Concise, clear quiz title.',
    },
    suggestedTopic: {
      type: 'string',
      description: 'Primary subject or topic of the quiz.',
    },
    description: {
      type: 'string',
      description: 'Short one-sentence description of what this quiz tests.',
    },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ['mcq', 'true_false', 'fill_blank'],
          },
          prompt: {
            type: 'string',
            description:
              'Clear, unambiguous question text. For fill_blank, include _____ where the missing term goes.',
          },
          options: {
            type: 'array',
            items: { type: 'string' },
            description:
              '4 distinct options for mcq, ["True", "False"] for true_false, or [] for fill_blank.',
          },
          correctAnswer: {
            type: 'string',
            description:
              'Exact string matching one of options (for mcq/true_false) or the concise expected word/phrase (for fill_blank).',
          },
          explanation: {
            type: 'string',
            description: 'Concise, accurate explanation of why the answer is correct.',
          },
          topicTag: {
            type: 'string',
            description: 'Short 1-3 word subtopic label.',
          },
          difficulty: {
            type: 'string',
            enum: ['Easy', 'Medium', 'Hard'],
          },
        },
        required: [
          'type',
          'prompt',
          'options',
          'correctAnswer',
          'explanation',
          'topicTag',
          'difficulty',
        ],
      },
    },
  },
  required: ['suggestedTitle', 'suggestedTopic', 'description', 'questions'],
};

const SINGLE_QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    type: {
      type: 'string',
      enum: ['mcq', 'true_false', 'fill_blank'],
    },
    prompt: { type: 'string' },
    options: {
      type: 'array',
      items: { type: 'string' },
    },
    correctAnswer: { type: 'string' },
    explanation: { type: 'string' },
    topicTag: { type: 'string' },
    difficulty: {
      type: 'string',
      enum: ['Easy', 'Medium', 'Hard'],
    },
  },
  required: [
    'type',
    'prompt',
    'options',
    'correctAnswer',
    'explanation',
    'topicTag',
    'difficulty',
  ],
};

function sanitizeQuestion(
  raw: Record<string, unknown>,
  fallbackTopic: string,
  fallbackDifficulty: Difficulty
): QuizQuestion | null {
  const prompt = typeof raw.prompt === 'string' ? raw.prompt.trim() : '';
  if (!prompt) return null;

  let qType: ConcreteQuestionType = 'mcq';
  if (raw.type === 'true_false') qType = 'true_false';
  else if (raw.type === 'fill_blank') qType = 'fill_blank';

  const rawDiff = raw.difficulty;
  const difficulty: 'Easy' | 'Medium' | 'Hard' =
    rawDiff === 'Easy' || rawDiff === 'Medium' || rawDiff === 'Hard'
      ? rawDiff
      : fallbackDifficulty === 'Mixed'
      ? 'Medium'
      : fallbackDifficulty;

  let options: string[] = [];
  let correctAnswer =
    typeof raw.correctAnswer === 'string' ? raw.correctAnswer.trim() : '';

  if (qType === 'true_false') {
    options = ['True', 'False'];
    correctAnswer = correctAnswer.toLowerCase().startsWith('f') ? 'False' : 'True';
  } else if (qType === 'fill_blank') {
    options = [];
    if (!correctAnswer) return null;
  } else {
    const rawOpts = Array.isArray(raw.options)
      ? raw.options
          .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
          .map((o) => o.trim())
      : [];
    // Deduplicate options preserving order
    const seen = new Set<string>();
    options = rawOpts.filter((o) => {
      const k = o.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (options.length < 2 || !correctAnswer) return null;
    const match = options.find(
      (o) => o.toLowerCase() === correctAnswer.toLowerCase()
    );
    if (!match) {
      // Ensure correctAnswer is always present in options
      if (options.length >= 4) {
        options[options.length - 1] = correctAnswer;
      } else {
        options.push(correctAnswer);
      }
    } else {
      correctAnswer = match;
    }
  }

  return {
    id: crypto.randomUUID(),
    type: qType,
    prompt,
    options,
    correctAnswer,
    explanation:
      typeof raw.explanation === 'string' && raw.explanation.trim().length > 0
        ? raw.explanation.trim()
        : 'Review this concept in your study notes for deeper understanding.',
    topicTag:
      typeof raw.topicTag === 'string' && raw.topicTag.trim().length > 0
        ? raw.topicTag.trim().slice(0, 40)
        : fallbackTopic.slice(0, 40) || 'General',
    difficulty,
  };
}

function parseJsonSafe(rawText: string | undefined): Record<string, unknown> {
  if (!rawText) {
    throw new Error('The AI service returned an empty response. Please try again.');
  }
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    throw new Error('Failed to parse generated quiz structure. Please try again.');
  }
}

export interface GenerateQuizParams {
  mode: 'topic' | 'material';
  topic?: string;
  pastedText?: string;
  file?: Express.Multer.File;
  questionCount: number;
  difficulty: Difficulty;
  questionType: QuestionType;
  includeExplanations: boolean;
}

export interface GeneratedQuizResult {
  suggestedTitle: string;
  suggestedTopic: string;
  description: string;
  sourceSummary: string;
  questions: QuizQuestion[];
}

export async function extractMaterialTextIfNeeded(
  file?: Express.Multer.File
): Promise<{
  textExtract?: string;
  multimodalBlock?:
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'document'; mime_type: string; data: string };
  summary: string;
}> {
  if (!file) return { summary: '' };
  const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
  const mime = file.mimetype.toLowerCase();

  if (mime === 'text/plain' || ext === 'txt' || ext === 'md') {
    const text = file.buffer.toString('utf-8').trim();
    if (!text) throw new Error('The uploaded text file appears to be empty.');
    return {
      textExtract: text.slice(0, 35000),
      summary: `Uploaded text file: ${file.originalname} (${text.length.toLocaleString()} characters)`,
    };
  }

  if (
    mime ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    const result = await mammoth.extractRawText({ buffer: file.buffer });
    const text = result.value.trim();
    if (!text) {
      throw new Error('Could not extract readable text from the DOCX document.');
    }
    return {
      textExtract: text.slice(0, 35000),
      summary: `Extracted DOCX: ${file.originalname} (${text.length.toLocaleString()} characters)`,
    };
  }

  if (mime === 'application/pdf' || ext === 'pdf') {
    return {
      multimodalBlock: {
        type: 'document',
        mime_type: 'application/pdf',
        data: file.buffer.toString('base64'),
      },
      summary: `Uploaded PDF document: ${file.originalname}`,
    };
  }

  if (
    ['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(mime) ||
    ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)
  ) {
    const normalizedMime =
      ext === 'jpg' || mime === 'image/jpg'
        ? 'image/jpeg'
        : mime.startsWith('image/')
        ? mime
        : `image/${ext}`;
    return {
      multimodalBlock: {
        type: 'image',
        mime_type: normalizedMime,
        data: file.buffer.toString('base64'),
      },
      summary: `Uploaded study image: ${file.originalname}`,
    };
  }

  throw new Error(
    'Unsupported file format. Upload PDF, DOCX, TXT, PNG, JPG, WEBP, or GIF files.'
  );
}

export async function generateQuizWithAI(
  params: GenerateQuizParams
): Promise<GeneratedQuizResult> {
  const ai = getAiClient();
  const count = Math.max(1, Math.min(30, Math.round(params.questionCount)));

  const typeInstructions: Record<QuestionType, string> = {
    mcq: 'Generate ONLY multiple-choice questions ("mcq") with exactly 4 plausible, distinct options and exactly 1 correct answer.',
    true_false:
      'Generate ONLY True/False questions ("true_false") with options ["True", "False"] and correctAnswer "True" or "False".',
    fill_blank:
      'Generate ONLY Fill-in-the-Blank questions ("fill_blank") where the prompt includes "_____" for the missing key term, options is [], and correctAnswer is the concise 1-3 word answer.',
    mixed:
      'Generate a balanced mix of "mcq" (majority, with 4 distinct options), "true_false" (options ["True", "False"]), and "fill_blank" (with "_____" in prompt and options []).',
  };

  const diffInstruction =
    params.difficulty === 'Mixed'
      ? 'Use a balanced mix of Easy, Medium, and Hard difficulties.'
      : `Set every question difficulty to "${params.difficulty}" and calibrate conceptual depth appropriately.`;

  const explanationInstruction = params.includeExplanations
    ? 'Provide a clear, helpful 1-2 sentence explanation for every question.'
    : 'Provide a very short 1-sentence explanation confirming the answer.';

  const systemInstruction = `You are an expert educational assessment designer. Create accurate, unambiguous, non-duplicate quiz questions strictly adhering to the requested JSON schema. Never fabricate facts. For MCQs, ensure distractors are plausible and only one option is unambiguously correct.`;

  const inputBlocks: Array<Record<string, unknown>> = [];
  let sourceSummary = '';
  let fallbackTopic = params.topic?.trim() || 'Study Material';

  if (params.mode === 'topic') {
    const cleanTopic = (params.topic ?? '').trim();
    if (!cleanTopic) {
      throw new Error('Please enter a topic or subject before generating a quiz.');
    }
    fallbackTopic = cleanTopic;
    sourceSummary = `Topic: ${cleanTopic}`;
    inputBlocks.push({
      type: 'text',
      text: `Generate exactly ${count} unique, high-quality quiz questions on the topic: "${cleanTopic}".
Requirements:
- ${typeInstructions[params.questionType]}
- ${diffInstruction}
- ${explanationInstruction}
- Ensure zero duplicate or near-duplicate questions.
- Return a concise suggestedTitle, suggestedTopic, description, and the questions array.`,
    });
  } else {
    const pasted = (params.pastedText ?? '').trim();
    const extracted = await extractMaterialTextIfNeeded(params.file);
    if (!pasted && !extracted.textExtract && !extracted.multimodalBlock) {
      throw new Error(
        'Please paste study notes or upload a PDF, DOCX, TXT, or image file.'
      );
    }

    const parts: string[] = [];
    if (extracted.summary) parts.push(extracted.summary);
    if (pasted) parts.push(`Pasted text (${pasted.length.toLocaleString()} characters)`);
    sourceSummary = parts.join(' · ');

    if (extracted.multimodalBlock) {
      inputBlocks.push(extracted.multimodalBlock);
    }

    const combinedText = [
      pasted ? `PASTE NOTES:\n${pasted.slice(0, 35000)}` : '',
      extracted.textExtract
        ? `UPLOADED DOCUMENT TEXT:\n${extracted.textExtract}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    inputBlocks.push({
      type: 'text',
      text: `Analyze the provided study material carefully and generate exactly ${count} unique quiz questions strictly grounded in that material (NOT unrelated general knowledge).
${params.topic?.trim() ? `Focus hint / subject title: ${params.topic.trim()}\n` : ''}Requirements:
- ${typeInstructions[params.questionType]}
- ${diffInstruction}
- ${explanationInstruction}
- Avoid duplicate questions and ensure every answer is supported directly by the provided material.
- Return a concise suggestedTitle, suggestedTopic, description, and the questions array.
${combinedText ? `\n${combinedText}` : ''}`,
    });
  }

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputBlocks as never,
    system_instruction: systemInstruction,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: QUESTION_LIST_SCHEMA,
    },
    store: false,
  });

  const parsed = parseJsonSafe(interaction.output_text);
  const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
  const seenPrompts = new Set<string>();
  const validQuestions: QuizQuestion[] = [];

  for (const rq of rawQuestions) {
    if (!rq || typeof rq !== 'object') continue;
    const sanitized = sanitizeQuestion(
      rq as Record<string, unknown>,
      fallbackTopic,
      params.difficulty
    );
    if (!sanitized) continue;
    const key = sanitized.prompt.toLowerCase();
    if (seenPrompts.has(key)) continue;
    seenPrompts.add(key);
    validQuestions.push(sanitized);
  }

  if (validQuestions.length === 0) {
    throw new Error(
      'AI could not produce valid questions from this input. Please refine your topic or material and try again.'
    );
  }

  return {
    suggestedTitle:
      typeof parsed.suggestedTitle === 'string' && parsed.suggestedTitle.trim()
        ? parsed.suggestedTitle.trim().slice(0, 120)
        : `${fallbackTopic} Quiz`,
    suggestedTopic:
      typeof parsed.suggestedTopic === 'string' && parsed.suggestedTopic.trim()
        ? parsed.suggestedTopic.trim().slice(0, 80)
        : fallbackTopic.slice(0, 80),
    description:
      typeof parsed.description === 'string' && parsed.description.trim()
        ? parsed.description.trim().slice(0, 260)
        : `Custom ${params.difficulty.toLowerCase()} quiz covering ${fallbackTopic}.`,
    sourceSummary,
    questions: validQuestions,
  };
}

export async function regenerateSingleQuestion(params: {
  topic: string;
  difficulty: Difficulty;
  type: ConcreteQuestionType;
  existingPrompts: string[];
}): Promise<QuizQuestion> {
  const ai = getAiClient();
  const typeInstruction =
    params.type === 'mcq'
      ? 'Create a multiple-choice question ("mcq") with exactly 4 distinct options and 1 correct answer.'
      : params.type === 'true_false'
      ? 'Create a True/False question ("true_false") with options ["True", "False"] and correctAnswer "True" or "False".'
      : 'Create a Fill-in-the-Blank question ("fill_blank") containing "_____" in prompt, options [], and a concise correctAnswer.';

  const avoided = params.existingPrompts.slice(0, 25).map((p, i) => `${i + 1}. ${p}`).join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: `Generate 1 fresh, unique quiz question about "${params.topic}".
- Difficulty: ${params.difficulty === 'Mixed' ? 'Medium' : params.difficulty}
- ${typeInstruction}
- Provide a clear explanation and a 1-3 word topicTag.
- Do NOT duplicate or closely resemble any of these existing questions:
${avoided || '(none)'}`,
    system_instruction:
      'You are an expert educator generating one high-quality replacement quiz question strictly adhering to the JSON schema.',
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: SINGLE_QUESTION_SCHEMA,
    },
    store: false,
  });

  const parsed = parseJsonSafe(interaction.output_text);
  const sanitized = sanitizeQuestion(
    { ...parsed, type: params.type },
    params.topic,
    params.difficulty
  );
  if (!sanitized) {
    throw new Error('Could not generate a valid replacement question. Please try again.');
  }
  return sanitized;
}
