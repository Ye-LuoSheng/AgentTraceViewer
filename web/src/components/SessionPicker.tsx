import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, Trash2, X } from 'lucide-react';
import { useGlideIndicator } from '../hooks/useGlideIndicator';
import type { Lang, Messages } from '../i18n';
import {
  compactPath,
  formatRelativeTime,
  sourceAccent,
  sourceLabel,
  type Session,
} from '../types';
import { PixelLoader } from './PixelLoader';

interface SessionPickerProps {
  sessions: Session[];
  selectedSessionId: string;
  lang: Lang;
  messages: Messages;
  onSelect: (sessionId: string) => void;
  onDelete: (sessionId: string) => void;
}

export const SessionPicker: React.FC<SessionPickerProps> = ({
  sessions,
  selectedSessionId,
  lang,
  messages: m,
  onSelect,
  onDelete,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pickerGlide = useGlideIndicator<HTMLDivElement>();

  const selected = useMemo(
    () => sessions.find((s) => s.id === selectedSessionId) ?? null,
    [sessions, selectedSessionId],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        (s.title || '').toLowerCase().includes(q) ||
        (s.cwd || '').toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q) ||
        s.nativeSessionId.toLowerCase().includes(q),
    );
  }, [sessions, query]);

  useEffect(() => {
    if (!open) {
      pickerGlide.onListLeave();
      return;
    }
    inputRef.current?.focus();
    const onDocDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, pickerGlide.onListLeave]);

  useEffect(() => {
    pickerGlide.onListLeave();
  }, [query, pickerGlide.onListLeave]);

  const activeAccent = selected ? sourceAccent(selected.source) : '#64748b';
  const activeRunning = selected
    ? selected.status === 'RUNNING' || selected.runningSubagentCount > 0
    : false;

  return (
    <div className="session-picker" ref={rootRef}>
      <button
        type="button"
        className={`picker-trigger${open ? ' open' : ''}`}
        onClick={() => setOpen((v) => !v)}
        title={selected?.title || m.selectSession}
      >
        {activeRunning ? (
          <PixelLoader size={11} className="pixel-running" />
        ) : (
          <span className="pill-dot" style={{ background: activeAccent }} />
        )}
        <span className="picker-label">
          {selected ? selected.title || selected.nativeSessionId : m.selectSession}
        </span>
        {selected && (
          <span className="picker-meta-count">
            {selected.turnCount}T·{selected.stepCount}S
          </span>
        )}
        <ChevronDown size={13} className="picker-caret" />
      </button>

      {open && (
        <div className="picker-popover">
          <div className="picker-search">
            <Search size={13} className="picker-search-icon" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={m.searchPlaceholder}
            />
            {query && (
              <button
                type="button"
                className="picker-search-clear"
                onClick={() => setQuery('')}
              >
                <X size={12} />
              </button>
            )}
          </div>
          <div
            className="picker-list"
            ref={pickerGlide.listRef}
            onMouseLeave={pickerGlide.onListLeave}
          >
            <div className="glide-pill" style={pickerGlide.glideStyle} aria-hidden="true" />
            {filtered.length === 0 ? (
              <div className="picker-empty">{m.noSessions}</div>
            ) : (
              filtered.map((s) => {
                const isSel = s.id === selectedSessionId;
                const isRun = s.status === 'RUNNING' || s.runningSubagentCount > 0;
                const acc = sourceAccent(s.source);
                return (
                  <div
                    key={s.id}
                    className={`picker-item${isSel ? ' selected' : ''}`}
                    onMouseEnter={(e) => pickerGlide.onItemEnter(e.currentTarget)}
                    onClick={() => {
                      onSelect(s.id);
                      setOpen(false);
                      setQuery('');
                    }}
                  >
                    <div className="session-stripe" style={{ background: acc }} />
                    <div className="picker-item-top">
                      {isRun && <PixelLoader size={11} className="pixel-running" />}
                      <span className="picker-item-title" title={s.title || s.nativeSessionId}>
                        {s.title || s.nativeSessionId}
                      </span>
                      <button
                        type="button"
                        className="session-del-btn"
                        title={m.deleteSession}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(s.id);
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                    <div className="picker-item-sub">
                      <span className="src-badge" style={{ color: acc }}>
                        {sourceLabel(s.source)}
                      </span>
                      <span>
                        {s.turnCount}T · {s.stepCount}S
                        {s.subagentCount > 0 ? ` · ${s.subagentCount} sub` : ''}
                      </span>
                      {s.cwd && (
                        <span className="picker-item-cwd">{compactPath(s.cwd)}</span>
                      )}
                      <span className="session-time">
                        {formatRelativeTime(s.updatedAtMs, lang)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
