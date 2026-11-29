import { ArrowDown, ArrowUp, Eye, EyeOff, Lock, Play, Sparkles, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  CredentialDraft,
  SecurityBlueprint,
  TriggerAction,
  TriggerPlacement,
} from '../types/vault';

interface SecurityArchitectViewProps {
  existingBlueprint: SecurityBlueprint | null;
  sessionToken: string | null;
  onActivated: (blueprint: SecurityBlueprint) => Promise<void>;
}

export function SecurityArchitectView({
  existingBlueprint,
  sessionToken,
  onActivated,
}: SecurityArchitectViewProps) {
  const [promptInput, setPromptInput] = useState(existingBlueprint?.sourcePrompt ?? '');
  const [blueprint, setBlueprint] = useState<SecurityBlueprint | null>(existingBlueprint);
  const [credentials, setCredentials] = useState<CredentialDraft>({
    passwords: {},
    sequences: {},
  });
  const [compiling, setCompiling] = useState(false);
  const [activating, setActivating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCompilePrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = promptInput.trim();
    if (text.length < 4) {
      setErrorMsg('Enter your prompt describing the security system you want to build.');
      return;
    }

    setCompiling(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/security/compile-prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: text }),
      });
      const data = (await res.json()) as {
        blueprint?: SecurityBlueprint;
        error?: string;
        message?: string;
      };
      if (!res.ok || !data.blueprint) {
        throw new Error(data.message || data.error || 'Failed to build security system from prompt.');
      }

      const initialPasswords: Record<string, string> = {};
      for (const lvl of data.blueprint.levels) {
        if (lvl.promptProvidedSecret) {
          initialPasswords[lvl.id] = lvl.promptProvidedSecret;
        }
      }

      setBlueprint(data.blueprint);
      setCredentials({ passwords: initialPasswords, sequences: {} });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Prompt compilation failed.');
    } finally {
      setCompiling(false);
    }
  };

  const moveLevel = (idx: number, dir: -1 | 1) => {
    if (!blueprint) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= blueprint.levels.length) return;
    setBlueprint((prev) => {
      if (!prev) return prev;
      const next = [...prev.levels];
      const temp = next[idx];
      next[idx] = next[nextIdx];
      next[nextIdx] = temp;
      return { ...prev, levels: next };
    });
  };

  const removeLevel = (id: string) => {
    if (!blueprint || blueprint.levels.length <= 1) return;
    setBlueprint((prev) =>
      prev ? { ...prev, levels: prev.levels.filter((l) => l.id !== id) } : prev
    );
  };

  const handleActivate = async () => {
    if (!blueprint) return;
    setErrorMsg(null);
    setActivating(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (sessionToken) {
        headers.Authorization = `Bearer ${sessionToken}`;
      }
      const res = await fetch('/api/security/activate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ blueprint, credentials }),
      });
      const data = (await res.json()) as {
        configured?: boolean;
        blueprint?: SecurityBlueprint;
        error?: string;
        message?: string;
      };
      if (!res.ok || !data.blueprint) {
        throw new Error(data.message || data.error || 'Failed to activate security system.');
      }
      await onActivated(data.blueprint);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Activation error.');
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="max-w-[1080px] mx-auto space-y-8">
      <div className="border-b border-slate-800 pb-5">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-50 tracking-tight">
          Custom Security System Builder
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Enter your prompt below to generate the exact lock screen, hidden trigger, and security layers for your photo and video vault.
        </p>
      </div>

      {/* Prompt Input Form — zero presets or suggestions */}
      <form
        onSubmit={handleCompilePrompt}
        className="bg-[#0f1623] border border-slate-800 rounded-lg p-6 space-y-4"
      >
        <label htmlFor="security-prompt" className="block text-sm font-semibold text-slate-100">
          Security Specification Prompt
        </label>

        <textarea
          id="security-prompt"
          rows={4}
          value={promptInput}
          onChange={(e) => setPromptInput(e.target.value)}
          placeholder="Describe the exact security system you want to build..."
          className="w-full px-4 py-3 text-sm bg-[#090d14] border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 resize-none"
        />

        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={compiling || promptInput.trim().length < 4}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed text-white rounded-md transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            {compiling ? 'Building Security System…' : 'Build Security System'}
          </button>
        </div>
      </form>

      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 rounded-md px-4 py-3 text-sm text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Compiled Blueprint Review & Credential Binding */}
      {blueprint && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Decoy / Entry Surface Built From Prompt */}
          <section className="lg:col-span-5 bg-[#0f1623] border border-slate-800 rounded-lg p-6 space-y-5">
            <div className="pb-4 border-b border-slate-800">
              <div className="text-xs text-slate-400">Compiled Entry Screen</div>
              <h2 className="font-display text-lg font-semibold text-slate-100 mt-0.5">
                {blueprint.systemName}
              </h2>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                {blueprint.summary}
              </p>
            </div>

            {blueprint.decoySurface.enabled ? (
              <div className="space-y-4">
                <div className="bg-[#090d14] border border-slate-800 rounded-md p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Disguise Screen</span>
                    <span className="text-slate-100 font-medium">
                      {blueprint.decoySurface.decoyTitle}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Hidden Trigger</span>
                    <span className="font-mono text-slate-100">
                      &quot;{blueprint.decoySurface.hiddenTrigger.displayText}&quot;
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Trigger Placement
                  </label>
                  <select
                    value={blueprint.decoySurface.hiddenTrigger.placement}
                    onChange={(e) =>
                      setBlueprint((prev) =>
                        prev
                          ? {
                              ...prev,
                              decoySurface: {
                                ...prev.decoySurface,
                                hiddenTrigger: {
                                  ...prev.decoySurface.hiddenTrigger,
                                  placement: e.target.value as TriggerPlacement,
                                },
                              },
                            }
                          : prev
                      )
                    }
                    className="w-full px-3 py-2 text-xs bg-[#090d14] border border-slate-700 rounded-md text-slate-100"
                  >
                    <option value="bottom_right">Bottom Right</option>
                    <option value="bottom_left">Bottom Left</option>
                    <option value="top_right">Top Right</option>
                    <option value="top_left">Top Left</option>
                    <option value="inline_with_content">Inside Content</option>
                    <option value="center">Center</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-300">
                    Trigger Action
                  </label>
                  <select
                    value={blueprint.decoySurface.hiddenTrigger.action}
                    onChange={(e) =>
                      setBlueprint((prev) =>
                        prev
                          ? {
                              ...prev,
                              decoySurface: {
                                ...prev.decoySurface,
                                hiddenTrigger: {
                                  ...prev.decoySurface.hiddenTrigger,
                                  action: e.target.value as TriggerAction,
                                },
                              },
                            }
                          : prev
                      )
                    }
                    className="w-full px-3 py-2 text-xs bg-[#090d14] border border-slate-700 rounded-md text-slate-100"
                  >
                    <option value="single_click">Single-Click</option>
                    <option value="double_click">Double-Click</option>
                    <option value="triple_click">Triple-Click</option>
                    <option value="long_press">Long-Press (~1.4s)</option>
                  </select>
                </div>

                <div className="bg-[#090d14] border border-slate-800 rounded-md p-3.5 text-xs text-slate-300 space-y-1">
                  <div className="font-medium text-slate-100 flex items-center gap-1.5">
                    <EyeOff className="w-3.5 h-3.5 text-blue-400" />
                    How To Open Your Lock Screen
                  </div>
                  <p className="text-slate-400 leading-relaxed">
                    {blueprint.decoySurface.hiddenTrigger.ownerNote}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-400 leading-relaxed">
                {blueprint.levels[0]?.type === 'interactive_ui'
                  ? 'Standalone Interactive Lock: Locking the vault renders the generated interactive UI directly with no outer vault hints.'
                  : 'Direct Entry: Locking the vault opens directly to Layer 1 without a disguise screen.'}
              </p>
            )}
          </section>

          {/* Compiled Verification Layers */}
          <section className="lg:col-span-7 bg-[#0f1623] border border-slate-800 rounded-lg p-6 space-y-5">
            <div className="pb-4 border-b border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-100">
                  Compiled Security Layers ({blueprint.levels.length})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Confirm your secret credentials before activating the lock
                </p>
              </div>
            </div>

            <div className="space-y-4">
              {blueprint.levels.map((lvl, idx) => (
                <div
                  key={lvl.id}
                  className="bg-[#090d14] border border-slate-800 rounded-md p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-400 font-mono">
                        Layer {idx + 1} · {lvl.type.replaceAll('_', ' ')}
                      </div>
                      <div className="font-medium text-sm text-slate-100 mt-0.5">
                        {lvl.title}
                      </div>
                      <p className="text-xs text-slate-400 mt-1">{lvl.instruction}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveLevel(idx, -1)}
                        aria-label="Move layer up"
                        className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === blueprint.levels.length - 1}
                        onClick={() => moveLevel(idx, 1)}
                        aria-label="Move layer down"
                        className="p-1 text-slate-400 hover:text-slate-100 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={blueprint.levels.length <= 1}
                        onClick={() => removeLevel(lvl.id)}
                        aria-label="Remove layer"
                        className="p-1 text-slate-400 hover:text-red-400 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {lvl.type === 'password' && (
                    <div className="space-y-1.5">
                      <label className="block text-xs text-slate-300">
                        Secret Password / PIN
                      </label>
                      <input
                        type="password"
                        value={credentials.passwords[lvl.id] ?? ''}
                        onChange={(e) =>
                          setCredentials((prev) => ({
                            ...prev,
                            passwords: { ...prev.passwords, [lvl.id]: e.target.value },
                          }))
                        }
                        placeholder="Enter secret password"
                        className="w-full px-3 py-2 text-xs bg-[#0f1623] border border-slate-700 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  )}

                  {lvl.type === 'inverse_question' && (
                    <div className="space-y-2">
                      <div className="text-xs text-slate-300">
                        Question: <span className="text-slate-100">{lvl.promptQuestion}</span>
                      </div>
                      {lvl.requireExactCustomAnswer && (
                        <input
                          type="text"
                          value={credentials.passwords[lvl.id] ?? ''}
                          onChange={(e) =>
                            setCredentials((prev) => ({
                              ...prev,
                              passwords: { ...prev.passwords, [lvl.id]: e.target.value },
                            }))
                          }
                          placeholder="Enter exact wrong/secret answer to accept"
                          className="w-full px-3 py-2 text-xs bg-[#0f1623] border border-slate-700 rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                        />
                      )}
                    </div>
                  )}

                  {lvl.type === 'sequence_matrix' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-300">
                          Tap Secret 4×4 Pattern ({(credentials.sequences[lvl.id] ?? []).length} taps)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setCredentials((prev) => ({
                              ...prev,
                              sequences: { ...prev.sequences, [lvl.id]: [] },
                            }))
                          }
                          className="text-slate-400 hover:text-slate-200 underline cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 max-w-[240px]">
                        {Array.from({ length: 16 }, (_, cellIdx) => {
                          const seq = credentials.sequences[lvl.id] ?? [];
                          const count = seq.filter((s) => s === cellIdx).length;
                          return (
                            <button
                              key={cellIdx}
                              type="button"
                              onClick={() =>
                                setCredentials((prev) => {
                                  const current = prev.sequences[lvl.id] ?? [];
                                  if (current.length >= 12) return prev;
                                  return {
                                    ...prev,
                                    sequences: {
                                      ...prev.sequences,
                                      [lvl.id]: [...current, cellIdx],
                                    },
                                  };
                                })
                              }
                              className={`h-9 rounded text-[11px] font-mono border cursor-pointer ${
                                count > 0
                                  ? 'bg-blue-600/25 border-blue-500 text-blue-200'
                                  : 'bg-[#0f1623] border-slate-800 text-slate-500 hover:border-slate-600'
                              }`}
                            >
                              {count > 0 ? `×${count}` : cellIdx + 1}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {lvl.type === 'interactive_ui' && (
                    <InteractiveUiPreviewBlock
                      title={lvl.title}
                      interactiveSpec={lvl.interactiveSpec}
                      requiredCompletions={lvl.requiredCompletions ?? 1}
                      streakMode={Boolean(lvl.streakMode)}
                      interactiveHtml={lvl.interactiveHtml ?? ''}
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="pt-4 border-t border-slate-800 flex items-center justify-end">
              <button
                type="button"
                disabled={activating}
                onClick={() => void handleActivate()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white rounded-md transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                {activating ? 'Activating…' : 'Activate & Lock Vault'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function InteractiveUiPreviewBlock({
  title,
  interactiveSpec,
  requiredCompletions,
  streakMode,
  interactiveHtml,
}: {
  title: string;
  interactiveSpec?: string;
  requiredCompletions: number;
  streakMode: boolean;
  interactiveHtml: string;
}) {
  const [showPreview, setShowPreview] = useState(true);
  const [previewStreak, setPreviewStreak] = useState(0);
  const [lastOutcome, setLastOutcome] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!iframeRef.current || event.source !== iframeRef.current.contentWindow) return;
      const data = event.data as { type?: unknown; outcome?: unknown } | null;
      if (!data || typeof data !== 'object' || data.type !== 'MEUSI_INTERACTIVE_EVENT') return;
      if (data.outcome === 'condition_met') {
        setLastOutcome('Unlock condition met');
        setPreviewStreak((prev) => prev + 1);
      } else if (data.outcome === 'condition_missed') {
        setLastOutcome(streakMode ? 'Condition missed — streak reset' : 'Condition missed');
        if (streakMode) setPreviewStreak(0);
      }
    };

    const forwardKeyDown = (e: KeyboardEvent) => {
      if (!showPreview) return;
      const activeTag = document.activeElement?.tagName;
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') return;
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
  }, [streakMode, showPreview]);

  return (
    <div className="space-y-3 pt-1">
      {interactiveSpec && (
        <div className="bg-[#0f1623] border border-slate-800 rounded p-3 text-xs text-slate-300 leading-relaxed">
          <div className="text-[11px] font-medium text-slate-400 mb-1">Compiled Interactive Rules</div>
          {interactiveSpec}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="font-mono tabular-nums text-slate-300">
          Unlock Trigger: {requiredCompletions}{' '}
          {streakMode ? 'consecutive' : 'total'} completion{requiredCompletions > 1 ? 's' : ''}
        </div>
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0f1623] hover:bg-slate-800 border border-slate-700 text-slate-200 rounded cursor-pointer"
        >
          {showPreview ? <Eye className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {showPreview ? 'Hide Test Preview' : 'Test Interactive UI'}
        </button>
      </div>

      {showPreview && interactiveHtml && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums px-1">
            <span>
              Test Streak: {previewStreak}/{requiredCompletions}
            </span>
            <span>{lastOutcome ?? 'Play or interact below to test trigger signal'}</span>
          </div>
          <iframe
            ref={iframeRef}
            sandbox="allow-scripts"
            srcDoc={interactiveHtml}
            title={`${title} Preview`}
            className="w-full h-[min(580px,74vh)] rounded-md border border-slate-800 bg-[#000000] block"
          />
        </div>
      )}
    </div>
  );
}
