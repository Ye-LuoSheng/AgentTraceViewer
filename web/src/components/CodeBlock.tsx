import React, { useMemo, useState } from 'react';
import { Check, Copy, Eye, EyeOff, FileDiff, FileText, Terminal } from 'lucide-react';

interface CodeBlockProps {
  title: string;
  code: string;
  variant?: 'command' | 'output';
  copyLabel: string;
  copiedLabel: string;
  copied: boolean;
  revealLabel?: string;
  hideLabel?: string;
  onCopy: () => void;
}

type LineKind = 'plain' | 'add' | 'del' | 'hunk' | 'meta';

const CLIENT_SECRET_RE =
  /(\bsk-(?:proj-|ant-|or-|live-|test-)?[A-Za-z0-9_-]{16,}\b|\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b|\bAKIA[0-9A-Z]{16}\b|((?:Bearer|Basic)\s+)([A-Za-z0-9._~+/=-]{12,})|((?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|client[_-]?secret|auth[_-]?token)\s*[=:]\s*['"]?)([^\s'"\r\n,;]{6,}))/gi;

function maskSecretsClient(text: string): { masked: string; hasSecrets: boolean } {
  let found = false;
  const masked = text.replace(CLIENT_SECRET_RE, (full, _m1, authPrefix, _authVal, kvPrefix, kvVal) => {
    if (full.includes('[REDACTED:')) return full;
    found = true;
    if (authPrefix) return `${authPrefix}••••••`;
    if (kvPrefix && kvVal) {
      if (String(kvVal).startsWith('[REDACTED:')) return full;
      return `${kvPrefix}••••••`;
    }
    return `${full.slice(0, 4)}••••••`;
  });
  return { masked, hasSecrets: found };
}

function renderRedactedTokens(text: string): React.ReactNode {
  if (!text.includes('[REDACTED:')) return text;
  const parts = text.split(/(\[REDACTED:[A-Z0-9_]+\])/g);
  return parts.map((part, i) =>
    part.startsWith('[REDACTED:') && part.endsWith(']') ? (
      <span key={i} className="bui-redacted-tag">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

function detectDiff(lines: string[]): boolean {
  let hasHunk = false;
  let hasHeader = false;
  let addCount = 0;
  let delCount = 0;
  for (const line of lines) {
    if (line.startsWith('@@ ')) {
      hasHunk = true;
      break;
    }
    if (line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('diff --git ')) {
      hasHeader = true;
    } else if (line.startsWith('+')) {
      addCount++;
    } else if (line.startsWith('-')) {
      delCount++;
    }
  }
  return hasHunk || (hasHeader && (addCount > 0 || delCount > 0));
}

function classifyDiffLine(line: string): LineKind {
  if (line.startsWith('@@ ')) return 'hunk';
  if (line.startsWith('diff --git ') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
    return 'meta';
  }
  if (line.startsWith('+')) return 'add';
  if (line.startsWith('-')) return 'del';
  return 'plain';
}

export const CodeBlock: React.FC<CodeBlockProps> = ({
  title,
  code,
  variant = 'output',
  copyLabel,
  copiedLabel,
  copied,
  revealLabel = 'Reveal',
  hideLabel = 'Mask',
  onCopy,
}) => {
  const [revealed, setRevealed] = useState(false);

  const { lines, isDiff, showGutter, truncatedCount, hasSecrets } = useMemo(() => {
    const check = maskSecretsClient(code);
    const display = check.hasSecrets && !revealed ? check.masked : code;
    const raw = display.split(/\r?\n/);
    const maxLines = 400;
    const sliced = raw.length > maxLines ? raw.slice(0, maxLines) : raw;
    const diffMode = detectDiff(sliced);
    return {
      lines: sliced,
      isDiff: diffMode,
      showGutter: sliced.length > 1 || diffMode,
      truncatedCount: Math.max(0, raw.length - sliced.length),
      hasSecrets: check.hasSecrets,
    };
  }, [code, revealed]);

  const icon = isDiff ? (
    <FileDiff size={12} />
  ) : variant === 'command' ? (
    <Terminal size={12} />
  ) : (
    <FileText size={12} />
  );

  return (
    <div className={`bui-code${isDiff ? ' is-diff' : ''}`}>
      <div className="bui-code-head">
        <span className="bui-code-title">
          {icon}
          <span>{title}</span>
          <span className="bui-code-count">
            {lines.length + truncatedCount} {lines.length + truncatedCount === 1 ? 'line' : 'lines'}
          </span>
        </span>
        <div className="bui-code-actions">
          {hasSecrets && (
            <button
              type="button"
              className={`bui-code-copy${revealed ? ' active' : ''}`}
              onClick={() => setRevealed((v) => !v)}
            >
              {revealed ? <EyeOff size={11} /> : <Eye size={11} />}
              <span>{revealed ? hideLabel : revealLabel}</span>
            </button>
          )}
          <button
            type="button"
            className={`bui-code-copy${copied ? ' copied' : ''}`}
            onClick={onCopy}
          >
            {copied ? <Check size={11} /> : <Copy size={11} />}
            <span>{copied ? copiedLabel : copyLabel}</span>
          </button>
        </div>
      </div>
      <div className="bui-code-body">
        {lines.map((line, idx) => {
          const kind: LineKind = isDiff ? classifyDiffLine(line) : 'plain';
          return (
            <div key={idx} className={`bui-code-line is-${kind}`}>
              {showGutter && <span className="bui-line-no">{idx + 1}</span>}
              <span className="bui-line-text">{line ? renderRedactedTokens(line) : ' '}</span>
            </div>
          );
        })}
        {truncatedCount > 0 && (
          <div className="bui-code-truncated">… +{truncatedCount} more lines</div>
        )}
      </div>
    </div>
  );
};
