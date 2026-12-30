import React, { useMemo, useState } from 'react';
import type { Lang, Messages } from '../i18n';
import {
  compactPath,
  formatRelativeTime,
  sourceAccent,
  sourceLabel,
  type Source,
  type SyncCandidate,
} from '../types';

interface SyncModalProps {
  loading: boolean;
  candidates: SyncCandidate[];
  initialManualOnly: boolean;
  showSourceFilters: boolean;
  lang: Lang;
  messages: Messages;
  onCancel: () => void;
  onApply: (selectedIds: string[], unselectedIds: string[], manualOnly: boolean) => void;
}

const SYNC_SOURCES: Source[] = [
  '',
  'ANTIGRAVITY',
  'DEEPSEEK_DSH',
  'CODEX',
  'CLAUDE_CODE',
];

export const SyncModal: React.FC<SyncModalProps> = ({
  loading,
  candidates,
  initialManualOnly,
  showSourceFilters,
  lang,
  messages: m,
  onCancel,
  onApply,
}) => {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<Source>('');
  const [manualOnly, setManualOnly] = useState(initialManualOnly);
  const [selectedMap, setSelectedMap] = useState<Record<string, boolean>>(() => {
    const out: Record<string, boolean> = {};
    for (const c of candidates) {
      out[c.id] = c.synced;
    }
    return out;
  });

  // Sync map when candidates finish loading after modal mounts
  React.useEffect(() => {
    if (!candidates.length) return;
    setSelectedMap((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      const out: Record<string, boolean> = {};
      for (const c of candidates) out[c.id] = c.synced;
      return out;
    });
  }, [candidates]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter((c) => {
      if (sourceFilter && c.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.cwd.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.nativeId.toLowerCase().includes(q)
      );
    });
  }, [candidates, sourceFilter, search]);

  const selectedCount = useMemo(
    () => candidates.reduce((acc, c) => acc + (selectedMap[c.id] ? 1 : 0), 0),
    [candidates, selectedMap],
  );

  const toggleOne = (id: string) => {
    setSelectedMap((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const setVisible = (val: boolean) => {
    setSelectedMap((prev) => {
      const next = { ...prev };
      for (const c of filtered) next[c.id] = val;
      return next;
    });
  };

  const handleApply = () => {
    const selectedIds: string[] = [];
    const unselectedIds: string[] = [];
    for (const c of candidates) {
      if (selectedMap[c.id]) selectedIds.push(c.id);
      else unselectedIds.push(c.id);
    }
    onApply(selectedIds, unselectedIds, manualOnly);
  };

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{m.syncModalTitle}</h3>
          <button className="icon-btn" onClick={onCancel}>
            ✕
          </button>
        </div>

        <div className="modal-toolbar">
          <div className="modal-toolbar-row">
            <div className="search-box" style={{ maxWidth: 'none' }}>
              <span className="search-icon">⌕</span>
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={m.syncSearchHint}
              />
              {search && (
                <button className="search-clear" onClick={() => setSearch('')}>
                  ✕
                </button>
              )}
            </div>
            <button className="chip-btn" onClick={() => setVisible(true)}>
              {m.syncSelectAll}
            </button>
            <button className="chip-btn" onClick={() => setVisible(false)}>
              {m.syncClearAll}
            </button>
          </div>
          {showSourceFilters && (
            <div className="filter-pills">
              {SYNC_SOURCES.map((src) => (
                <button
                  key={src || 'all'}
                  className={`pill-btn${sourceFilter === src ? ' active' : ''}`}
                  onClick={() => setSourceFilter(src)}
                >
                  {src && (
                    <span
                      className="pill-dot"
                      style={{ background: sourceAccent(src) }}
                    />
                  )}
                  {src ? sourceLabel(src) : m.filterAll}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="modal-list">
          {loading ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
              {m.syncLoading}
            </div>
          ) : filtered.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
              {m.syncEmpty}
            </div>
          ) : (
            filtered.map((c) => {
              const checked = Boolean(selectedMap[c.id]);
              return (
                <label
                  key={c.id}
                  className="cand-row"
                  onClick={(e) => {
                    e.preventDefault();
                    toggleOne(c.id);
                  }}
                >
                  <input type="checkbox" checked={checked} readOnly />
                  <span
                    className="src-badge"
                    style={{ color: sourceAccent(c.source) }}
                  >
                    {sourceLabel(c.source)}
                  </span>
                  <div className="cand-info">
                    <div className="cand-title">{c.title || c.nativeId}</div>
                    <div className="cand-sub">
                      {compactPath(c.cwd) || c.nativeId}
                    </div>
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                    {formatRelativeTime(c.updatedAtMs, lang)}
                  </span>
                </label>
              );
            })
          )}
        </div>

        <div className="modal-foot">
          <label className="manual-toggle">
            <input
              type="checkbox"
              checked={manualOnly}
              onChange={(e) => setManualOnly(e.target.checked)}
            />
            {m.syncManualOnly}
          </label>
          <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {m.syncSelected(selectedCount, candidates.length)}
          </span>
          <div className="modal-foot-actions">
            <button className="chip-btn" onClick={onCancel}>
              {m.syncCancel}
            </button>
            <button
              className="chip-btn primary"
              disabled={loading}
              onClick={handleApply}
            >
              {m.syncApply(selectedCount)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
