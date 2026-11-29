import {
  Download,
  Film,
  Image as ImageIcon,
  Lock,
  Search,
  Settings2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MediaItemMeta, SecurityBlueprint } from '../types/vault';

interface MediaVaultViewProps {
  sessionToken: string;
  blueprint: SecurityBlueprint | null;
  onOpenArchitect: () => void;
  onLockVault: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function MediaVaultView({
  sessionToken,
  blueprint,
  onOpenArchitect,
  onLockVault,
}: MediaVaultViewProps) {
  const [items, setItems] = useState<MediaItemMeta[]>([]);
  const [blobUrls, setBlobUrls] = useState<Record<string, string>>({});
  const blobUrlsRef = useRef<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [filterKind, setFilterKind] = useState<'all' | 'image' | 'video'>('all');
  const [query, setQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activePreview, setActivePreview] = useState<MediaItemMeta | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const revokeAllBlobs = useCallback(() => {
    for (const url of Object.values(blobUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }
    blobUrlsRef.current = {};
    setBlobUrls({});
  }, []);

  const loadItemContent = useCallback(
    async (id: string) => {
      if (blobUrlsRef.current[id]) return;
      const res = await fetch(`/api/media/${id}/content`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!res.ok) return;
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      blobUrlsRef.current[id] = objUrl;
      setBlobUrls((prev) => ({ ...prev, [id]: objUrl }));
    },
    [sessionToken]
  );

  const fetchMediaList = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/media', {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      if (!res.ok) {
        throw new Error('Failed to load encrypted media.');
      }
      const data = (await res.json()) as { items: MediaItemMeta[] };
      setItems(data.items);
      for (const item of data.items) {
        void loadItemContent(item.id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch media.');
    } finally {
      setLoading(false);
    }
  }, [sessionToken, loadItemContent]);

  useEffect(() => {
    void fetchMediaList();
    return () => {
      revokeAllBlobs();
    };
  }, [fetchMediaList, revokeAllBlobs]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setErrorMsg(null);

    try {
      for (const file of Array.from(fileList)) {
        if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
          setErrorMsg(`Skipped "${file.name}": only photos, images, and videos are supported.`);
          continue;
        }
        if (file.size > 25 * 1024 * 1024) {
          setErrorMsg(`Skipped "${file.name}": file exceeds 25 MB limit.`);
          continue;
        }
        const dataBase64 = await fileToBase64(file);
        const res = await fetch('/api/media', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            name: file.name,
            mimeType: file.type,
            dataBase64,
            note: '',
          }),
        });
        const created = (await res.json()) as MediaItemMeta & { error?: string; message?: string };
        if (!res.ok) {
          throw new Error(created.message || created.error || 'Upload failed.');
        }
        setItems((prev) => [created, ...prev]);
        void loadItemContent(created.id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/media/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${sessionToken}` },
    });
    if (res.ok) {
      if (blobUrlsRef.current[id]) {
        URL.revokeObjectURL(blobUrlsRef.current[id]);
        delete blobUrlsRef.current[id];
      }
      setItems((prev) => prev.filter((item) => item.id !== id));
      if (activePreview?.id === id) setActivePreview(null);
    }
  };

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filterKind !== 'all' && item.kind !== filterKind) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q);
    });
  }, [items, filterKind, query]);

  return (
    <div className="max-w-[1280px] mx-auto space-y-8">
      {/* Header */}
      <div className="border-b border-slate-800 pb-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-50 tracking-tight">
            Encrypted Photo &amp; Video Vault
          </h1>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-400 mt-1.5">
            <span>Protection: {blueprint?.systemName ?? 'Active'}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{items.length} encrypted items</span>
            <span aria-hidden="true">·</span>
            <span>AES-256-GCM storage</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenArchitect}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#0f1623] hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Settings2 className="w-3.5 h-3.5" />
            Customize Security
          </button>
          <button
            type="button"
            onClick={() => void onLockVault()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock Vault Now
          </button>
        </div>
      </div>

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          void handleFiles(e.dataTransfer.files);
        }}
        className={`border border-dashed rounded-lg p-7 text-center transition-colors ${
          dragOver
            ? 'border-blue-500 bg-blue-950/20'
            : 'border-slate-700 bg-[#0f1623] hover:border-slate-600'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,video/*"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <div className="w-10 h-10 mx-auto rounded-md bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 mb-3">
          <Upload className="w-5 h-5" />
        </div>
        <div className="text-sm font-medium text-slate-100">
          {uploading ? 'Encrypting and storing media…' : 'Drop photos, images, or videos here to encrypt & store'}
        </div>
        <p className="text-xs text-slate-400 mt-1">
          Supports PNG, JPG, WebP, GIF, MP4, WebM, MOV up to 25 MB per file
        </p>
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="mt-4 px-4 py-2 text-xs font-medium bg-slate-100 hover:bg-white text-slate-950 rounded-md transition-colors cursor-pointer"
        >
          Select Photos &amp; Videos
        </button>
      </div>

      {errorMsg && (
        <div className="bg-red-950/40 border border-red-800/70 rounded-md px-4 py-3 text-xs text-red-200">
          {errorMsg}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#0f1623] border border-slate-800 rounded-md self-start">
          {(
            [
              { id: 'all', label: 'All Media' },
              { id: 'image', label: 'Photos & Images' },
              { id: 'video', label: 'Videos' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterKind(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                filterKind === tab.id
                  ? 'bg-slate-800 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search stored files…"
            className="w-full pl-9 pr-3 py-2 text-xs bg-[#0f1623] border border-slate-800 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Media Grid */}
      {loading ? (
        <div className="py-16 text-center text-sm text-slate-400">
          Decrypting media gallery…
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-[#0f1623] border border-slate-800 rounded-lg py-16 px-6 text-center space-y-2">
          <div className="text-sm font-medium text-slate-200">
            {items.length === 0 ? 'Your encrypted vault is empty' : 'No matching photos or videos'}
          </div>
          <p className="text-xs text-slate-400">
            {items.length === 0
              ? 'Upload a photo, image, or video above to seal it behind your custom security lock.'
              : 'Try adjusting your filter or search query.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredItems.map((item) => {
            const url = blobUrls[item.id];
            return (
              <article
                key={item.id}
                className="bg-[#0f1623] border border-slate-800 rounded-lg overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setActivePreview(item)}
                  className="aspect-[4/3] w-full bg-[#090d14] relative overflow-hidden flex items-center justify-center cursor-pointer group"
                >
                  {url ? (
                    item.kind === 'video' ? (
                      <video
                        src={url}
                        muted
                        playsInline
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={url}
                        alt={item.name}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    )
                  ) : (
                    <span className="text-xs text-slate-500">Decrypting…</span>
                  )}
                </button>

                <div className="p-4 flex items-center justify-between gap-3 border-t border-slate-800/80">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-100 truncate">
                      {item.name}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1 font-sans">
                        {item.kind === 'video' ? (
                          <Film className="w-3 h-3" />
                        ) : (
                          <ImageIcon className="w-3 h-3" />
                        )}
                        {item.kind === 'video' ? 'Video' : 'Image'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(item.sizeBytes)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {url && (
                      <a
                        href={url}
                        download={item.name}
                        aria-label={`Download ${item.name}`}
                        className="p-2 text-slate-400 hover:text-slate-100 transition-colors"
                      >
                        <Download className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      aria-label={`Delete ${item.name}`}
                      className="p-2 text-slate-400 hover:text-red-400 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Lightbox Modal */}
      {activePreview && blobUrls[activePreview.id] && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <div className="w-full max-w-4xl bg-[#0f1623] border border-slate-800 rounded-xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-100 truncate">
                  {activePreview.name}
                </div>
                <div className="text-xs text-slate-400 font-mono tabular-nums">
                  {formatBytes(activePreview.sizeBytes)} · {activePreview.mimeType}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActivePreview(null)}
                aria-label="Close preview"
                className="p-1.5 text-slate-400 hover:text-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 bg-[#090d14] flex items-center justify-center p-4 overflow-auto">
              {activePreview.kind === 'video' ? (
                <video
                  src={blobUrls[activePreview.id]}
                  controls
                  autoPlay
                  className="max-h-[72vh] max-w-full rounded"
                />
              ) : (
                <img
                  src={blobUrls[activePreview.id]}
                  alt={activePreview.name}
                  className="max-h-[72vh] max-w-full object-contain rounded"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
