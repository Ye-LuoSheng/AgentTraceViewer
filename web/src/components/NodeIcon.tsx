import React from 'react';
import {
  Bot,
  CheckSquare,
  FilePen,
  FileText,
  GitBranch,
  Globe,
  Layers,
  MessageSquare,
  Plug,
  Search,
  Server,
  Terminal,
} from 'lucide-react';
import { ToolCategory, type GraphNode } from '../types';

interface NodeIconProps {
  node: Pick<GraphNode, 'kind' | 'category' | 'delegationDepth'>;
  size?: number;
  className?: string;
}

export const NodeIcon: React.FC<NodeIconProps> = ({ node, size = 13, className }) => {
  const props = { size, strokeWidth: 2, className };

  if (node.kind === 'SESSION') {
    return node.delegationDepth > 0 ? <Bot {...props} /> : <GitBranch {...props} />;
  }
  if (node.kind === 'TURN') {
    return <MessageSquare {...props} />;
  }
  if (node.kind === 'SERVER_OP') {
    return <Server {...props} />;
  }

  switch (node.category) {
    case ToolCategory.Command:
      return <Terminal {...props} />;
    case ToolCategory.FileRead:
      return <FileText {...props} />;
    case ToolCategory.FileWrite:
      return <FilePen {...props} />;
    case ToolCategory.Search:
      return <Search {...props} />;
    case ToolCategory.Browser:
      return <Globe {...props} />;
    case ToolCategory.Subagent:
      return <Bot {...props} />;
    case ToolCategory.Task:
      return <CheckSquare {...props} />;
    case ToolCategory.MCP:
      return <Plug {...props} />;
    default:
      return <Layers {...props} />;
  }
};
