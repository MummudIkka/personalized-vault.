import { useCallback, useEffect, useState } from 'react';
import { DecoySurface } from './components/DecoySurface';
import { MediaVaultView } from './components/MediaVaultView';
import { SecurityArchitectView } from './components/SecurityArchitectView';
import { SecurityChallenges } from './components/SecurityChallenges';
import { TopBar, type AppTab } from './components/TopBar';
import type { SecurityBlueprint, VaultPublicState } from './types/vault';

export default function App() {
  const [vaultState, setVaultState] = useState<VaultPublicState | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<AppTab>('architect');
  const [unlockAttemptId, setUnlockAttemptId] = useState<string | null>(null);
  const [architectOverride, setArchitectOverride] = useState(false);

  const fetchVaultState = useCallback(
    async (tokenOverride?: string | null) => {
      const token = tokenOverride !== undefined ? tokenOverride : sessionToken;
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch('/api/vault/state', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as VaultPublicState;
      setVaultState(data);
      if (token && !data.activeSessionValid) {
        setSessionToken(null);
      }
    },
    [sessionToken]
  );

  useEffect(() => {
    void fetchVaultState(null);
  }, [fetchVaultState]);

  const handleDecoyTrigger = async (targetId: string, action: string) => {
    const res = await fetch('/api/unlock/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId, action }),
    });
    if (res.ok) {
      const data = (await res.json()) as { attemptId: string };
      setUnlockAttemptId(data.attemptId);
    }
  };

  const handleActivated = async (_blueprint: SecurityBlueprint) => {
    setSessionToken(null);
    setUnlockAttemptId(null);
    setArchitectOverride(false);
    await fetchVaultState(null);
  };

  const handleUnlocked = (token: string) => {
    setSessionToken(token);
    setUnlockAttemptId(null);
    setArchitectOverride(false);
    setActiveTab('vault');
    void fetchVaultState(token);
  };

  const handleLockVault = async () => {
    if (sessionToken) {
      await fetch('/api/vault/lock', {
        method: 'POST',
        headers: { Authorization: `Bearer ${sessionToken}` },
      }).catch(() => undefined);
    }
    setSessionToken(null);
    setUnlockAttemptId(null);
    setArchitectOverride(false);
    await fetchVaultState(null);
  };

  // Initial loading
  if (!vaultState) {
    return (
      <div className="min-h-screen bg-[#090d14] flex items-center justify-center text-sm text-slate-400">
        Initializing vault workspace…
      </div>
    );
  }

  const { configured, blueprint } = vaultState;

  // If configured & locked (and not viewing Architect preview before configuring):
  if (configured && blueprint && !sessionToken && !architectOverride) {
    if (blueprint.decoySurface.enabled && !unlockAttemptId) {
      return (
        <DecoySurface
          decoy={blueprint.decoySurface}
          onTriggerMatched={(targetId, action) => void handleDecoyTrigger(targetId, action)}
        />
      );
    }

    if (!blueprint.decoySurface.enabled && !unlockAttemptId) {
      return (
        <DirectLockBoot
          systemName={blueprint.systemName}
          onAttemptStarted={(attemptId) => setUnlockAttemptId(attemptId)}
        />
      );
    }

    if (unlockAttemptId) {
      return (
        <SecurityChallenges
          blueprint={blueprint}
          attemptId={unlockAttemptId}
          onUnlocked={(token) => handleUnlocked(token)}
          onBackToDecoy={() => setUnlockAttemptId(null)}
          onRestartAttempt={() => {
            setUnlockAttemptId(null);
          }}
        />
      );
    }
  }

  // Unlocked Vault OR Security Architect setup mode
  return (
    <div className="min-h-screen bg-[#090d14] text-slate-100 flex flex-col">
      <TopBar
        activeTab={sessionToken ? activeTab : 'architect'}
        onSelectTab={(tab) => setActiveTab(tab)}
        configured={configured}
        unlocked={Boolean(sessionToken)}
        onPrimaryAction={() => {
          if (sessionToken) {
            void handleLockVault();
          } else if (configured) {
            setArchitectOverride(false);
            setUnlockAttemptId(null);
          }
        }}
      />

      <main className="flex-1 w-full max-w-[1360px] mx-auto px-6 py-8">
        {sessionToken && activeTab === 'vault' ? (
          <MediaVaultView
            sessionToken={sessionToken}
            blueprint={blueprint}
            onOpenArchitect={() => setActiveTab('architect')}
            onLockVault={handleLockVault}
          />
        ) : (
          <SecurityArchitectView
            existingBlueprint={blueprint}
            sessionToken={sessionToken}
            onActivated={handleActivated}
          />
        )}
      </main>
    </div>
  );
}

function DirectLockBoot({
  systemName,
  onAttemptStarted,
}: {
  systemName: string;
  onAttemptStarted: (id: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);

  const boot = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/unlock/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as { attemptId?: string; message?: string };
      if (!res.ok || !data.attemptId) {
        setError(data.message || 'Unable to start unlock session.');
        return;
      }
      onAttemptStarted(data.attemptId);
    } catch {
      setError('Network error starting unlock session.');
    }
  }, [onAttemptStarted]);

  useEffect(() => {
    void boot();
  }, [boot]);

  return (
    <div className="min-h-screen bg-[#090d14] flex flex-col items-center justify-center p-6 text-center space-y-3">
      <div className="text-sm text-slate-300">
        {error ? error : `Loading ${systemName}…`}
      </div>
      {error && (
        <button
          type="button"
          onClick={() => void boot()}
          className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md cursor-pointer"
        >
          Retry
        </button>
      )}
    </div>
  );
}
