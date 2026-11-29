export type DisguiseMode = 'custom_scene' | 'calculator' | 'notes';

export type TriggerAction = 'single_click' | 'double_click' | 'triple_click' | 'long_press';

export type TriggerPlacement =
  | 'inline_with_content'
  | 'top_left'
  | 'top_right'
  | 'bottom_left'
  | 'bottom_right'
  | 'center';

export interface DecoyBlock {
  kind: 'heading' | 'paragraph' | 'stat_pair' | 'action_row' | 'list_items';
  label: string;
  secondary?: string;
  items?: string[];
}

export interface DecoySurfaceConfig {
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

export type SecurityLevelType =
  | 'password'
  | 'anti_puzzle_tiles'
  | 'anti_puzzle_dials'
  | 'anti_sort_list'
  | 'inverse_question'
  | 'sequence_matrix'
  | 'hold_cadence'
  | 'interactive_ui';

export interface SecurityLevelConfig {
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
  pacmanRule?: 'game_over_by_ghost' | 'clear_level' | 'eat_ghost' | 'reach_score';
  targetScore?: number;
  requiredCompletions?: number;
  streakMode?: boolean;
}

export interface SecurityBlueprint {
  systemName: string;
  summary: string;
  sourcePrompt: string;
  decoySurface: DecoySurfaceConfig;
  levels: SecurityLevelConfig[];
}

export interface VaultPublicState {
  configured: boolean;
  blueprint: SecurityBlueprint | null;
  activeSessionValid: boolean;
  sessionExpiresAt: number | null;
  mediaCount: number;
  consecutiveFailures: number;
  cooldownUntil: number;
}

export interface CredentialDraft {
  passwords: Record<string, string>;
  sequences: Record<string, number[]>;
}

export interface MediaItemMeta {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'video';
  sizeBytes: number;
  note: string;
  createdAt: number;
}
