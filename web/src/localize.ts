import type { Lang, Messages } from './i18n';
import { ToolCategory, type GraphNode } from './types';

function basename(p: string): string {
  if (!p) return '';
  const parts = p.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] || p;
}

function compactDirPath(p: string): string {
  if (!p) return '';
  const norm = p.replace(/\\/g, '/');
  const parts = norm.split('/').filter(Boolean);
  if (parts.length <= 3) return norm;
  return `${parts[0]}/…/${parts.slice(-2).join('/')}`;
}

function translateSubagentTitle(title: string): string {
  return title
    .replace(/浏览器子代理/g, 'Browser Subagent')
    .replace(/代码检索子代理/g, 'Research Subagent')
    .replace(/协作子代理/g, 'Subagent')
    .replace(/图像生成子代理/g, 'Image Generator')
    .replace(/页面巡检/g, 'Web UI Inspector')
    .replace(/免密校验/g, 'No-auth Verification')
    .replace(/界面校验/g, 'UI Verification')
    .replace(/代码调研/g, 'Codebase Researcher')
    .replace(/（/g, ' (')
    .replace(/）/g, ')');
}

function englishToolAction(node: GraphNode): { title: string; badge: string; explanation: string } {
  const tool = (node.toolName || '').toLowerCase();
  const base = basename(node.targetPath);
  const compact = compactDirPath(node.targetPath);

  switch (tool) {
    case 'read_file':
    case 'read':
    case 'view_file':
    case 'inspect_local_file':
    case 'view_file_outline':
    case 'view_code_item':
      return {
        title: base ? `Read · ${base}` : 'Read file',
        badge: 'Read',
        explanation: compact ? `Read contents of ${compact}.` : 'Read file contents for context.',
      };
    case 'read_image':
      return {
        title: base ? `View image · ${base}` : 'View image',
        badge: 'Image',
        explanation: compact ? `Inspect image ${compact}.` : 'Inspect an image file.',
      };
    case 'edit_file':
    case 'edit':
    case 'replace':
    case 'replace_file_content':
    case 'multi_replace_file_content':
    case 'apply_patch':
      return {
        title: base ? `Edit · ${base}` : tool === 'apply_patch' ? 'Apply patch' : 'Edit file',
        badge: 'Edit',
        explanation: compact ? `Modify existing file ${compact}.` : 'Modify an existing file.',
      };
    case 'write_file':
    case 'write':
    case 'create_file':
    case 'sftp_write':
    case 'write_remote_file':
      return {
        title: base ? `Write · ${base}` : 'Write file',
        badge: 'Write',
        explanation: compact ? `Create or overwrite ${compact}.` : 'Create or write a file to disk.',
      };
    case 'delete_file':
    case 'remove_file':
    case 'sftp_remove':
    case 'sftp_delete':
      return {
        title: base ? `Delete · ${base}` : 'Delete file',
        badge: 'Delete',
        explanation: compact ? `Delete file ${compact}.` : 'Delete a file.',
      };
    case 'list_dir':
    case 'ls':
    case 'sftp_list':
    case 'list_directory':
      return {
        title: base ? `List · ${base}` : 'List directory',
        badge: 'Dir',
        explanation: compact ? `List files in ${compact}.` : 'List directory contents.',
      };
    case 'grep':
    case 'rg':
    case 'glob':
    case 'find_by_name':
    case 'search_context':
    case 'grep_search':
      return {
        title: base ? `Search · ${base}` : 'Search codebase',
        badge: 'Search',
        explanation: 'Search files or symbols across the workspace.',
      };
    case 'run_command':
    case 'exec':
    case 'bash':
    case 'shell':
    case 'run':
    case 'run_background':
      return {
        title: 'Run command',
        badge: 'Cmd',
        explanation: node.commandRaw ? `Execute shell command: ${node.commandRaw}` : 'Execute a terminal command.',
      };
    case 'invoke_subagent':
    case 'spawn_agent':
      return {
        title: 'Invoke subagent',
        badge: 'Subagent',
        explanation: 'Delegate a scoped subtask to a child agent.',
      };
    case 'send_message':
      return {
        title: 'Message agent',
        badge: 'Message',
        explanation: 'Send a message to another agent session.',
      };
    case 'search_web':
      return {
        title: 'Web search',
        badge: 'Web',
        explanation: 'Search the web for documentation or facts.',
      };
    default:
      break;
  }

  switch (node.category) {
    case ToolCategory.Command:
      return {
        title: tool ? `Command · ${node.toolName}` : 'Run command',
        badge: 'Cmd',
        explanation: node.commandRaw ? `Execute command: ${node.commandRaw}` : 'Execute a command.',
      };
    case ToolCategory.FileRead:
      return {
        title: base ? `Read · ${base}` : `Read · ${node.toolName || 'file'}`,
        badge: 'Read',
        explanation: compact ? `Read ${compact}.` : 'Read file contents.',
      };
    case ToolCategory.FileWrite:
      return {
        title: base ? `Write · ${base}` : `Write · ${node.toolName || 'file'}`,
        badge: 'Write',
        explanation: compact ? `Write ${compact}.` : 'Write or update file.',
      };
    case ToolCategory.Search:
      return {
        title: tool ? `Search · ${node.toolName}` : 'Search',
        badge: 'Search',
        explanation: 'Search files, text, or symbols.',
      };
    case ToolCategory.Browser:
      return {
        title: tool ? `Browser · ${node.toolName}` : 'Browser action',
        badge: 'Browser',
        explanation: 'Perform an automated browser action.',
      };
    case ToolCategory.Subagent:
      return {
        title: tool ? `Subagent · ${node.toolName}` : 'Subagent action',
        badge: 'Subagent',
        explanation: 'Coordinate or run a child agent.',
      };
    case ToolCategory.MCP:
      return {
        title: tool ? `MCP · ${node.toolName}` : 'MCP tool',
        badge: 'MCP',
        explanation: `Call MCP tool ${node.toolName}.`,
      };
    case ToolCategory.Task:
      return {
        title: tool ? `Task · ${node.toolName}` : 'Task update',
        badge: 'Task',
        explanation: 'Update internal task or plan state.',
      };
    default:
      return {
        title: node.toolName ? `Tool · ${node.toolName}` : 'Tool step',
        badge: 'Tool',
        explanation: node.toolName ? `Invoke tool ${node.toolName}.` : 'Execute a tool step.',
      };
  }
}

export interface LocalizedNodeText {
  title: string;
  subtitle: string;
  badgeLabel: string;
  actionDigest: string;
  plainExplanation: string;
}

export function localizeNode(node: GraphNode, lang: Lang, _m?: Messages): LocalizedNodeText {
  if (lang === 'zh') {
    return {
      title: node.title,
      subtitle: node.subtitle,
      badgeLabel: node.badgeLabel,
      actionDigest: node.actionDigest,
      plainExplanation: node.plainExplanation,
    };
  }

  if (node.kind === 'SESSION') {
    const isSub = node.delegationDepth > 0 || Boolean(node.parentNodeId);
    const title = isSub ? translateSubagentTitle(node.title) : node.title;
    const parts = [`${node.turnCount} turns`, `${node.stepCount} steps`];
    if (node.subagentCount > 0) parts.push(`${node.subagentCount} subagents`);
    if (node.runningSubagentCount > 0) parts.push(`${node.runningSubagentCount} running`);
    return {
      title,
      subtitle: node.subtitle,
      badgeLabel: isSub ? 'Subagent' : 'Root',
      actionDigest: parts.join(' · '),
      plainExplanation: isSub
        ? `Child agent session (depth ${Math.max(1, node.delegationDepth)}) spawned by a parent tool step.`
        : 'Top-level user session. Turns run vertically on the left with tool steps and subagents branching right.',
    };
  }

  if (node.kind === 'TURN') {
    const prompt = (node.promptText || '').replace(/\s+/g, ' ').trim();
    const shortPrompt = prompt.length > 52 ? `${prompt.slice(0, 52)}…` : prompt;
    const digest =
      node.stepCount === 0
        ? 'No tool calls (direct reply)'
        : `${node.stepCount} ${node.stepCount === 1 ? 'step' : 'steps'}`;
    return {
      title: `Turn ${node.turnNumber}`,
      subtitle: shortPrompt || digest,
      badgeLabel: `Turn ${node.turnNumber}`,
      actionDigest: digest,
      plainExplanation: prompt
        ? `Turn ${node.turnNumber} user prompt: "${prompt}"`
        : `Turn ${node.turnNumber} with ${node.stepCount} tool steps.`,
    };
  }

  if (node.kind === 'STEP_MORE') {
    if (node.hiddenStepCount < 0) {
      return {
        title: '▲ Collapse intermediate steps',
        subtitle: '',
        badgeLabel: 'Fold',
        actionDigest: 'Keep opening, closing, failed, and subagent steps',
        plainExplanation: 'Click to collapse routine intermediate steps in this turn.',
      };
    }
    const n = node.hiddenStepCount;
    return {
      title: `⋯ Expand ${n} hidden ${n === 1 ? 'step' : 'steps'}`,
      subtitle: '',
      badgeLabel: `+${n}`,
      actionDigest: `${n} omitted`,
      plainExplanation: 'Click to expand all omitted steps in this turn.',
    };
  }

  if (node.kind === 'SERVER_OP') {
    return {
      title: node.toolName ? `Server op · ${node.toolName}` : 'Server operation',
      subtitle: compactDirPath(node.targetPath) || node.commandRaw || '',
      badgeLabel: 'Server',
      actionDigest: '',
      plainExplanation: 'Recorded remote or server-side operation.',
    };
  }

  const info = englishToolAction(node);
  const sub =
    compactDirPath(node.targetPath) ||
    (node.commandRaw ? (node.commandRaw.length > 64 ? `${node.commandRaw.slice(0, 64)}…` : node.commandRaw) : '') ||
    node.toolName;

  return {
    title: info.title,
    subtitle: sub,
    badgeLabel: info.badge,
    actionDigest: '',
    plainExplanation: info.explanation,
  };
}
