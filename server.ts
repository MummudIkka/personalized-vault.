import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { buildAuthenticPacmanHtml, type PacmanUnlockRule } from './src/pacmanBuilder.ts';

dotenv.config();

const PORT = 3000;

const SESSION_SIGNING_KEY: Buffer = process.env.MEUSI_SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.MEUSI_SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const MEDIA_ENCRYPTION_KEY: Buffer = crypto.randomBytes(32);

type DisguiseMode = 'custom_scene' | 'calculator' | 'notes';
type TriggerAction = 'single_click' | 'double_click' | 'triple_click' | 'long_press';
type TriggerPlacement =
  | 'inline_with_content'
  | 'top_left'
  | 'top_right'
  | 'bottom_left'
  | 'bottom_right'
  | 'center';

type SecurityLevelType =
  | 'password'
  | 'anti_puzzle_tiles'
  | 'anti_puzzle_dials'
  | 'anti_sort_list'
  | 'inverse_question'
  | 'sequence_matrix'
  | 'hold_cadence'
  | 'interactive_ui';

interface DecoyBlock {
  kind: 'heading' | 'paragraph' | 'stat_pair' | 'action_row' | 'list_items';
  label: string;
  secondary?: string;
  items?: string[];
}

interface DecoySurfaceConfig {
  enabled: boolean;
  disguiseMode: DisguiseMode;
  decoyTitle: string;
  decoySubtitle: string;
  blocks: DecoyBlock[];
  hiddenTrigger: {
    targetId: string;
    displayText: string;
    placement: TriggerPlacement;
    action: TriggerAction;
    stealth: boolean;
    ownerNote: string;
  };
}

interface SecurityLevelConfig {
  id: string;
  type: SecurityLevelType;
  title: string;
  instruction: string;
  gridSize?: number;
  minDisorder?: number;
  maxSolvedTilesAllowed?: number;
  dialCount?: number;
  sortItems?: string[];
  promptQuestion?: string;
  forbiddenAnswers?: string[];
  requireExactCustomAnswer?: boolean;
  minHoldMs?: number;
  maxHoldMs?: number;
  promptProvidedSecret?: string;
  interactiveSpec?: string;
  interactiveHtml?: string;
  interactiveTemplate?: 'pacman' | 'custom';
  pacmanRule?: PacmanUnlockRule;
  targetScore?: number;
  requiredCompletions?: number;
  streakMode?: boolean;
}

interface SecurityBlueprint {
  systemName: string;
  summary: string;
  sourcePrompt: string;
  decoySurface: DecoySurfaceConfig;
  levels: SecurityLevelConfig[];
}

interface HashedSecret {
  salt: Buffer;
  hash: Buffer;
}

interface UnlockAttempt {
  attemptId: string;
  currentStepIndex: number;
  interactiveStreak: number;
  expiresAt: number;
}

interface SessionRecord {
  sessionId: string;
  issuedAt: number;
  expiresAt: number;
}

interface EncryptedMediaItem {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'video';
  sizeBytes: number;
  note: string;
  createdAt: number;
  iv: Buffer;
  tag: Buffer;
  ciphertext: Buffer;
}

interface VaultStore {
  configured: boolean;
  blueprint: SecurityBlueprint | null;
  hashedSecrets: Map<string, HashedSecret>;
  attempts: Map<string, UnlockAttempt>;
  sessions: Map<string, SessionRecord>;
  media: EncryptedMediaItem[];
  consecutiveFailures: number;
  cooldownUntil: number;
}

const store: VaultStore = {
  configured: false,
  blueprint: null,
  hashedSecrets: new Map<string, HashedSecret>(),
  attempts: new Map<string, UnlockAttempt>(),
  sessions: new Map<string, SessionRecord>(),
  media: [],
  consecutiveFailures: 0,
  cooldownUntil: 0,
};

function injectStrictCsp(html: string): string {
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline';">`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (match) => `${match}\n${cspMeta}`);
  }
  return `<!doctype html><html><head><meta charset="utf-8">${cspMeta}</head><body>${html}</body></html>`;
}

function sanitizeBlueprint(raw: Record<string, unknown>, sourcePrompt: string): SecurityBlueprint {
  const decoyEnabled = typeof raw.decoyEnabled === 'boolean' ? raw.decoyEnabled : false;
  const rawMode = raw.disguiseMode;
  const disguiseMode: DisguiseMode =
    rawMode === 'calculator' || rawMode === 'notes' || rawMode === 'custom_scene'
      ? rawMode
      : 'custom_scene';

  const decoyTitle =
    typeof raw.decoyTitle === 'string' && raw.decoyTitle.trim().length > 0
      ? raw.decoyTitle.trim().slice(0, 80)
      : 'Workspace';

  const decoySubtitle =
    typeof raw.decoySubtitle === 'string' ? raw.decoySubtitle.trim().slice(0, 180) : '';

  const rawBlocks = Array.isArray(raw.blocks) ? raw.blocks : [];
  const blocks: DecoyBlock[] = [];
  for (let i = 0; i < Math.min(6, rawBlocks.length); i++) {
    const b = rawBlocks[i] as Record<string, unknown>;
    const kind =
      b?.kind === 'heading' ||
      b?.kind === 'paragraph' ||
      b?.kind === 'stat_pair' ||
      b?.kind === 'action_row' ||
      b?.kind === 'list_items'
        ? b.kind
        : 'paragraph';
    const label = typeof b?.label === 'string' ? b.label.trim().slice(0, 160) : '';
    if (!label) continue;
    const block: DecoyBlock = { kind, label };
    if (typeof b?.secondary === 'string' && b.secondary.trim()) {
      block.secondary = b.secondary.trim().slice(0, 160);
    }
    if (Array.isArray(b?.items)) {
      block.items = b.items
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .slice(0, 6)
        .map((x) => x.trim().slice(0, 60));
    }
    blocks.push(block);
  }

  const rawTrigger = (raw.hiddenTrigger ?? {}) as Record<string, unknown>;
  const rawAction = rawTrigger.action;
  const action: TriggerAction =
    rawAction === 'single_click' ||
    rawAction === 'double_click' ||
    rawAction === 'triple_click' ||
    rawAction === 'long_press'
      ? rawAction
      : 'triple_click';

  const rawPlacement = rawTrigger.placement;
  const placement: TriggerPlacement =
    rawPlacement === 'top_left' ||
    rawPlacement === 'top_right' ||
    rawPlacement === 'bottom_left' ||
    rawPlacement === 'bottom_right' ||
    rawPlacement === 'center' ||
    rawPlacement === 'inline_with_content'
      ? rawPlacement
      : 'bottom_right';

  const displayText =
    typeof rawTrigger.displayText === 'string' && rawTrigger.displayText.trim().length > 0
      ? rawTrigger.displayText.trim().slice(0, 48)
      : '.';

  const targetId =
    typeof rawTrigger.targetId === 'string' && rawTrigger.targetId.trim().length > 0
      ? rawTrigger.targetId.trim().slice(0, 48)
      : 'custom_trigger';

  const ownerNote =
    typeof rawTrigger.ownerNote === 'string' && rawTrigger.ownerNote.trim().length > 0
      ? rawTrigger.ownerNote.trim().slice(0, 180)
      : `${action.replace('_', '-')} "${displayText}" (${placement.replaceAll('_', ' ')})`;

  const rawLevels = Array.isArray(raw.levels) ? raw.levels : [];
  const levels: SecurityLevelConfig[] = [];

  for (let i = 0; i < Math.min(6, rawLevels.length); i++) {
    const item = rawLevels[i] as Record<string, unknown>;
    const rawType = item?.type;
    const type: SecurityLevelType =
      rawType === 'password' ||
      rawType === 'anti_puzzle_tiles' ||
      rawType === 'anti_puzzle_dials' ||
      rawType === 'anti_sort_list' ||
      rawType === 'inverse_question' ||
      rawType === 'sequence_matrix' ||
      rawType === 'hold_cadence' ||
      rawType === 'interactive_ui'
        ? rawType
        : 'password';

    const title =
      typeof item?.title === 'string' && item.title.trim().length > 0
        ? item.title.trim().slice(0, 80)
        : `Security Stage ${i + 1}`;

    const instruction =
      typeof item?.instruction === 'string' && item.instruction.trim().length > 0
        ? item.instruction.trim().slice(0, 220)
        : 'Complete this verification stage.';

    const lvl: SecurityLevelConfig = {
      id: `lvl_${i + 1}_${crypto.randomBytes(3).toString('hex')}`,
      type,
      title,
      instruction,
    };

    if (typeof item?.promptProvidedSecret === 'string' && item.promptProvidedSecret.trim().length > 0) {
      lvl.promptProvidedSecret = item.promptProvidedSecret.trim().slice(0, 128);
    }

    if (type === 'interactive_ui') {
      lvl.interactiveSpec =
        typeof item?.interactiveSpec === 'string' && item.interactiveSpec.trim().length > 0
          ? item.interactiveSpec.trim().slice(0, 600)
          : sourcePrompt.slice(0, 600);
      const mentionsPacman = /\bpac[-\s]?man\b/i.test(
        `${sourcePrompt} ${lvl.title} ${lvl.interactiveSpec}`
      );
      lvl.interactiveTemplate =
        item?.interactiveTemplate === 'pacman' || mentionsPacman ? 'pacman' : 'custom';

      const rawRule = item?.pacmanRule;
      if (
        rawRule === 'game_over_by_ghost' ||
        rawRule === 'clear_level' ||
        rawRule === 'eat_ghost' ||
        rawRule === 'reach_score'
      ) {
        lvl.pacmanRule = rawRule;
      } else if (lvl.interactiveTemplate === 'pacman') {
        lvl.pacmanRule = /\b(clear|win|beat|all\s+dots|all\s+pellets)\b/i.test(sourcePrompt)
          ? 'clear_level'
          : /\b(eat\s+(a\s+|the\s+)?ghost|scared\s+ghost|frightened)\b/i.test(sourcePrompt)
            ? 'eat_ghost'
            : /\b(score|points)\b/i.test(sourcePrompt)
              ? 'reach_score'
              : 'game_over_by_ghost';
      }
      if (typeof item?.targetScore === 'number' && Number.isFinite(item.targetScore) && item.targetScore > 0) {
        lvl.targetScore = Math.round(item.targetScore);
      }

      const reqCount =
        typeof item?.requiredCompletions === 'number' &&
        Number.isInteger(item.requiredCompletions) &&
        item.requiredCompletions >= 1 &&
        item.requiredCompletions <= 10
          ? item.requiredCompletions
          : 1;
      lvl.requiredCompletions = reqCount;
      lvl.streakMode = typeof item?.streakMode === 'boolean' ? item.streakMode : reqCount > 1;
    } else if (type === 'anti_puzzle_tiles') {
      const size = item?.gridSize === 4 ? 4 : 3;
      lvl.gridSize = size;
      lvl.maxSolvedTilesAllowed = 0;
      lvl.minDisorder = size === 4 ? 18 : 10;
    } else if (type === 'anti_puzzle_dials') {
      lvl.dialCount =
        typeof item?.dialCount === 'number' && item.dialCount >= 3 && item.dialCount <= 6
          ? Math.round(item.dialCount)
          : 4;
    } else if (type === 'anti_sort_list') {
      const sortItems = Array.isArray(item?.sortItems)
        ? item.sortItems
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .slice(0, 8)
            .map((x) => x.trim().slice(0, 40))
        : [];
      lvl.sortItems = sortItems.length >= 4 ? sortItems : ['01', '02', '03', '04', '05', '06'];
    } else if (type === 'inverse_question') {
      lvl.promptQuestion =
        typeof item?.promptQuestion === 'string' && item.promptQuestion.trim().length > 0
          ? item.promptQuestion.trim().slice(0, 180)
          : 'Enter your intentional wrong answer.';
      lvl.forbiddenAnswers = Array.isArray(item?.forbiddenAnswers)
        ? item.forbiddenAnswers
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .slice(0, 10)
            .map((x) => x.trim().toLowerCase())
        : [];
      lvl.requireExactCustomAnswer =
        typeof item?.requireExactCustomAnswer === 'boolean'
          ? item.requireExactCustomAnswer
          : Boolean(lvl.promptProvidedSecret);
    } else if (type === 'sequence_matrix') {
      lvl.gridSize = 4;
    } else if (type === 'hold_cadence') {
      const minMs =
        typeof item?.minHoldMs === 'number' && item.minHoldMs >= 400 && item.minHoldMs <= 5000
          ? Math.round(item.minHoldMs)
          : 1400;
      const maxMs =
        typeof item?.maxHoldMs === 'number' && item.maxHoldMs > minMs + 300 && item.maxHoldMs <= 8000
          ? Math.round(item.maxHoldMs)
          : minMs + 1200;
      lvl.minHoldMs = minMs;
      lvl.maxHoldMs = maxMs;
    }

    levels.push(lvl);
  }

  if (levels.length === 0) {
    levels.push({
      id: `lvl_1_${crypto.randomBytes(3).toString('hex')}`,
      type: 'password',
      title: 'Vault Password',
      instruction: 'Enter your secret password.',
    });
  }

  return {
    systemName:
      typeof raw.systemName === 'string' && raw.systemName.trim().length > 0
        ? raw.systemName.trim().slice(0, 80)
        : 'Custom Security System',
    summary:
      typeof raw.summary === 'string' && raw.summary.trim().length > 0
        ? raw.summary.trim().slice(0, 260)
        : 'Compiled directly from user prompt.',
    sourcePrompt: sourcePrompt.slice(0, 1200),
    decoySurface: {
      enabled: decoyEnabled,
      disguiseMode,
      decoyTitle,
      decoySubtitle,
      blocks,
      hiddenTrigger: {
        targetId,
        displayText,
        placement,
        action,
        stealth: typeof rawTrigger.stealth === 'boolean' ? rawTrigger.stealth : true,
        ownerNote,
      },
    },
    levels,
  };
}

function hashSecretValue(value: string): HashedSecret {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(value, salt, 64);
  return { salt, hash };
}

function verifySecretValue(value: string, stored: HashedSecret): boolean {
  const candidate = crypto.scryptSync(value, stored.salt, 64);
  return candidate.length === stored.hash.length && crypto.timingSafeEqual(candidate, stored.hash);
}

function signSessionToken(sessionId: string, expiresAt: number): string {
  const payload = `${sessionId}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): SessionRecord | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [sessionId, expiresStr, sig] = parts;
  const payload = `${sessionId}.${expiresStr}`;
  const expected = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  const session = store.sessions.get(sessionId);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    store.sessions.delete(sessionId);
    return null;
  }
  return session;
}

function extractBearer(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim();
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'SESSION_REQUIRED', message: 'Unlock the vault first.' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'SESSION_EXPIRED', message: 'Vault session expired or locked.' });
    return;
  }
  (req as Request & { vaultSession?: SessionRecord }).vaultSession = session;
  next();
}

function encryptMediaBuffer(raw: Buffer): { iv: Buffer; tag: Buffer; ciphertext: Buffer } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MEDIA_ENCRYPTION_KEY, iv);
  const ciphertext = Buffer.concat([cipher.update(raw), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { iv, tag, ciphertext };
}

function decryptMediaBuffer(item: EncryptedMediaItem): Buffer {
  const decipher = crypto.createDecipheriv('aes-256-gcm', MEDIA_ENCRYPTION_KEY, item.iv);
  decipher.setAuthTag(item.tag);
  return Buffer.concat([decipher.update(item.ciphertext), decipher.final()]);
}

function verifyAntiPuzzleTiles(
  board: unknown,
  gridSize: number,
  maxSolvedAllowed: number,
  minDisorder: number
): { ok: boolean; message: string } {
  const total = gridSize * gridSize;
  if (!Array.isArray(board) || board.length !== total) {
    return { ok: false, message: `Expected a ${gridSize}×${gridSize} grid of ${total} tiles.` };
  }

  const seen = new Set<number>();
  let solvedCount = 0;
  let manhattanDisorder = 0;

  for (let i = 0; i < total; i++) {
    const val = board[i];
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val >= total || seen.has(val)) {
      return { ok: false, message: 'Invalid puzzle tile arrangement.' };
    }
    seen.add(val);
    if (val === i) solvedCount += 1;
    const currentRow = Math.floor(i / gridSize);
    const currentCol = i % gridSize;
    const homeRow = Math.floor(val / gridSize);
    const homeCol = val % gridSize;
    manhattanDisorder += Math.abs(currentRow - homeRow) + Math.abs(currentCol - homeCol);
  }

  if (solvedCount > maxSolvedAllowed) {
    return {
      ok: false,
      message: `Rejected: ${solvedCount} tile(s) remain in their solved home slot. Mess up every tile!`,
    };
  }
  if (manhattanDisorder < minDisorder) {
    return {
      ok: false,
      message: `Rejected: Disorder (${manhattanDisorder}) is too close to solved. Scramble further (min ${minDisorder}).`,
    };
  }
  return { ok: true, message: 'Disorder invariant verified.' };
}

function verifyAntiPuzzleDials(dials: unknown, dialCount: number): { ok: boolean; message: string } {
  if (!Array.isArray(dials) || dials.length !== dialCount) {
    return { ok: false, message: `Expected ${dialCount} alignment dials.` };
  }
  let totalDeviation = 0;
  for (let i = 0; i < dialCount; i++) {
    const val = dials[i];
    if (typeof val !== 'number' || Number.isNaN(val) || val < 0 || val > 100) {
      return { ok: false, message: 'Invalid dial reading.' };
    }
    if (val >= 35 && val <= 65) {
      return {
        ok: false,
        message: `Dial ${i + 1} is aligned inside the center target band (35–65). Push every dial out of alignment.`,
      };
    }
    totalDeviation += Math.abs(val - 50);
  }
  if (totalDeviation < dialCount * 22) {
    return { ok: false, message: 'Dials are not sufficiently misaligned.' };
  }
  return { ok: true, message: 'Anti-alignment verified.' };
}

function verifyAntiSortList(order: unknown, expectedCount: number): { ok: boolean; message: string } {
  if (!Array.isArray(order) || order.length !== expectedCount) {
    return { ok: false, message: `Expected ${expectedCount} items.` };
  }
  const seen = new Set<number>();
  let inPlaceCount = 0;
  let displacement = 0;
  for (let i = 0; i < expectedCount; i++) {
    const val = order[i];
    if (typeof val !== 'number' || !Number.isInteger(val) || val < 0 || val >= expectedCount || seen.has(val)) {
      return { ok: false, message: 'Invalid item list.' };
    }
    seen.add(val);
    if (val === i) inPlaceCount += 1;
    displacement += Math.abs(val - i);
  }
  if (inPlaceCount > 0) {
    return {
      ok: false,
      message: `Rejected: ${inPlaceCount} item(s) are still in their original sorted position. Mess up the entire order!`,
    };
  }
  if (displacement < expectedCount) {
    return { ok: false, message: 'Order is still too close to sorted.' };
  }
  return { ok: true, message: 'Anti-sort disorder verified.' };
}

async function callGeminiWithFallback(
  apiKey: string,
  contents: string,
  systemInstruction: string,
  jsonMode: boolean
): Promise<string> {
  const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastErr: unknown = null;

  for (let idx = 0; idx < candidateModels.length; idx++) {
    const modelName = candidateModels[idx];
    const t0 = Date.now();
    try {
      const modelAi = new GoogleGenAI({
        apiKey,
        httpOptions: {
          timeout: 30000,
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
      const config: Record<string, unknown> = { systemInstruction };
      if (jsonMode) config.responseMimeType = 'application/json';
      if (modelName === 'gemini-4-hydrogen') {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      const response = await modelAi.models.generateContent({
        model: modelName,
        contents,
        config,
      });
      console.log(`[compile-prompt] ${modelName} (${jsonMode ? 'json' : 'html'}) succeeded in ${Date.now() - t0}ms`);
      return (response.text ?? '').trim();
    } catch (err) {
      lastErr = err;
      console.error(
        `[compile-prompt] ${modelName} failed in ${Date.now() - t0}ms:`,
        err instanceof Error ? err.message : err
      );
      if (idx === candidateModels.length - 1) throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Gemini unavailable.');
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '35mb' }));

  app.get('/api/vault/state', (req: Request, res: Response) => {
    const token = extractBearer(req);
    const session = token ? verifySessionToken(token) : null;
    res.json({
      configured: store.configured,
      blueprint: store.blueprint,
      activeSessionValid: Boolean(session),
      sessionExpiresAt: session?.expiresAt ?? null,
      mediaCount: store.media.length,
      consecutiveFailures: store.consecutiveFailures,
      cooldownUntil: store.cooldownUntil,
    });
  });

  app.post('/api/security/compile-prompt', async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (prompt.length < 4 || prompt.length > 1200) {
      res.status(400).json({ error: 'INVALID_PROMPT', message: 'Enter a security prompt between 4 and 1200 characters.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'GEMINI_KEY_MISSING',
        message: 'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.',
      });
      return;
    }

    try {
      const blueprintInstruction = `You compile a user's security specification into a concise JSON object for a private photo/video vault.
Build EXACTLY what the user describes.
Return ONLY valid JSON matching this shape:
{
  "systemName": "short title",
  "summary": "1-sentence summary",
  "decoyEnabled": boolean,
  "disguiseMode": "custom_scene" | "calculator" | "notes",
  "decoyTitle": "title of disguise screen",
  "decoySubtitle": "optional subtitle",
  "blocks": [{ "kind": "heading" | "paragraph" | "stat_pair" | "action_row" | "list_items", "label": "text", "secondary": "optional", "items": ["optional"] }],
  "hiddenTrigger": {
    "targetId": "decimal_dot|equals_button|clear_key|memory_label (calculator) OR footer_word|note_date|search_label (notes) OR custom_trigger (custom_scene)",
    "displayText": "exact hidden label/symbol",
    "placement": "inline_with_content" | "top_left" | "top_right" | "bottom_left" | "bottom_right" | "center",
    "action": "single_click" | "double_click" | "triple_click" | "long_press",
    "stealth": true,
    "ownerNote": "concise instruction for owner"
  },
  "levels": [
    {
      "type": "interactive_ui" | "password" | "anti_puzzle_tiles" | "anti_puzzle_dials" | "anti_sort_list" | "inverse_question" | "sequence_matrix" | "hold_cadence",
      "title": "stage title",
      "instruction": "user instruction",
      "interactiveSpec": "detailed spec if type is interactive_ui (game rules, controls, exact condition_met trigger and condition_missed trigger)",
      "interactiveTemplate": "pacman" | "custom",
      "pacmanRule": "game_over_by_ghost" | "clear_level" | "eat_ghost" | "reach_score",
      "targetScore": 1000,
      "requiredCompletions": 1,
      "streakMode": false,
      "gridSize": 3,
      "dialCount": 4,
      "sortItems": ["optional sorted list"],
      "promptQuestion": "question for inverse_question",
      "forbiddenAnswers": ["obvious answers in lowercase"],
      "requireExactCustomAnswer": false,
      "minHoldMs": 1400,
      "maxHoldMs": 2600,
      "promptProvidedSecret": "optional password/answer explicitly named in prompt"
    }
  ]
}

CRITICAL RULES:
- Use "interactive_ui" whenever the user asks for a playable game (e.g. Pac-Man, Snake, Breakout, Tic-Tac-Toe, Flappy, Minesweeper, Trivia, Piano) OR a bespoke interactive UI widget/simulator!
  - If the user asks for Pac-Man, set "interactiveTemplate": "pacman" and set "pacmanRule" accurately ("game_over_by_ghost" if losing/hitting a ghost ends a game, "clear_level" if winning/clearing all pellets, "eat_ghost" if eating a frightened ghost, "reach_score" with numeric "targetScore" if reaching a score).
  - Example: "vault stays secured under a pacman game, opens only when hitting ghost in 3 consecutive games, no other method" -> set "decoyEnabled": false, and ONE level of type "interactive_ui" with "interactiveTemplate": "pacman", "pacmanRule": "game_over_by_ghost", "requiredCompletions": 3, "streakMode": true.
  - Do NOT add extra password levels if the user explicitly said "there is no other method to open" or only specified the game/interactive UI.
- Only set "decoyEnabled": true if the user asked for a static/decoy screen with a hidden clickable button/trigger (like a 404 page, calculator, or notes app).
- For "mess up a tile/slider/list puzzle instead of solving it", use "anti_puzzle_tiles", "anti_puzzle_dials", or "anti_sort_list".
- For riddles rejecting true answers, use "inverse_question".`;

      let rawJson = await callGeminiWithFallback(
        apiKey,
        `Build the exact security system described here:\n"${prompt}"`,
        blueprintInstruction,
        true
      );
      if (!rawJson) {
        res.status(502).json({ error: 'EMPTY_RESPONSE', message: 'Compiler returned an empty blueprint.' });
        return;
      }
      if (rawJson.startsWith('```')) {
        rawJson = rawJson.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
      }

      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const blueprint = sanitizeBlueprint(parsed, prompt);

      // Step 2: Build self-contained playable HTML5/Canvas/JS interactive UI for any interactive_ui levels
      for (const lvl of blueprint.levels) {
        if (lvl.type === 'interactive_ui') {
          if (lvl.interactiveTemplate === 'pacman') {
            const pacmanHtml = buildAuthenticPacmanHtml({
              rule: lvl.pacmanRule ?? 'game_over_by_ghost',
              targetScore: lvl.targetScore,
            });
            lvl.interactiveHtml = injectStrictCsp(pacmanHtml);
            continue;
          }

          const htmlInstruction = `You build a complete, genuinely playable, self-contained single-file HTML5 + CSS + vanilla JS interactive game or UI.
Output ONLY raw HTML starting with <!doctype html>. Do NOT wrap in markdown code fences.

Design & UX requirements:
- Dark clean aesthetic matching #090d14 background, #0f1623 panel surface, #f1f5f9 text, #3b82f6 primary accent, crisp sans/monospace typography.
- Everything must work 100% locally offline with ZERO external CDNs, fonts, images, or fetch requests.
- STRICT VIEWPORT FIT: html, body must use width: 100%; height: 100%; margin: 0; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; so ALL HUD text, canvas, and controls fit 100% inside a 640x540 viewport with ZERO clipping or scrollbars!
- For games (Snake, Breakout, Minesweeper, etc.), implement REAL smooth 60fps requestAnimationFrame gameplay on <canvas> with complete graphics, walls/borders, clear entities, keyboard controls (Arrow keys + WASD + listener for parent window MEUSI_KEY messages), and touch/mouse controls.
- Clear Start / Play Again action so consecutive rounds work smoothly.
- STEALTH RULE: NEVER display hints about the secret unlock condition (such as "Secret streak 1/3") inside the game UI! Display only normal game UI.

CRITICAL HOST COMMUNICATION CONTRACT:
- Every time a round finishes or the secret condition is evaluated, notify the parent frame ONCE per round/attempt:
  - When the secret unlock condition IS met:
    window.parent.postMessage({ type: 'MEUSI_INTERACTIVE_EVENT', outcome: 'condition_met' }, '*');
  - When a round ends WITHOUT meeting the secret condition:
    window.parent.postMessage({ type: 'MEUSI_INTERACTIVE_EVENT', outcome: 'condition_missed' }, '*');
- Guard with a boolean flag \`roundReported\` reset only when starting a new round, so one collision never posts duplicate messages!`;

          let htmlOut = await callGeminiWithFallback(
            apiKey,
            `User original prompt: "${prompt}"\n\nInteractive level spec:\nTitle: ${lvl.title}\nSpec: ${lvl.interactiveSpec}\nRequired consecutive/total completions: ${lvl.requiredCompletions ?? 1} (streakMode: ${Boolean(lvl.streakMode)})`,
            htmlInstruction,
            false
          );
          if (htmlOut.startsWith('```')) {
            htmlOut = htmlOut.replace(/^```(?:html)?\s*/i, '').replace(/\s*```$/, '').trim();
          }
          if (!htmlOut || htmlOut.length < 150) {
            res.status(502).json({ error: 'EMPTY_INTERACTIVE_UI', message: 'Failed to generate playable interactive UI.' });
            return;
          }
          lvl.interactiveHtml = injectStrictCsp(htmlOut);
        }
      }

      res.json({ blueprint });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Failed to compile security prompt.';
      let cleanMsg = rawMsg;
      let statusCode = 500;
      try {
        const parsedErr = JSON.parse(rawMsg) as { error?: { code?: number; message?: string } };
        if (parsedErr.error?.message) cleanMsg = parsedErr.error.message;
        if (
          parsedErr.error?.code === 503 ||
          parsedErr.error?.code === 504 ||
          parsedErr.error?.code === 429
        ) {
          statusCode = parsedErr.error.code;
        }
      } catch {
        if (rawMsg.includes('503') || rawMsg.includes('high demand') || rawMsg.includes('UNAVAILABLE')) {
          statusCode = 503;
        } else if (rawMsg.includes('504') || rawMsg.includes('DEADLINE_EXCEEDED')) {
          statusCode = 504;
        }
      }
      res.status(statusCode).json({ error: 'COMPILE_FAILED', message: cleanMsg });
    }
  });

  app.post('/api/security/activate', (req: Request, res: Response) => {
    if (store.configured) {
      const token = extractBearer(req);
      const session = token ? verifySessionToken(token) : null;
      if (!session) {
        res.status(403).json({
          error: 'AUTH_REQUIRED_TO_RECONFIGURE',
          message: 'Unlock the current vault before modifying its security system.',
        });
        return;
      }
    }

    const body = req.body as Record<string, unknown>;
    const blueprint = body.blueprint as SecurityBlueprint | undefined;
    const credentials = (body.credentials ?? {}) as {
      passwords?: Record<string, string>;
      sequences?: Record<string, number[]>;
    };

    if (!blueprint || !Array.isArray(blueprint.levels) || blueprint.levels.length === 0 || blueprint.levels.length > 6) {
      res.status(400).json({ error: 'INVALID_BLUEPRINT', message: 'Security blueprint must include 1–6 layers.' });
      return;
    }

    const newHashedSecrets = new Map<string, HashedSecret>();
    for (const lvl of blueprint.levels) {
      if (lvl.type === 'password') {
        const pw = credentials.passwords?.[lvl.id] ?? lvl.promptProvidedSecret ?? '';
        if (typeof pw !== 'string' || pw.length < 1 || pw.length > 128) {
          res.status(400).json({
            error: 'PASSWORD_REQUIRED',
            message: `Set a password for "${lvl.title}".`,
          });
          return;
        }
        newHashedSecrets.set(lvl.id, hashSecretValue(pw));
      } else if (lvl.type === 'inverse_question' && lvl.requireExactCustomAnswer) {
        const ans = (credentials.passwords?.[lvl.id] ?? lvl.promptProvidedSecret ?? '').trim().toLowerCase();
        if (!ans) {
          res.status(400).json({
            error: 'ANSWER_REQUIRED',
            message: `Set the expected wrong/secret answer for "${lvl.title}".`,
          });
          return;
        }
        newHashedSecrets.set(lvl.id, hashSecretValue(ans));
      } else if (lvl.type === 'sequence_matrix') {
        const seq = credentials.sequences?.[lvl.id] ?? [];
        if (!Array.isArray(seq) || seq.length < 3 || seq.length > 12) {
          res.status(400).json({
            error: 'SEQUENCE_REQUIRED',
            message: `Record a pattern of 3–12 cells for "${lvl.title}".`,
          });
          return;
        }
        newHashedSecrets.set(lvl.id, hashSecretValue(JSON.stringify(seq)));
      }
      delete lvl.promptProvidedSecret;
    }

    store.configured = true;
    store.blueprint = blueprint;
    store.hashedSecrets = newHashedSecrets;
    store.attempts.clear();
    store.sessions.clear();
    store.consecutiveFailures = 0;
    store.cooldownUntil = 0;

    res.json({
      configured: true,
      blueprint: store.blueprint,
    });
  });

  app.post('/api/unlock/start', (req: Request, res: Response) => {
    if (!store.configured || !store.blueprint) {
      res.status(409).json({ error: 'NOT_CONFIGURED', message: 'Build and activate a security system first.' });
      return;
    }

    const now = Date.now();
    if (now < store.cooldownUntil) {
      res.status(429).json({
        error: 'COOLDOWN_ACTIVE',
        retryAfterMs: store.cooldownUntil - now,
        message: `Cooldown active. Wait ${Math.ceil((store.cooldownUntil - now) / 1000)}s.`,
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (store.blueprint.decoySurface.enabled) {
      const targetId = typeof body.targetId === 'string' ? body.targetId : '';
      const action = typeof body.action === 'string' ? body.action : '';
      const expected = store.blueprint.decoySurface.hiddenTrigger;
      if (targetId !== expected.targetId || action !== expected.action) {
        res.status(403).json({ error: 'TRIGGER_MISMATCH', message: 'Hidden trigger not matched.' });
        return;
      }
    }

    for (const [id, att] of store.attempts.entries()) {
      if (now > att.expiresAt) store.attempts.delete(id);
    }

    const attemptId = crypto.randomBytes(16).toString('hex');
    store.attempts.set(attemptId, {
      attemptId,
      currentStepIndex: 0,
      interactiveStreak: 0,
      expiresAt: now + 15 * 60 * 1000,
    });

    res.json({
      attemptId,
      currentStepIndex: 0,
      totalSteps: store.blueprint.levels.length,
    });
  });

  app.post('/api/unlock/verify-step', (req: Request, res: Response) => {
    if (!store.configured || !store.blueprint) {
      res.status(409).json({ error: 'NOT_CONFIGURED', message: 'Vault is not configured.' });
      return;
    }

    const now = Date.now();
    if (now < store.cooldownUntil) {
      res.status(429).json({
        error: 'COOLDOWN_ACTIVE',
        retryAfterMs: store.cooldownUntil - now,
        message: `Too many failed attempts. Wait ${Math.ceil((store.cooldownUntil - now) / 1000)}s.`,
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const attemptId = typeof body.attemptId === 'string' ? body.attemptId : '';
    const stepIndex = typeof body.stepIndex === 'number' ? body.stepIndex : -1;
    const payload = (body.payload ?? {}) as Record<string, unknown>;

    const attempt = store.attempts.get(attemptId);
    if (!attempt || now > attempt.expiresAt) {
      res.status(403).json({ error: 'ATTEMPT_INVALID', message: 'Unlock session expired. Restart from the entry screen.' });
      return;
    }

    if (stepIndex !== attempt.currentStepIndex) {
      res.status(403).json({ error: 'STEP_ORDER_VIOLATION', message: 'Security layers must be completed in order.' });
      return;
    }

    const level = store.blueprint.levels[stepIndex];
    if (!level) {
      res.status(400).json({ error: 'UNKNOWN_STEP', message: 'Invalid security layer.' });
      return;
    }

    // Special interactive_ui round-by-round streak handling (silent stealth progress)
    if (level.type === 'interactive_ui') {
      const outcome = payload.outcome;
      const required = level.requiredCompletions ?? 1;
      const streakMode = level.streakMode ?? required > 1;

      if (outcome === 'condition_missed') {
        if (streakMode) {
          attempt.interactiveStreak = 0;
        }
        res.json({
          stepPassed: false,
          unlocked: false,
          silentProgress: true,
        });
        return;
      }

      if (outcome !== 'condition_met') {
        res.status(400).json({ error: 'INVALID_EVENT', message: 'Invalid interactive event.' });
        return;
      }

      attempt.interactiveStreak += 1;
      if (attempt.interactiveStreak < required) {
        res.json({
          stepPassed: false,
          unlocked: false,
          silentProgress: true,
        });
        return;
      }

      // Required interactive streak/condition achieved!
      attempt.interactiveStreak = 0;
      attempt.currentStepIndex += 1;
      if (attempt.currentStepIndex >= store.blueprint.levels.length) {
        store.attempts.delete(attemptId);
        const sessionId = crypto.randomBytes(16).toString('hex');
        const expiresAt = now + 15 * 60 * 1000;
        store.sessions.set(sessionId, { sessionId, issuedAt: now, expiresAt });
        const sessionToken = signSessionToken(sessionId, expiresAt);
        res.json({
          stepPassed: true,
          unlocked: true,
          sessionToken,
          expiresAt,
        });
        return;
      }

      res.json({
        stepPassed: true,
        unlocked: false,
        nextStepIndex: attempt.currentStepIndex,
      });
      return;
    }

    let passed = false;
    let failReason = 'Verification failed.';

    if (level.type === 'password') {
      const submitted = typeof payload.password === 'string' ? payload.password : '';
      const stored = store.hashedSecrets.get(level.id);
      if (stored && verifySecretValue(submitted, stored)) {
        passed = true;
      } else {
        failReason = 'Incorrect password.';
      }
    } else if (level.type === 'inverse_question') {
      const submitted = typeof payload.answer === 'string' ? payload.answer.trim().toLowerCase() : '';
      if (!submitted) {
        failReason = 'Enter an answer.';
      } else if (level.forbiddenAnswers?.includes(submitted)) {
        failReason = 'Correct/logical answers are rejected here — you must give an intentional wrong or secret answer!';
      } else if (level.requireExactCustomAnswer) {
        const stored = store.hashedSecrets.get(level.id);
        if (stored && verifySecretValue(submitted, stored)) {
          passed = true;
        } else {
          failReason = 'Wrong answer did not match your configured secret response.';
        }
      } else {
        passed = true;
      }
    } else if (level.type === 'sequence_matrix') {
      const seq = Array.isArray(payload.sequence) ? payload.sequence : [];
      const stored = store.hashedSecrets.get(level.id);
      if (stored && verifySecretValue(JSON.stringify(seq), stored)) {
        passed = true;
      } else {
        failReason = 'Spatial matrix sequence did not match.';
      }
    } else if (level.type === 'anti_puzzle_tiles') {
      const check = verifyAntiPuzzleTiles(
        payload.board,
        level.gridSize ?? 3,
        level.maxSolvedTilesAllowed ?? 0,
        level.minDisorder ?? 10
      );
      passed = check.ok;
      failReason = check.message;
    } else if (level.type === 'anti_puzzle_dials') {
      const check = verifyAntiPuzzleDials(payload.dials, level.dialCount ?? 4);
      passed = check.ok;
      failReason = check.message;
    } else if (level.type === 'anti_sort_list') {
      const check = verifyAntiSortList(payload.order, (level.sortItems ?? []).length || 6);
      passed = check.ok;
      failReason = check.message;
    } else if (level.type === 'hold_cadence') {
      const durationMs = typeof payload.durationMs === 'number' ? payload.durationMs : 0;
      const minMs = level.minHoldMs ?? 1400;
      const maxMs = level.maxHoldMs ?? 2600;
      if (durationMs >= minMs && durationMs <= maxMs) {
        passed = true;
      } else {
        failReason = `Held for ${Math.round(durationMs)}ms (required window: ${minMs}ms–${maxMs}ms).`;
      }
    }

    if (!passed) {
      store.consecutiveFailures += 1;
      if (store.consecutiveFailures >= 6) {
        store.cooldownUntil = now + 15000;
      } else if (store.consecutiveFailures >= 3) {
        store.cooldownUntil = now + 5000;
      }
      res.status(403).json({
        error: 'STEP_FAILED',
        message: failReason,
        consecutiveFailures: store.consecutiveFailures,
        cooldownUntil: store.cooldownUntil,
      });
      return;
    }

    store.consecutiveFailures = 0;
    store.cooldownUntil = 0;
    attempt.currentStepIndex += 1;

    if (attempt.currentStepIndex >= store.blueprint.levels.length) {
      store.attempts.delete(attemptId);
      const sessionId = crypto.randomBytes(16).toString('hex');
      const expiresAt = now + 15 * 60 * 1000;
      store.sessions.set(sessionId, { sessionId, issuedAt: now, expiresAt });
      const sessionToken = signSessionToken(sessionId, expiresAt);
      res.json({
        stepPassed: true,
        unlocked: true,
        sessionToken,
        expiresAt,
      });
      return;
    }

    res.json({
      stepPassed: true,
      unlocked: false,
      nextStepIndex: attempt.currentStepIndex,
    });
  });

  app.post('/api/vault/lock', requireAuth, (req: Request, res: Response) => {
    const session = (req as Request & { vaultSession?: SessionRecord }).vaultSession;
    if (session) store.sessions.delete(session.sessionId);
    res.json({ locked: true });
  });

  app.get('/api/media', requireAuth, (_req: Request, res: Response) => {
    const list = store.media.map((m) => ({
      id: m.id,
      name: m.name,
      mimeType: m.mimeType,
      kind: m.kind,
      sizeBytes: m.sizeBytes,
      note: m.note,
      createdAt: m.createdAt,
    }));
    res.json({ items: list });
  });

  app.post('/api/media', requireAuth, (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const dataBase64 = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 240) : '';

    if (!name || (!mimeType.startsWith('image/') && !mimeType.startsWith('video/'))) {
      res.status(400).json({ error: 'INVALID_MEDIA_TYPE', message: 'Only image and video files are supported.' });
      return;
    }
    if (!dataBase64) {
      res.status(400).json({ error: 'EMPTY_MEDIA', message: 'No file data provided.' });
      return;
    }

    const rawBuffer = Buffer.from(dataBase64, 'base64');
    if (rawBuffer.length === 0 || rawBuffer.length > 25 * 1024 * 1024) {
      res.status(400).json({ error: 'FILE_TOO_LARGE', message: 'File must be between 1 byte and 25 MB.' });
      return;
    }

    const encrypted = encryptMediaBuffer(rawBuffer);
    const item: EncryptedMediaItem = {
      id: crypto.randomUUID(),
      name,
      mimeType,
      kind: mimeType.startsWith('video/') ? 'video' : 'image',
      sizeBytes: rawBuffer.length,
      note,
      createdAt: Date.now(),
      ...encrypted,
    };

    store.media.unshift(item);

    res.status(201).json({
      id: item.id,
      name: item.name,
      mimeType: item.mimeType,
      kind: item.kind,
      sizeBytes: item.sizeBytes,
      note: item.note,
      createdAt: item.createdAt,
    });
  });

  app.get('/api/media/:id/content', requireAuth, (req: Request, res: Response) => {
    const item = store.media.find((m) => m.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Media item not found.' });
      return;
    }
    const raw = decryptMediaBuffer(item);
    res.setHeader('Content-Type', item.mimeType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(raw);
  });

  app.delete('/api/media/:id', requireAuth, (req: Request, res: Response) => {
    const before = store.media.length;
    store.media = store.media.filter((m) => m.id !== req.params.id);
    if (store.media.length === before) {
      res.status(404).json({ error: 'NOT_FOUND', message: 'Media item not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`meu'si personalized vault server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
