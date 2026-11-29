import { Search } from 'lucide-react';
import { useRef, useState } from 'react';
import type { DecoyBlock, DecoySurfaceConfig } from '../types/vault';

interface DecoySurfaceProps {
  decoy: DecoySurfaceConfig;
  onTriggerMatched: (targetId: string, action: string) => void;
}

export function DecoySurface({ decoy, onTriggerMatched }: DecoySurfaceProps) {
  const clickTrackerRef = useRef<{ targetId: string; timestamps: number[] }>({
    targetId: '',
    timestamps: [],
  });
  const pressTimerRef = useRef<number | null>(null);

  const registerClick = (targetId: string) => {
    const expected = decoy.hiddenTrigger;
    if (expected.targetId !== targetId) return;

    if (expected.action === 'single_click') {
      onTriggerMatched(targetId, 'single_click');
      return;
    }

    const now = Date.now();
    if (clickTrackerRef.current.targetId !== targetId) {
      clickTrackerRef.current = { targetId, timestamps: [now] };
      return;
    }
    const recent = clickTrackerRef.current.timestamps.filter((t) => now - t < 1100);
    recent.push(now);
    clickTrackerRef.current.timestamps = recent;

    if (expected.action === 'double_click' && recent.length >= 2) {
      clickTrackerRef.current.timestamps = [];
      onTriggerMatched(targetId, 'double_click');
    } else if (expected.action === 'triple_click' && recent.length >= 3) {
      clickTrackerRef.current.timestamps = [];
      onTriggerMatched(targetId, 'triple_click');
    }
  };

  const startLongPress = (targetId: string) => {
    if (
      decoy.hiddenTrigger.targetId !== targetId ||
      decoy.hiddenTrigger.action !== 'long_press'
    ) {
      return;
    }
    if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
    pressTimerRef.current = window.setTimeout(() => {
      onTriggerMatched(targetId, 'long_press');
    }, 1350);
  };

  const cancelLongPress = () => {
    if (pressTimerRef.current) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };

  const bindTrigger = (targetId: string) => ({
    onClick: () => registerClick(targetId),
    onPointerDown: () => startLongPress(targetId),
    onPointerUp: cancelLongPress,
    onPointerLeave: cancelLongPress,
    onPointerCancel: cancelLongPress,
  });

  if (decoy.disguiseMode === 'calculator') {
    return <CalculatorDecoy title={decoy.decoyTitle} bindTrigger={bindTrigger} />;
  }
  if (decoy.disguiseMode === 'notes') {
    return <NotesDecoy title={decoy.decoyTitle} bindTrigger={bindTrigger} />;
  }
  return <CustomSceneDecoy decoy={decoy} bindTrigger={bindTrigger} />;
}

type BindTriggerFn = (id: string) => {
  onClick: () => void;
  onPointerDown: () => void;
  onPointerUp: () => void;
  onPointerLeave: () => void;
  onPointerCancel: () => void;
};

function CustomSceneDecoy({
  decoy,
  bindTrigger,
}: {
  decoy: DecoySurfaceConfig;
  bindTrigger: BindTriggerFn;
}) {
  const { hiddenTrigger, decoyTitle, decoySubtitle, blocks } = decoy;
  const triggerEvents = bindTrigger(hiddenTrigger.targetId);
  const [activeActionLabel, setActiveActionLabel] = useState<string | null>(null);

  const renderTriggerElement = () => {
    const isDot =
      hiddenTrigger.displayText === '.' ||
      hiddenTrigger.displayText === '•' ||
      hiddenTrigger.displayText.toLowerCase().includes('dot');

    return (
      <button
        type="button"
        {...triggerEvents}
        className={
          isDot && hiddenTrigger.stealth
            ? 'w-3 h-3 rounded-full bg-slate-800/80 hover:bg-slate-700 cursor-default select-none transition-colors'
            : hiddenTrigger.stealth
              ? 'text-xs text-slate-500 hover:text-slate-300 cursor-default select-none transition-colors'
              : 'px-3 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700 cursor-pointer select-none'
        }
        aria-label={hiddenTrigger.displayText}
      >
        {isDot && hiddenTrigger.stealth ? '' : hiddenTrigger.displayText}
      </button>
    );
  };

  return (
    <div className="min-h-screen bg-[#090d14] relative flex flex-col justify-between p-6 sm:p-10">
      {/* Top corners */}
      <div className="flex items-center justify-between min-h-6">
        <div>{hiddenTrigger.placement === 'top_left' && renderTriggerElement()}</div>
        <div>{hiddenTrigger.placement === 'top_right' && renderTriggerElement()}</div>
      </div>

      {/* Main Prompt-Generated Decoy Content */}
      <div className="w-full max-w-[680px] mx-auto my-auto bg-[#0f1623] border border-slate-800 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold text-slate-100">
            {decoyTitle}
          </h1>
          {decoySubtitle && (
            <p className="text-sm text-slate-400 leading-relaxed">{decoySubtitle}</p>
          )}
        </div>

        {blocks.length > 0 && (
          <div className="space-y-4">
            {blocks.map((block, idx) => (
              <DecoyBlockView
                key={idx}
                block={block}
                onDecoyButtonClick={(label) => setActiveActionLabel(label)}
              />
            ))}
          </div>
        )}

        {activeActionLabel && (
          <div className="text-xs text-slate-500 font-mono">
            {activeActionLabel}
          </div>
        )}

        {(hiddenTrigger.placement === 'inline_with_content' ||
          hiddenTrigger.placement === 'center') && (
          <div
            className={`pt-2 flex ${
              hiddenTrigger.placement === 'center' ? 'justify-center' : 'justify-start'
            }`}
          >
            {renderTriggerElement()}
          </div>
        )}
      </div>

      {/* Bottom corners */}
      <div className="flex items-center justify-between min-h-6">
        <div>{hiddenTrigger.placement === 'bottom_left' && renderTriggerElement()}</div>
        <div>{hiddenTrigger.placement === 'bottom_right' && renderTriggerElement()}</div>
      </div>
    </div>
  );
}

function DecoyBlockView({
  block,
  onDecoyButtonClick,
}: {
  block: DecoyBlock;
  onDecoyButtonClick: (msg: string) => void;
}) {
  if (block.kind === 'heading') {
    return (
      <div className="pt-2 border-t border-slate-800/80">
        <h2 className="text-sm font-semibold text-slate-200">{block.label}</h2>
        {block.secondary && (
          <p className="text-xs text-slate-400 mt-0.5">{block.secondary}</p>
        )}
      </div>
    );
  }
  if (block.kind === 'stat_pair') {
    return (
      <div className="bg-[#090d14] border border-slate-800 rounded-md px-4 py-3 flex items-center justify-between gap-4 text-xs">
        <span className="text-slate-400">{block.label}</span>
        <span className="font-mono text-slate-100 tabular-nums">
          {block.secondary ?? '—'}
        </span>
      </div>
    );
  }
  if (block.kind === 'action_row') {
    const actions = block.items && block.items.length > 0 ? block.items : [block.label];
    return (
      <div className="flex flex-wrap gap-2">
        {actions.map((act, i) => (
          <button
            key={i}
            type="button"
            onClick={() => onDecoyButtonClick(`${act}: no updates`)}
            className="px-3.5 py-2 text-xs font-medium bg-slate-800/80 hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-md cursor-pointer"
          >
            {act}
          </button>
        ))}
      </div>
    );
  }
  if (block.kind === 'list_items') {
    return (
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-slate-300">{block.label}</div>
        <ul className="space-y-1 text-xs text-slate-400 list-disc list-inside">
          {(block.items ?? []).map((it, i) => (
            <li key={i}>{it}</li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <p className="text-sm text-slate-300 leading-relaxed">
      {block.label}
      {block.secondary ? ` ${block.secondary}` : ''}
    </p>
  );
}

function CalculatorDecoy({
  title,
  bindTrigger,
}: {
  title: string;
  bindTrigger: BindTriggerFn;
}) {
  const [display, setDisplay] = useState('0');
  const [stored, setStored] = useState<number | null>(null);
  const [op, setOp] = useState<string | null>(null);
  const [resetNext, setResetNext] = useState(false);

  const inputDigit = (digit: string) => {
    if (resetNext) {
      setDisplay(digit);
      setResetNext(false);
    } else {
      setDisplay(display === '0' ? digit : display + digit);
    }
  };

  const dotEvents = bindTrigger('decimal_dot');
  const eqEvents = bindTrigger('equals_button');
  const clearEvents = bindTrigger('clear_key');
  const memEvents = bindTrigger('memory_label');

  const inputDot = () => {
    dotEvents.onClick();
    if (resetNext) {
      setDisplay('0.');
      setResetNext(false);
      return;
    }
    if (!display.includes('.')) {
      setDisplay(display + '.');
    }
  };

  const handleOperator = (nextOp: string) => {
    const val = parseFloat(display);
    if (stored === null) {
      setStored(val);
    } else if (op) {
      const result =
        op === '+'
          ? stored + val
          : op === '-'
            ? stored - val
            : op === '×'
              ? stored * val
              : val !== 0
                ? stored / val
                : 0;
      setStored(result);
      setDisplay(String(Number(result.toFixed(8))));
    }
    setOp(nextOp);
    setResetNext(true);
  };

  const handleEquals = () => {
    eqEvents.onClick();
    if (stored === null || !op) return;
    const val = parseFloat(display);
    const result =
      op === '+'
        ? stored + val
        : op === '-'
          ? stored - val
          : op === '×'
            ? stored * val
            : val !== 0
              ? stored / val
              : 0;
    setDisplay(String(Number(result.toFixed(8))));
    setStored(null);
    setOp(null);
    setResetNext(true);
  };

  const handleClear = () => {
    clearEvents.onClick();
    setDisplay('0');
    setStored(null);
    setOp(null);
    setResetNext(false);
  };

  return (
    <div className="min-h-screen bg-[#0b0f17] flex items-center justify-center p-6">
      <div className="w-full max-w-[360px] bg-[#121824] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between text-xs text-slate-400">
          <span className="font-medium text-slate-300">{title}</span>
          <button
            type="button"
            {...memEvents}
            className="font-mono text-[11px] text-slate-500 hover:text-slate-300 cursor-default select-none"
          >
            MC
          </button>
        </div>

        <div className="bg-[#090d14] border border-slate-800 rounded-lg px-4 py-5 text-right">
          <div className="font-mono text-xs text-slate-500 h-4 tabular-nums">
            {stored !== null && op ? `${stored} ${op}` : ''}
          </div>
          <div className="font-mono text-3xl font-semibold text-slate-50 tabular-nums truncate mt-1">
            {display}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2.5">
          <button
            type="button"
            onClick={handleClear}
            onPointerDown={clearEvents.onPointerDown}
            onPointerUp={clearEvents.onPointerUp}
            onPointerLeave={clearEvents.onPointerLeave}
            className="h-12 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-sm cursor-pointer"
          >
            C
          </button>
          <button
            type="button"
            onClick={() => setDisplay(String(-parseFloat(display)))}
            className="h-12 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-sm cursor-pointer"
          >
            +/-
          </button>
          <button
            type="button"
            onClick={() => setDisplay(String(parseFloat(display) / 100))}
            className="h-12 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium text-sm cursor-pointer"
          >
            %
          </button>
          <button
            type="button"
            onClick={() => handleOperator('÷')}
            className="h-12 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 font-medium text-base cursor-pointer"
          >
            ÷
          </button>

          {['7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => inputDigit(d)}
              className="h-12 rounded-lg bg-[#192131] hover:bg-[#222c40] text-slate-100 font-mono text-base cursor-pointer"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleOperator('×')}
            className="h-12 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 font-medium text-base cursor-pointer"
          >
            ×
          </button>

          {['4', '5', '6'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => inputDigit(d)}
              className="h-12 rounded-lg bg-[#192131] hover:bg-[#222c40] text-slate-100 font-mono text-base cursor-pointer"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleOperator('-')}
            className="h-12 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 font-medium text-base cursor-pointer"
          >
            -
          </button>

          {['1', '2', '3'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => inputDigit(d)}
              className="h-12 rounded-lg bg-[#192131] hover:bg-[#222c40] text-slate-100 font-mono text-base cursor-pointer"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => handleOperator('+')}
            className="h-12 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 font-medium text-base cursor-pointer"
          >
            +
          </button>

          <button
            type="button"
            onClick={() => inputDigit('0')}
            className="col-span-2 h-12 rounded-lg bg-[#192131] hover:bg-[#222c40] text-slate-100 font-mono text-base cursor-pointer"
          >
            0
          </button>
          <button
            type="button"
            onClick={inputDot}
            onPointerDown={dotEvents.onPointerDown}
            onPointerUp={dotEvents.onPointerUp}
            onPointerLeave={dotEvents.onPointerLeave}
            className="h-12 rounded-lg bg-[#192131] hover:bg-[#222c40] text-slate-100 font-mono text-lg cursor-pointer"
          >
            .
          </button>
          <button
            type="button"
            onClick={handleEquals}
            onPointerDown={eqEvents.onPointerDown}
            onPointerUp={eqEvents.onPointerUp}
            onPointerLeave={eqEvents.onPointerLeave}
            className="h-12 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-lg cursor-pointer"
          >
            =
          </button>
        </div>
      </div>
    </div>
  );
}

function NotesDecoy({
  title,
  bindTrigger,
}: {
  title: string;
  bindTrigger: BindTriggerFn;
}) {
  const [noteText, setNoteText] = useState(
    'Weekly groceries:\n- Oat milk\n- Sourdough loaf\n- Roasted coffee beans\n- Fresh spinach\n\nBook club chapters 4-7 due Friday.'
  );
  const [filterText, setFilterText] = useState('');

  return (
    <div className="min-h-screen bg-[#0c1018] flex items-center justify-center p-6">
      <div className="w-full max-w-[760px] bg-[#111723] border border-slate-800 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-4">
          <button
            type="button"
            {...bindTrigger('search_label')}
            className="font-display text-lg font-semibold text-slate-100 cursor-default select-none"
          >
            {title}
          </button>
          <div className="relative w-52">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Search notes"
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#090d14] border border-slate-800 rounded-md text-slate-200 placeholder:text-slate-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Personal Scratchpad</span>
            <button
              type="button"
              {...bindTrigger('note_date')}
              className="font-mono tabular-nums hover:text-slate-300 cursor-default select-none"
            >
              Updated Today · 09:40
            </button>
          </div>
          <textarea
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            rows={10}
            className="w-full bg-[#090d14] border border-slate-800 rounded-md p-4 text-sm text-slate-200 leading-relaxed focus:outline-none focus:border-slate-700 resize-none"
          />
          <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
            <span>Local Drafts</span>
            <button
              type="button"
              {...bindTrigger('footer_word')}
              className="hover:text-slate-300 cursor-default select-none"
            >
              Archive
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
