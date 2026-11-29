export type AppTab = 'vault' | 'architect';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  configured: boolean;
  unlocked: boolean;
  onPrimaryAction: () => void;
}

export function TopBar({
  activeTab,
  onSelectTab,
  configured,
  unlocked,
  onPrimaryAction,
}: TopBarProps) {
  return (
    <header className="border-b border-slate-800/90 bg-[#090d14]/95 backdrop-blur-sm sticky top-0 z-30">
      <div className="max-w-[1360px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectTab(unlocked ? 'vault' : 'architect');
          }}
          className="font-display text-xl font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0"
        >
          meu&apos;si
        </a>

        <nav aria-label="Workspace navigation" className="flex items-center gap-7">
          {unlocked && (
            <button
              type="button"
              onClick={() => onSelectTab('vault')}
              className={`text-sm font-medium py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'vault'
                  ? 'text-slate-50 border-blue-500'
                  : 'text-slate-400 border-transparent hover:text-slate-100'
              }`}
            >
              Media Vault
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectTab('architect')}
            className={`text-sm font-medium py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'architect'
                ? 'text-slate-50 border-blue-500'
                : 'text-slate-400 border-transparent hover:text-slate-100'
            }`}
          >
            Security Architect
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          {unlocked ? (
            <button
              type="button"
              onClick={onPrimaryAction}
              className="px-4 py-2 text-sm font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Lock Vault
            </button>
          ) : (
            <button
              type="button"
              onClick={onPrimaryAction}
              disabled={!configured}
              className="px-4 py-2 text-sm font-medium rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              View Lock Screen
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
