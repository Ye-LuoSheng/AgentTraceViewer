import React, { useMemo } from 'react';
import { User } from 'lucide-react';
import type { Messages } from '../i18n';
import {
  formatDuration,
  formatTokens,
  isNodeFailed,
  nodeAccent,
  type GraphNode,
} from '../types';
import { NodeIcon } from './NodeIcon';

interface ConversationViewProps {
  nodes: GraphNode[];
  reverseTurns: boolean;
  selectedNodeId: string;
  messages: Messages;
  onSelectNode: (nodeId: string) => void;
}

export const ConversationView: React.FC<ConversationViewProps> = ({
  nodes,
  reverseTurns,
  selectedNodeId,
  messages: m,
  onSelectNode,
}) => {
  const turns = useMemo(() => {
    const list = nodes.filter((n) => n.kind === 'TURN');
    list.sort((a, b) =>
      reverseTurns ? b.turnNumber - a.turnNumber : a.turnNumber - b.turnNumber,
    );
    const stepsByTurn = new Map<string, GraphNode[]>();
    for (const n of nodes) {
      if (n.kind !== 'TOOL' && n.kind !== 'SERVER_OP') continue;
      const arr = stepsByTurn.get(n.parentNodeId) ?? [];
      arr.push(n);
      stepsByTurn.set(n.parentNodeId, arr);
    }
    return list.map((turn) => ({
      turn,
      steps: stepsByTurn.get(turn.nodeId) ?? [],
    }));
  }, [nodes, reverseTurns]);

  if (!turns.length) {
    return (
      <div className="panel-view">
        <div className="panel-empty">{m.convEmpty}</div>
      </div>
    );
  }

  return (
    <div className="panel-view conv-scroll">
      <div className="conv-list">
        {turns.map(({ turn, steps }) => {
          const failedTurn = isNodeFailed(turn);
          const totalTok = turn.inputTokens + turn.outputTokens;
          return (
            <article
              key={turn.nodeId}
              className={`conv-turn${failedTurn ? ' failed' : ''}`}
            >
              <div
                className={`conv-prompt-card${selectedNodeId === turn.nodeId ? ' selected' : ''}`}
                onClick={() => onSelectNode(turn.nodeId)}
              >
                <div className="conv-prompt-head">
                  <span className="conv-avatar">
                    <User size={12} />
                  </span>
                  <span className="conv-turn-badge">T{turn.turnNumber}</span>
                  <span className="conv-prompt-label">{m.convUserPrompt}</span>
                  <span className="conv-prompt-meta">
                    {turn.durationMs > 0 ? formatDuration(turn.durationMs) : ''}
                    {turn.hasUsage && totalTok > 0 ? ` · ${formatTokens(totalTok)} tok` : ''}
                  </span>
                </div>
                <div className="conv-prompt-text">
                  {turn.promptText || turn.subtitle || turn.title}
                </div>
              </div>

              {steps.length === 0 ? (
                <div className="conv-no-steps">{m.convNoSteps}</div>
              ) : (
                <div className="conv-steps-wrap">
                  <div className="conv-steps-label">{m.convStepsSummary(steps.length)}</div>
                  <div className="conv-steps">
                    {steps.map((s) => {
                      const acc = nodeAccent(s);
                      const failed = isNodeFailed(s);
                      return (
                        <button
                          key={s.nodeId}
                          type="button"
                          className={`conv-step-row${selectedNodeId === s.nodeId ? ' selected' : ''}${failed ? ' failed' : ''}`}
                          onClick={() => onSelectNode(s.nodeId)}
                        >
                          <span
                            className="node-icon-badge sm"
                            style={{ background: `${acc}20`, color: acc }}
                          >
                            <NodeIcon node={s} size={11} />
                          </span>
                          <span className="conv-step-title">{s.title}</span>
                          {s.durationMs > 0 && (
                            <span className="node-pill">{formatDuration(s.durationMs)}</span>
                          )}
                          {failed && <span className="node-pill fail">{m.statusFailed}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {turn.stdoutPreview && (
                <pre className="conv-output-preview">{turn.stdoutPreview}</pre>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
};
