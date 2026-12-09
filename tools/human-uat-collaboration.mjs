import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const stateVersion = 1;
const defaultAuthor = 'Owner';
const allowedQuestionStatuses = new Set(['open', 'answered', 'resolved']);
const allowedNoteCategories = new Set(['comment', 'answer']);

function nowIso() {
  return new Date().toISOString();
}

function stableSlug(value) {
  return String(value || 'general')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'general';
}

function limitText(value, maxLength) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function createLocalId(prefix) {
  const stamp = nowIso().replace(/[-:.TZ]/g, '').slice(0, 14);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${stamp}-${suffix}`;
}

export function defaultCollaborationPath(projectRoot) {
  return path.join(projectRoot, 'docs', 'local', 'human-uat-collaboration.json');
}

export function emptyCollaborationState() {
  return {
    version: stateVersion,
    notes: [],
    questions: [],
    updatedAt: '',
  };
}

function normalizeQuestion(question, fallbackDate = nowIso()) {
  const id = limitText(question?.id, 120) || createLocalId('question');
  const status = allowedQuestionStatuses.has(question?.status) ? question.status : 'open';

  return {
    id,
    context: limitText(question?.context, 500),
    createdAt: question?.createdAt || fallbackDate,
    featureId: limitText(question?.featureId, 120),
    question: limitText(question?.question, 800),
    source: limitText(question?.source, 40) || 'agent',
    status,
    updatedAt: question?.updatedAt || question?.createdAt || fallbackDate,
  };
}

function normalizeNote(note, fallbackDate = nowIso()) {
  return {
    id: limitText(note?.id, 120) || createLocalId('note'),
    author: limitText(note?.author, 80) || defaultAuthor,
    category: allowedNoteCategories.has(note?.category) ? note.category : 'comment',
    createdAt: note?.createdAt || fallbackDate,
    featureId: limitText(note?.featureId, 120),
    questionId: limitText(note?.questionId, 120),
    text: limitText(note?.text, 4000),
  };
}

export function normalizeCollaborationState(state) {
  const fallbackDate = nowIso();
  const rawState = state && typeof state === 'object' ? state : {};

  return {
    version: stateVersion,
    notes: Array.isArray(rawState.notes)
      ? rawState.notes.map((note) => normalizeNote(note, fallbackDate)).filter((note) => note.text)
      : [],
    questions: Array.isArray(rawState.questions)
      ? rawState.questions.map((question) => normalizeQuestion(question, fallbackDate)).filter((question) => question.question)
      : [],
    updatedAt: rawState.updatedAt || '',
  };
}

function loadCoverageData(docsRoot) {
  const coverageDataPath = path.join(docsRoot, 'coverage', 'coverage-data.json');
  if (!existsSync(coverageDataPath)) return null;

  try {
    return JSON.parse(readFileSync(coverageDataPath, 'utf8'));
  } catch {
    return null;
  }
}

function addSeedQuestion(questions, question) {
  if (!question.question) return;
  if (questions.some((entry) => entry.id === question.id)) return;
  questions.push(normalizeQuestion({ ...question, source: 'seed', status: 'open' }, ''));
}

export function buildSeedQuestions(rawData) {
  const questions = [];
  const cursor = rawData?.currentUatCursor || {};
  const nextTarget =
    cursor.safeFeatureTarget ||
    cursor.safeNoApprovalTarget ||
    cursor.visualEvidenceTarget ||
    cursor.executionTarget ||
    rawData?.featureUatTargets?.[0] ||
    null;

  if (nextTarget?.featureId) {
    addSeedQuestion(questions, {
      id: `seed-next-${stableSlug(nextTarget.featureId)}`,
      featureId: nextTarget.featureId,
      question: `Can you confirm a safe live UAT target for ${nextTarget.featureId}?`,
      context: limitText(nextTarget.nextAction || nextTarget.testPages || '', 500),
    });
  }

  for (const group of rawData?.externalUnblockGroups || []) {
    if (!group?.targetCount) continue;

    const sampleTargets = (group.targetIds || []).slice(0, 5).join(', ');
    addSeedQuestion(questions, {
      id: `seed-unblock-${stableSlug(group.id || group.label)}`,
      question: `Can you help unblock "${group.label}" for ${group.targetCount} target(s)?`,
      context: limitText(`${group.nextAction || ''}${sampleTargets ? ` Targets: ${sampleTargets}` : ''}`, 500),
    });
  }

  const visualTargets = rawData?.visualEvidenceTargets || [];
  if (visualTargets.length) {
    addSeedQuestion(questions, {
      id: 'seed-visual-evidence-priority',
      featureId: visualTargets[0]?.featureId || '',
      question: 'Which visual evidence target should we prioritize first for guide screenshots?',
      context: limitText(visualTargets.slice(0, 6).map((target) => target.featureId).join(', '), 500),
    });
  }

  const reloadTargets = rawData?.manualExtensionReloadRetestPacket?.targets || [];
  if (reloadTargets.length) {
    addSeedQuestion(questions, {
      id: 'seed-manual-reload-window',
      question: 'When is the next good window to reload the unpacked extension and retest the pending reload packet?',
      context: limitText(reloadTargets.slice(0, 8).map((target) => target.featureId).join(', '), 500),
    });
  }

  return questions.slice(0, 12);
}

function mergeSeedQuestions(state, seedQuestions) {
  const existing = new Map(state.questions.map((question) => [question.id, question]));
  const merged = [...state.questions];

  for (const seed of seedQuestions) {
    if (!existing.has(seed.id)) merged.push(seed);
  }

  return {
    ...state,
    questions: merged,
  };
}

export function readCollaborationState(options = {}) {
  const collaborationPath = options.collaborationPath;
  let state = emptyCollaborationState();

  if (collaborationPath && existsSync(collaborationPath)) {
    try {
      state = JSON.parse(readFileSync(collaborationPath, 'utf8'));
    } catch {
      state = emptyCollaborationState();
    }
  }

  const normalized = normalizeCollaborationState(state);
  const seedQuestions = Array.isArray(options.seedQuestions)
    ? options.seedQuestions
    : buildSeedQuestions(loadCoverageData(options.docsRoot || path.join(process.cwd(), 'docs')));

  return mergeSeedQuestions(normalized, seedQuestions);
}

export function writeCollaborationState(collaborationPath, state) {
  const normalized = normalizeCollaborationState({
    ...state,
    updatedAt: nowIso(),
  });

  mkdirSync(path.dirname(collaborationPath), { recursive: true });
  writeFileSync(collaborationPath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  return normalized;
}

export function addCollaborationNote(state, input) {
  const normalized = normalizeCollaborationState(state);
  const note = normalizeNote({
    author: input?.author || defaultAuthor,
    category: input?.category || 'comment',
    featureId: input?.featureId || '',
    questionId: input?.questionId || '',
    text: input?.text || '',
  });

  if (!note.text) {
    throw new Error('Comment text is required');
  }

  const questions = normalized.questions.map((question) => {
    if (note.category !== 'answer' || question.id !== note.questionId) return question;
    return {
      ...question,
      status: 'answered',
      updatedAt: note.createdAt,
    };
  });

  return {
    ...normalized,
    notes: [note, ...normalized.notes].slice(0, 500),
    questions,
  };
}

export function addCollaborationQuestion(state, input) {
  const normalized = normalizeCollaborationState(state);
  const question = normalizeQuestion({
    context: input?.context || '',
    featureId: input?.featureId || '',
    question: input?.question || '',
    source: 'agent',
  });

  if (!question.question) {
    throw new Error('Question text is required');
  }

  return {
    ...normalized,
    questions: [question, ...normalized.questions].slice(0, 100),
  };
}

export function updateCollaborationQuestionStatus(state, input) {
  const normalized = normalizeCollaborationState(state);
  const questionId = limitText(input?.questionId, 120);
  const status = input?.status;

  if (!questionId) throw new Error('Question id is required');
  if (!allowedQuestionStatuses.has(status)) throw new Error('Unsupported question status');

  return {
    ...normalized,
    questions: normalized.questions.map((question) =>
      question.id === questionId
        ? {
            ...question,
            status,
            updatedAt: nowIso(),
          }
        : question,
    ),
  };
}
