import { ArrowDown, ArrowLeft, ArrowUp, Fingerprint, Lock, RotateCcw, ShieldAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SecurityBlueprint, SecurityLevelConfig } from '../types/vault';

interface SecurityChallengesProps {
  blueprint: SecurityBlueprint;
  attemptId: string;
  onUnlocked: (sessionToken: string, expiresAt: number) => void;
  onBackToDecoy: () => void;
  onRestartAttempt: () => void;
}

export function SecurityChallenges({
  blueprint,
  attemptId,
  onUnlocked,
  onBackToDecoy,
  onRestartAttempt,
}: SecurityChallengesProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentLevel = blueprint.levels[stepIndex];
  const isStealthStandaloneInteractive =
    blueprint.levels.length === 1 &&
    currentLevel?.type === 'interactive_ui' &&
    !blueprint.decoySurface.enabled;

  const submitStagePayload = async (payload: Record<string, unknown>) => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/unlock/verify-step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attemptId,
          stepIndex,
          payload,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        message?: string;
        unlocked?: boolean;
        silentProgress?: boolean;
        sessionToken?: string;
        expiresAt?: number;
        nextStepIndex?: number;
      };
      if (!res.ok) {
        if (data.error === 'ATTEMPT_INVALID') {
          onRestartAttempt();
          return;
        }
        setErrorMsg(data.message || 'Verification failed.');
        return;
      }

      if (data.unlocked && data.sessionToken && data.expiresAt) {
        onUnlocked(data.sessionToken, data.expiresAt);
        return;
      }

      if (data.silentProgress) {
        return;
      }

      if (typeof data.nextStepIndex === 'number') {
        setStepIndex(data.nextStepIndex);
      }
    } catch {
      setErrorMsg('Network error verifying security layer.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!currentLevel) return null;

  if (isStealthStandaloneInteractive) {
    const isPacman = currentLevel.interactiveTemplate === 'pacman';
    return (
      <div
        className={`min-h-screen ${
          isPacman ? 'bg-[#000000]' : 'bg-[#090d14]'
        } flex items-center justify-center p-2 sm:p-4`}
      >
        <div className={`w-full ${isPacman ? 'max-w-[560px]' : 'max-w-[700px]'}`}>
          <InteractiveUiStage
            title={currentLevel.title}
            interactiveHtml={currentLevel.interactiveHtml ?? ''}
            stealthBorderless={isPacman}
            onSubmit={submitStagePayload}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#090d14] flex items-center justify-center p-6">
      <div
        className={`w-full ${
          currentLevel.type === 'interactive_ui' ? 'max-w-[700px]' : 'max-w-[560px]'
        } bg-[#0f1623] border border-slate-800 rounded-xl p-6 sm:p-7 space-y-6`}
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div>
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              Layer {stepIndex + 1} of {blueprint.levels.length} · {blueprint.systemName}
            </div>
            <h1 className="font-display text-xl font-bold text-slate-50 mt-1">
              {currentLevel.title}
            </h1>
          </div>
          {blueprint.decoySurface.enabled && (
            <button
              type="button"
              onClick={onBackToDecoy}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Return
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {blueprint.levels.map((lvl, idx) => (
            <div
              key={lvl.id}
              className={`h-1.5 flex-1 rounded-sm ${
                idx < stepIndex
                  ? 'bg-emerald-500'
                  : idx === stepIndex
                    ? 'bg-blue-500'
                    : 'bg-slate-800'
              }`}
            />
          ))}
        </div>

        {currentLevel.type !== 'interactive_ui' && (
          <p className="text-sm text-slate-300 leading-relaxed">
            {currentLevel.instruction}
          </p>
        )}

        {errorMsg && (
          <div className="bg-red-950/40 border border-red-800/70 rounded-md px-4 py-3 flex items-start gap-2.5 text-xs text-red-200">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <StageRenderer
          key={currentLevel.id}
          level={currentLevel}
          submitting={submitting}
          onSubmit={submitStagePayload}
        />
      </div>
    </div>
  );
}

function StageRenderer({
  level,
  submitting,
  onSubmit,
}: {
  level: SecurityLevelConfig;
  submitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  if (level.type === 'interactive_ui') {
    return (
      <InteractiveUiStage
        title={level.title}
        interactiveHtml={level.interactiveHtml ?? ''}
        onSubmit={onSubmit}
      />
    );
  }
  if (level.type === 'password') {
    return <PasswordStage submitting={submitting} onSubmit={onSubmit} />;
  }
  if (level.type === 'inverse_question') {
    return (
      <InverseQuestionStage
        question={level.promptQuestion ?? 'Enter your intentional wrong answer.'}
        submitting={submitting}
        onSubmit={onSubmit}
      />
    );
  }
  if (level.type === 'anti_puzzle_tiles') {
    return (
      <AntiPuzzleTilesStage
        gridSize={level.gridSize ?? 3}
        minDisorder={level.minDisorder ?? 10}
        submitting={submitting}
        onSubmit={onSubmit}
      />
    );
  }
  if (level.type === 'anti_puzzle_dials') {
    return (
      <AntiPuzzleDialsStage
        dialCount={level.dialCount ?? 4}
        submitting={submitting}
        onSubmit={onSubmit}
      />
    );
  }
  if (level.type === 'anti_sort_list') {
    return (
      <AntiSortListStage
        items={level.sortItems ?? ['01', '02', '03', '04', '05', '06']}
        submitting={submitting}
        onSubmit={onSubmit}
      />
    );
  }
  if (level.type === 'sequence_matrix') {
    return <SequenceMatrixStage submitting={submitting} onSubmit={onSubmit} />;
  }
  return (
    <HoldCadenceStage
      minHoldMs={level.minHoldMs ?? 1400}
      maxHoldMs={level.maxHoldMs ?? 2600}
      submitting={submitting}
      onSubmit={onSubmit}
    />
  );
}

function InteractiveUiStage({
  title,
  interactiveHtml,
  stealthBorderless = false,
  onSubmit,
}: {
  title: string;
  interactiveHtml: string;
  stealthBorderless?: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;

  useEffect(() => {
    iframeRef.current?.focus();

    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = event.data as { type?: unknown; outcome?: unknown } | null;
      if (!data || typeof data !== 'object' || data.type !== 'MEUSI_INTERACTIVE_EVENT') return;
      if (data.outcome === 'condition_met' || data.outcome === 'condition_missed') {
        void onSubmitRef.current({ outcome: data.outcome });
      }
    };

    const forwardKeyDown = (e: KeyboardEvent) => {
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Enter', 'w', 'a', 's', 'd', 'W', 'A', 'S', 'D'].includes(
          e.key
        )
      ) {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
          e.preventDefault();
        }
        iframeRef.current?.contentWindow?.postMessage({ type: 'MEUSI_KEY', key: e.key }, '*');
      }
    };

    window.addEventListener('message', handleMessage);
    window.addEventListener('keydown', forwardKeyDown);
    return () => {
      window.removeEventListener('message', handleMessage);
      window.removeEventListener('keydown', forwardKeyDown);
    };
  }, []);

  if (!interactiveHtml) {
    return (
      <div className="bg-[#0f1623] border border-slate-800 rounded-xl p-6 text-sm text-slate-400">
        Interactive security interface is not available.
      </div>
    );
  }

  return (
    <iframe
      ref={iframeRef}
      sandbox="allow-scripts"
      srcDoc={interactiveHtml}
      title={title}
      className={`w-full h-[min(640px,88vh)] block ${
        stealthBorderless
          ? 'border-0 bg-[#000000]'
          : 'rounded-xl border border-slate-800 bg-[#090d14]'
      }`}
    />
  );
}

function PasswordStage({
  submitting,
  onSubmit,
}: {
  submitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [password, setPassword] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void onSubmit({ password });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <input
        type="password"
        autoFocus
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Enter password"
        className="w-full px-4 py-3 text-sm bg-[#090d14] border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
      />
      <button
        type="submit"
        disabled={submitting || !password}
        className="w-full py-2.5 px-4 text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white rounded-md transition-colors cursor-pointer"
      >
        {submitting ? 'Checking…' : 'Verify Layer'}
      </button>
    </form>
  );
}

function InverseQuestionStage({
  question,
  submitting,
  onSubmit,
}: {
  question: string;
  submitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [answer, setAnswer] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void onSubmit({ answer });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="bg-[#090d14] border border-slate-800 rounded-md p-4 text-sm font-medium text-slate-100">
        {question}
      </div>
      <input
        type="text"
        autoFocus
        required
        value={answer}
        onChange={(e) => setAnswer(e.target.value)}
        placeholder="Enter your response"
        className="w-full px-4 py-3 text-sm bg-[#090d14] border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
      />
      <button
        type="submit"
        disabled={submitting || !answer.trim()}
        className="w-full py-2.5 px-4 text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white rounded-md transition-colors cursor-pointer"
      >
        {submitting ? 'Checking…' : 'Submit Answer'}
      </button>
    </form>
  );
}

function AntiPuzzleTilesStage({
  gridSize,
  minDisorder,
  submitting,
  onSubmit,
}: {
  gridSize: number;
  minDisorder: number;
  submitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const total = gridSize * gridSize;
  const createSolvedBoard = () => Array.from({ length: total }, (_, i) => i);
  const [board, setBoard] = useState<number[]>(createSolvedBoard);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const handleTileClick = (idx: number) => {
    if (selectedIdx === null) {
      setSelectedIdx(idx);
      return;
    }
    if (selectedIdx === idx) {
      setSelectedIdx(null);
      return;
    }
    setBoard((prev) => {
      const next = [...prev];
      const temp = next[selectedIdx];
      next[selectedIdx] = next[idx];
      next[idx] = temp;
      return next;
    });
    setSelectedIdx(null);
  };

  let solvedCount = 0;
  let disorder = 0;
  for (let i = 0; i < total; i++) {
    const val = board[i];
    if (val === i) solvedCount += 1;
    disorder +=
      Math.abs(Math.floor(i / gridSize) - Math.floor(val / gridSize)) +
      Math.abs((i % gridSize) - (val % gridSize));
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
        <span>
          Solved home tiles: {solvedCount}/{total}
        </span>
        <span>
          Disorder: {disorder} (min {minDisorder})
        </span>
      </div>

      <div
        className="grid gap-2.5 bg-[#090d14] border border-slate-800 rounded-lg p-3"
        style={{ gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))` }}
      >
        {board.map((tileVal, idx) => {
          const isHome = tileVal === idx;
          const isSelected = selectedIdx === idx;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleTileClick(idx)}
              className={`h-16 rounded-md font-mono text-lg font-semibold tabular-nums transition-colors cursor-pointer border ${
                isSelected
                  ? 'bg-blue-600 border-blue-400 text-white'
                  : isHome
                    ? 'bg-slate-800/70 border-slate-700 text-slate-300 hover:bg-slate-800'
                    : 'bg-[#172133] border-blue-500/40 text-blue-200 hover:bg-[#1e2b42]'
              }`}
            >
              {tileVal + 1}
            </button>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            setBoard(createSolvedBoard());
            setSelectedIdx(null);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-md cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Solved
        </button>

        <button
          type="button"
          disabled={submitting}
          onClick={() => void onSubmit({ board })}
          className="flex-1 py-2.5 px-4 text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white rounded-md transition-colors cursor-pointer"
        >
          {submitting ? 'Checking…' : 'Submit Scrambled Grid'}
        </button>
      </div>
    </div>
  );
}

function AntiPuzzleDialsStage({
  dialCount,
  submitting,
  onSubmit,
}: {
  dialCount: number;
  submitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [dials, setDials] = useState<number[]>(() => Array.from({ length: dialCount }, () => 50));

  return (
    <div className="space-y-4">
      <div className="space-y-3 bg-[#090d14] border border-slate-800 rounded-lg p-4">
        {dials.map((val, idx) => {
          const inCenterZone = val >= 35 && val <= 65;
          return (
            <div key={idx} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Dial {idx + 1}</span>
                <span
                  className={`font-mono tabular-nums ${
                    inCenterZone ? 'text-slate-400' : 'text-blue-400'
                  }`}
                >
                  {val} {inCenterZone ? '(aligned)' : '(disrupted)'}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={val}
                onChange={(e) => {
                  const nextVal = Number(e.target.value);
                  setDials((prev) => prev.map((v, i) => (i === idx ? nextVal : v)));
                }}
                className="w-full accent-blue-500 cursor-pointer"
              />
            </div>
          );
        })}
      </div>

      <button
        type="button"
        disabled={submitting}
        onClick={() => void onSubmit({ dials })}
        className="w-full py-2.5 px-4 text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white rounded-md transition-colors cursor-pointer"
      >
        {submitting ? 'Checking…' : 'Submit Misaligned Dials'}
      </button>
    </div>
  );
}

function AntiSortListStage({
  items,
  submitting,
  onSubmit,
}: {
  items: string[];
  submitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [order, setOrder] = useState<number[]>(() => items.map((_, i) => i));

  const moveItem = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= order.length) return;
    setOrder((prev) => {
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[nextIdx];
      next[nextIdx] = temp;
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2 bg-[#090d14] border border-slate-800 rounded-lg p-3">
        {order.map((origIdx, pos) => {
          const isHome = origIdx === pos;
          return (
            <div
              key={origIdx}
              className={`px-3.5 py-2.5 rounded border flex items-center justify-between gap-3 text-sm ${
                isHome
                  ? 'bg-slate-800/60 border-slate-700 text-slate-300'
                  : 'bg-[#172133] border-blue-500/40 text-blue-100'
              }`}
            >
              <span className="font-mono">{items[origIdx]}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={pos === 0}
                  onClick={() => moveItem(pos, -1)}
                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={pos === order.length - 1}
                  onClick={() => moveItem(pos, 1)}
                  className="p-1 text-slate-400 hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        disabled={submitting}
        onClick={() => void onSubmit({ order })}
        className="w-full py-2.5 px-4 text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white rounded-md transition-colors cursor-pointer"
      >
        {submitting ? 'Checking…' : 'Submit Disordered List'}
      </button>
    </div>
  );
}

function SequenceMatrixStage({
  submitting,
  onSubmit,
}: {
  submitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [sequence, setSequence] = useState<number[]>([]);

  const handleCellTap = (idx: number) => {
    if (sequence.length >= 12) return;
    setSequence((prev) => [...prev, idx]);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-slate-400 font-mono tabular-nums">
        <span>Tapped nodes: {sequence.length}</span>
        <button
          type="button"
          onClick={() => setSequence([])}
          className="text-slate-300 hover:text-white underline underline-offset-4 cursor-pointer"
        >
          Clear
        </button>
      </div>

      <div className="grid grid-cols-4 gap-2.5 bg-[#090d14] border border-slate-800 rounded-lg p-3">
        {Array.from({ length: 16 }, (_, idx) => {
          const hitCount = sequence.filter((s) => s === idx).length;
          return (
            <button
              key={idx}
              type="button"
              onClick={() => handleCellTap(idx)}
              className={`h-14 rounded-md font-mono text-xs border transition-colors cursor-pointer ${
                hitCount > 0
                  ? 'bg-blue-600/25 border-blue-500 text-blue-200'
                  : 'bg-[#141c2b] border-slate-800 text-slate-500 hover:border-slate-600'
              }`}
            >
              {hitCount > 0 ? `×${hitCount}` : idx + 1}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={submitting || sequence.length < 3}
        onClick={() => void onSubmit({ sequence })}
        className="w-full py-2.5 px-4 text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white rounded-md transition-colors cursor-pointer"
      >
        {submitting ? 'Checking…' : 'Verify Spatial Sequence'}
      </button>
    </div>
  );
}

function HoldCadenceStage({
  minHoldMs,
  maxHoldMs,
  submitting,
  onSubmit,
}: {
  minHoldMs: number;
  maxHoldMs: number;
  submitting: boolean;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const [holding, setHolding] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const startTimeRef = useRef<number>(0);

  useEffect(() => {
    if (!holding) return;
    const id = window.setInterval(() => {
      setElapsedMs(performance.now() - startTimeRef.current);
    }, 30);
    return () => window.clearInterval(id);
  }, [holding]);

  const handlePressStart = () => {
    if (submitting) return;
    startTimeRef.current = performance.now();
    setElapsedMs(0);
    setHolding(true);
  };

  const handlePressEnd = () => {
    if (!holding) return;
    const finalMs = performance.now() - startTimeRef.current;
    setHolding(false);
    setElapsedMs(finalMs);
    void onSubmit({ durationMs: Math.round(finalMs) });
  };

  return (
    <div className="space-y-4">
      <div className="text-xs text-slate-400 font-mono tabular-nums flex justify-between">
        <span>
          Target window: {(minHoldMs / 1000).toFixed(1)}s – {(maxHoldMs / 1000).toFixed(1)}s
        </span>
        <span>Elapsed: {(elapsedMs / 1000).toFixed(2)}s</span>
      </div>

      <button
        type="button"
        onPointerDown={handlePressStart}
        onPointerUp={handlePressEnd}
        onPointerLeave={() => {
          if (holding) handlePressEnd();
        }}
        disabled={submitting}
        className={`w-full py-8 rounded-lg border flex flex-col items-center justify-center gap-2 transition-colors select-none cursor-pointer ${
          holding
            ? 'bg-blue-600/20 border-blue-500 text-blue-100'
            : 'bg-[#090d14] border-slate-700 hover:border-slate-600 text-slate-200'
        }`}
      >
        {holding ? (
          <Fingerprint className="w-7 h-7 text-blue-400" />
        ) : (
          <Lock className="w-7 h-7 text-slate-400" />
        )}
        <span className="text-sm font-medium">
          {holding ? 'Release inside target window' : 'Press and Hold to Verify'}
        </span>
      </button>
    </div>
  );
}
