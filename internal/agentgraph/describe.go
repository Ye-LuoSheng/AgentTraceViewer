package agentgraph

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"
)

// ToolDescription holds human-readable Chinese labels derived from a raw tool call.
type ToolDescription struct {
	Title            string
	Subtitle         string
	BadgeLabel       string
	Category         ToolCategory
	PlainExplanation string
	HoverTooltip     string
}

// FriendlyPath holds a shortened display representation of a file path.
type FriendlyPath struct {
	Base        string
	ParentShort string
	CompactFull string
}

var (
	reUUIDSegment  = regexp.MustCompile(`(?i)/([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(/|$)`)
	reDriveOnly    = regexp.MustCompile(`^[A-Za-z]:$`)
	rePSOutputEnc  = regexp.MustCompile(`(?i)^try\s*\{\s*\$OutputEncoding[^}]*\}\s*catch\s*\{\}\s*;?\s*`)
	reLeadingCD    = regexp.MustCompile(`(?i)^(?:cd|Set-Location|Push-Location)\s+(?:-Path\s+)?["']?([^;"']+?)["']?\s*(?:;|&&)\s*(.+)$`)
	reQuotedPath   = regexp.MustCompile(`["']([A-Za-z]:[\\/][^"']+|/[^"']+|[^"'\s]+[\\/][^"']+)["']`)
	reBarePath     = regexp.MustCompile(`(?:^|\s)([A-Za-z]:[\\/][^\s;|]+|(?:\.\.?/|/)[A-Za-z0-9._\-/]+|[A-Za-z0-9._-]+(?:[\\/][A-Za-z0-9._-]+)+)`)
	reFileExt      = regexp.MustCompile(`(?i)(?:^|\s)["']?([A-Za-z0-9._-]+\.(?:ts|tsx|js|mjs|cjs|json|md|py|go|sh|ps1|sql|yml|yaml|prisma|exe|db))["']?(?:\s|$|;)`)
	reGitCommitMsg = regexp.MustCompile(`(?i)\bgit\s+commit\b.*?-m\s+["']([^"']+)["']`)
	reGitNewBranch = regexp.MustCompile(`(?i)\bgit\s+(?:checkout\s+-b|switch\s+-c)\s+([^\s;]+)`)
	reGitSwitchBr  = regexp.MustCompile(`(?i)\bgit\s+(?:checkout|switch)\s+([^\s;\-][^\s;]*)`)
	reGitDelBranch = regexp.MustCompile(`(?i)\bgit\s+branch\s+-[dD]\s+([^\s;]+)`)
	rePnpmFilter   = regexp.MustCompile(`(?i)--filter\s+([^\s;]+)`)
	reHTTPURL      = regexp.MustCompile(`(?i)(https?://[^\s"',)]+)`)
	rePyScript     = regexp.MustCompile(`(?i)\bpython3?\s+["']?([^"'\s;]+\.py)["']?`)
	reNodeScript   = regexp.MustCompile(`(?i)\bnode\s+["']?([^"'\s;]+\.(?:m?js|cjs))["']?`)
	reZhPhrase     = regexp.MustCompile(`([\p{Han}][A-Za-z0-9\p{Han}\s]{0,18}[\p{Han}])`)
	reClickTarget  = regexp.MustCompile(`(?i)\bclick\s+(?:on\s+)?(.+?)(?:\s+in\s+|\s+to\s+|$)`)
	reNavBack      = regexp.MustCompile(`(?i)^navigate\s+back\s+to\s+(.+)`)
	reNavTo        = regexp.MustCompile(`(?i)^navigate\s+to\s+(.+)`)
	reUUIDExact    = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f\-]{27}$`)
	reSelectPat    = regexp.MustCompile(`(?i)-Pattern\s+["']([^"']+)["']`)
)

// ParseFriendlyPath shortens long UUID segments and keeps the last two parent directories.
func ParseFriendlyPath(rawPath string) (FriendlyPath, bool) {
	trimmed := strings.TrimSpace(rawPath)
	trimmed = strings.Trim(trimmed, `"'`)
	if trimmed == "" {
		return FriendlyPath{}, false
	}
	normalized := strings.ReplaceAll(trimmed, `\`, `/`)
	normalized = reUUIDSegment.ReplaceAllString(normalized, `/$1…$2`)
	clean := strings.TrimRight(normalized, `/`)
	rawParts := strings.Split(clean, `/`)
	parts := make([]string, 0, len(rawParts))
	for _, p := range rawParts {
		if p != "" {
			parts = append(parts, p)
		}
	}
	if len(parts) == 0 {
		return FriendlyPath{}, false
	}
	base := parts[len(parts)-1]
	dirParts := parts[:len(parts)-1]
	drivePrefix := ""
	meaningful := make([]string, 0, len(dirParts))
	for _, p := range dirParts {
		if reDriveOnly.MatchString(p) {
			drivePrefix = strings.ToUpper(p)
		} else {
			meaningful = append(meaningful, p)
		}
	}
	var parentShort string
	switch {
	case len(meaningful) == 0:
		if drivePrefix != "" {
			parentShort = drivePrefix
		} else if len(dirParts) > 0 {
			parentShort = dirParts[0]
		} else if strings.HasPrefix(normalized, "/") {
			parentShort = "/"
		}
	case len(meaningful) <= 2:
		if drivePrefix != "" {
			parentShort = drivePrefix + "/" + strings.Join(meaningful, "/")
		} else {
			parentShort = strings.Join(meaningful, "/")
		}
	default:
		tail := strings.Join(meaningful[len(meaningful)-2:], "/")
		if drivePrefix != "" {
			parentShort = drivePrefix + "/…/" + tail
		} else {
			parentShort = "…/" + tail
		}
	}
	compact := base
	if parentShort != "" {
		compact = parentShort + "/" + base
	}
	return FriendlyPath{
		Base:        base,
		ParentShort: parentShort,
		CompactFull: compact,
	}, true
}

func collapseSpaces(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

// TruncateRunes collapses whitespace and caps string length by rune count.
func TruncateRunes(s string, maxRunes int) string {
	clean := collapseSpaces(s)
	if maxRunes <= 1 || utf8.RuneCountInString(clean) <= maxRunes {
		return clean
	}
	var b strings.Builder
	count := 0
	for _, r := range clean {
		if count >= maxRunes-1 {
			break
		}
		b.WriteRune(r)
		count++
	}
	b.WriteRune('…')
	return b.String()
}

func extractTargetFromCmd(cmd string) (FriendlyPath, bool) {
	if m := reQuotedPath.FindStringSubmatch(cmd); len(m) > 1 {
		if fp, ok := ParseFriendlyPath(m[1]); ok {
			return fp, true
		}
	}
	if m := reBarePath.FindStringSubmatch(cmd); len(m) > 1 {
		if fp, ok := ParseFriendlyPath(m[1]); ok {
			return fp, true
		}
	}
	if m := reFileExt.FindStringSubmatch(cmd); len(m) > 1 {
		if fp, ok := ParseFriendlyPath(m[1]); ok {
			return fp, true
		}
	}
	return FriendlyPath{}, false
}

func containsWordFold(haystack, word string) bool {
	lower := strings.ToLower(haystack)
	target := strings.ToLower(word)
	idx := 0
	for {
		pos := strings.Index(lower[idx:], target)
		if pos < 0 {
			return false
		}
		start := idx + pos
		end := start + len(target)
		leftOK := start == 0 || !isIdentChar(lower[start-1])
		rightOK := end == len(lower) || !isIdentChar(lower[end])
		if leftOK && rightOK {
			return true
		}
		idx = start + 1
	}
}

func isIdentChar(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= '0' && b <= '9') || b == '_' || b == '-'
}

func analyzeShellCommand(rawCmd, fallbackSummary string) (action, subtitle, explanation string) {
	if strings.TrimSpace(rawCmd) == "" {
		fb := "执行终端指令"
		if strings.TrimSpace(fallbackSummary) != "" {
			fb = TruncateRunes(fallbackSummary, 48)
		}
		exp := "在终端中执行命令。"
		if strings.TrimSpace(fallbackSummary) != "" {
			exp = "执行终端任务：" + collapseSpaces(fallbackSummary)
		}
		return "执行终端命令", fb, exp
	}

	body := rePSOutputEnc.ReplaceAllString(collapseSpaces(rawCmd), "")
	cwdBadge := ""
	if m := reLeadingCD.FindStringSubmatch(body); len(m) > 2 {
		if fp, ok := ParseFriendlyPath(m[1]); ok && fp.Base != "" {
			cwdBadge = "[" + fp.Base + "] "
		}
		body = strings.TrimSpace(m[2])
	}
	withCwd := func(detail string) string {
		return TruncateRunes(cwdBadge+detail, 64)
	}
	lower := strings.ToLower(body)

	// 1. Git commands
	if containsWordFold(body, "git") {
		switch {
		case strings.Contains(lower, "git push"):
			if strings.Contains(lower, "--dry-run") {
				return "模拟推送代码 (空跑校验)", withCwd(body), "执行 Git 模拟推送（--dry-run），验证远端分支权限与变更差异。"
			}
			if strings.Contains(lower, "--force") || strings.Contains(lower, " -f") {
				return "强制推送分支到远端", withCwd(body), "将本地整理后的 Git 分支强制推送至远程仓库。"
			}
			return "推送代码到远端仓库", withCwd(body), "执行 git push 将本地提交同步到远程仓库。"
		case strings.Contains(lower, "git commit"):
			if m := reGitCommitMsg.FindStringSubmatch(body); len(m) > 1 {
				return "提交代码变更 (Git)", TruncateRunes("说明："+m[1], 46), fmt.Sprintf("创建 Git 本地提交，说明为「%s」。", m[1])
			}
			return "提交代码变更 (Git)", withCwd(body), "将暂存区的代码变更创建为一次 Git 提交。"
		case strings.Contains(lower, "git add"):
			return "暂存代码改动 (git add)", withCwd(body), "将新增、修改或删除的文件加入 Git 暂存区。"
		case reGitNewBranch.MatchString(body):
			br := reGitNewBranch.FindStringSubmatch(body)[1]
			return "新建并切换分支 · " + br, withCwd(body), "创建新 Git 分支 " + br + " 并切换过去。"
		case reGitSwitchBr.MatchString(body):
			br := reGitSwitchBr.FindStringSubmatch(body)[1]
			return "切换 Git 分支 · " + br, withCwd(body), "将当前工作区切换到分支 " + br + "。"
		case strings.Contains(lower, "git merge"):
			return "合并 Git 分支代码", withCwd(body), "将目标分支的提交合并到当前分支。"
		case reGitDelBranch.MatchString(body):
			br := reGitDelBranch.FindStringSubmatch(body)[1]
			return "删除本地分支 · " + br, withCwd(body), "清理已不再需要的本地分支 " + br + "。"
		case strings.Contains(lower, "git clone"):
			return "克隆远程代码仓库", withCwd(body), "执行 git clone 拉取远程代码仓库到本地目录。"
		case strings.Contains(lower, "git log") || strings.Contains(lower, "git show") || strings.Contains(lower, "git rev-list"):
			return "查看 Git 提交历史", withCwd(body), "读取仓库的提交记录或提交详情。"
		case strings.Contains(lower, "git diff"):
			return "对比 Git 代码差异", withCwd(body), "对比工作区、暂存区或不同分支之间的代码改动。"
		case strings.Contains(lower, "git status"):
			return "查看 Git 变更状态", withCwd(body), "检查当前工作区已修改、已删除及未跟踪的文件列表。"
		case strings.Contains(lower, "git branch"):
			return "查看 Git 分支列表", withCwd(body), "列出当前仓库的本地或远程分支信息。"
		}
	}

	// 2. Build / check / Go / Node
	switch {
	case strings.Contains(lower, "viva build") || (strings.Contains(lower, "./cmd/viva") && strings.Contains(lower, "build")):
		return "编译打包 Viva 桌面客户端", withCwd(body), "通过 Viva 构建工具链编译生成原生桌面可执行程序。"
	case strings.Contains(lower, "go vet"):
		return "执行 Go 静态语法与类型检查", withCwd(body), "运行 go vet 校验全部 Go 包的静态类型与调用合法性。"
	case strings.Contains(lower, "gofmt"):
		return "格式化 Go 源代码 (gofmt)", withCwd(body), "使用 gofmt 统一格式化 Go 源码文件。"
	case strings.Contains(lower, "go build"):
		return "编译 Go 可执行程序", withCwd(body), "运行 go build 编译生成二进制可执行文件。"
	case (strings.Contains(lower, "pnpm") && strings.Contains(lower, "typecheck")) || (strings.Contains(lower, "tsc") && strings.Contains(lower, "--noemit")):
		return "执行 TypeScript 类型检查", withCwd(body), "对代码进行静态类型校验，确认无语法与类型错误。"
	case (containsWordFold(body, "pnpm") || containsWordFold(body, "npm") || containsWordFold(body, "yarn") || containsWordFold(body, "vite")) && containsWordFold(body, "build"):
		if m := rePnpmFilter.FindStringSubmatch(body); len(m) > 1 {
			return "编译构建 · " + m[1], withCwd(body), "编译构建工作区子包 " + m[1] + "。"
		}
		return "编译构建项目产物", withCwd(body), "执行项目生产环境打包编译。"
	case (containsWordFold(body, "pnpm") || containsWordFold(body, "npm") || containsWordFold(body, "yarn")) && (containsWordFold(body, "install") || containsWordFold(body, "ci")):
		return "安装项目依赖包", withCwd(body), "安装或更新项目的第三方依赖库。"
	case containsWordFold(body, "prisma") || strings.Contains(lower, "db:push") || strings.Contains(lower, "db:generate"):
		return "同步/校验数据库结构", withCwd(body), "生成数据访问客户端或同步数据库表结构。"
	case strings.Contains(lower, "watch.mjs"):
		return "启动实时会话日志监听器", "监听 Antigravity 会话增量并自动入库", "在后台启动会话监听进程，采集 AI 会话日志变动。"
	case strings.Contains(lower, "dist/main.js") || strings.Contains(lower, `dist\main.js`) || ((containsWordFold(body, "pnpm") || containsWordFold(body, "npm")) && (containsWordFold(body, "dev") || containsWordFold(body, "start"))):
		return "启动本地应用服务", withCwd(body), "启动后端 API 服务或前端开发服务器。"
	}

	// 3. File / directory commands
	switch {
	case (containsWordFold(body, "new-item") && containsWordFold(body, "directory")) || containsWordFold(body, "mkdir"):
		return "新建文件夹目录", withCwd(body), "在文件系统中新建文件夹目录。"
	case containsWordFold(body, "remove-item") || containsWordFold(body, "rm"):
		if fp, ok := extractTargetFromCmd(body); ok && fp.Base != "" {
			return "删除文件/目录 · " + fp.Base, "移除 " + fp.CompactFull, "删除目标路径 " + fp.CompactFull + "。"
		}
		return "清理删除文件或目录", withCwd(body), "执行删除命令清理指定文件或目录。"
	case containsWordFold(body, "get-content") || containsWordFold(body, "cat") || containsWordFold(body, "head") || containsWordFold(body, "tail"):
		if fp, ok := extractTargetFromCmd(body); ok && fp.Base != "" {
			return "查看文件内容 · " + fp.Base, "路径：" + fp.CompactFull, "在终端中读取文件 " + fp.CompactFull + " 的内容。"
		}
		return "查看文本文件内容", withCwd(body), "在终端中读取输出文本文件内容。"
	case containsWordFold(body, "select-string") || containsWordFold(body, "rg") || containsWordFold(body, "grep"):
		if m := reSelectPat.FindStringSubmatch(body); len(m) > 1 {
			return "搜索代码关键字引用", TruncateRunes("检索："+m[1], 46), "在代码或文档中按正则表达式检索匹配行。"
		}
		return "搜索代码关键字引用", withCwd(body), "在代码或文档中按正则表达式检索匹配行。"
	case containsWordFold(body, "get-childitem") || containsWordFold(body, "ls") || containsWordFold(body, "dir") || containsWordFold(body, "tree"):
		return "查看目录文件列表", withCwd(body), "扫描并列出指定目录下的文件与子目录。"
	}

	// 4. HTTP / network / process / SSH
	switch {
	case containsWordFold(body, "invoke-restmethod") || containsWordFold(body, "invoke-webrequest") || containsWordFold(body, "curl") || containsWordFold(body, "wget"):
		rawURL := ""
		if m := reHTTPURL.FindStringSubmatch(body); len(m) > 1 {
			rawURL = m[1]
		}
		pathPart := rawURL
		if parsed, err := url.Parse(rawURL); err == nil && parsed.Host != "" {
			pathPart = parsed.Host + parsed.Path
		}
		act := "请求本地/远端 HTTP 接口"
		if strings.Contains(rawURL, "/health") {
			act = "检查服务健康状态 (/health)"
		}
		sub := withCwd(body)
		if pathPart != "" {
			sub = TruncateRunes("请求 "+pathPart, 46)
		}
		return act, sub, "发送 HTTP 请求并校验响应数据。"
	case containsWordFold(body, "get-nettcpconnection") || containsWordFold(body, "netstat") || containsWordFold(body, "ss") || containsWordFold(body, "lsof"):
		return "检查端口占用与监听状态", withCwd(body), "查询 TCP 端口监听与对应进程状态。"
	case containsWordFold(body, "stop-process") || containsWordFold(body, "taskkill") || containsWordFold(body, "kill"):
		return "停止后台运行进程", withCwd(body), "终止指定的进程实例。"
	case containsWordFold(body, "scp"):
		return "上传传输文件到服务器 (SCP)", withCwd(body), "通过 SCP 协议在本地与远程服务器之间传输文件。"
	case containsWordFold(body, "ssh"):
		return "远程执行服务器命令 (SSH)", withCwd(body), "通过 SSH 在远程 Linux 服务器上执行命令。"
	}

	// 5. Python / Node scripts
	if strings.Contains(lower, "python -c") || strings.Contains(lower, "python3 -c") {
		sub := withCwd(body)
		if fallbackSummary != "" {
			sub = TruncateRunes("用途："+fallbackSummary, 46)
		}
		return "运行 Python 数据处理片段", sub, "通过 python -c 执行内联脚本处理数据。"
	}
	if m := rePyScript.FindStringSubmatch(body); len(m) > 1 {
		if fp, ok := ParseFriendlyPath(m[1]); ok {
			return "运行 Python 脚本 · " + fp.Base, "脚本：" + fp.CompactFull, "执行 Python 脚本 " + fp.CompactFull + "。"
		}
	}
	if strings.Contains(lower, "node -e") {
		sub := withCwd(body)
		if fallbackSummary != "" {
			sub = TruncateRunes("用途："+fallbackSummary, 46)
		}
		return "运行 Node.js 内联脚本", sub, "通过 node -e 执行一段内联 JavaScript 代码。"
	}
	if m := reNodeScript.FindStringSubmatch(body); len(m) > 1 {
		if fp, ok := ParseFriendlyPath(m[1]); ok {
			return "运行 Node 脚本 · " + fp.Base, "脚本：" + fp.CompactFull, "使用 Node.js 执行脚本文件 " + fp.CompactFull + "。"
		}
	}

	exp := "在系统 Shell 中执行命令。"
	if fallbackSummary != "" {
		exp = "执行终端命令（" + collapseSpaces(fallbackSummary) + "）。"
	}
	return "执行终端命令", withCwd(body), exp
}

func translateBrowserAction(rawSummary string) (action, subtitle, explanation string) {
	s := collapseSpaces(rawSummary)
	if s == "" {
		return "浏览器页面操作", "在内置浏览器中执行交互或检查", "通过内置浏览器查看或操作页面。"
	}
	if m := reNavBack.FindStringSubmatch(s); len(m) > 1 {
		return "浏览器返回页面", TruncateRunes("返回："+m[1], 46), "在浏览器中返回目标页面（" + m[1] + "）。"
	}
	if m := reNavTo.FindStringSubmatch(s); len(m) > 1 {
		target := m[1]
		if u := reHTTPURL.FindStringSubmatch(s); len(u) > 1 {
			target = u[1]
		}
		return "浏览器打开页面", TruncateRunes("访问 "+target, 46), "在内置浏览器中导航打开 " + target + " 并检查渲染状态。"
	}
	lower := strings.ToLower(s)
	if strings.Contains(lower, "fill") && (strings.Contains(lower, "login") || strings.Contains(lower, "form") || strings.Contains(lower, "credential")) {
		return "浏览器填写表单并提交", "自动输入表单字段并触发提交", "在页面中填写表单数据并提交（" + s + "）。"
	}
	if strings.Contains(lower, "scroll down") {
		return "浏览器向下滚动页面", "滚动浏览页面下方区域内容", "向下滚动浏览器视口以检查完整页面内容。"
	}
	if strings.Contains(lower, "inspect network") {
		return "检查浏览器网络请求", "查看接口请求状态码与返回载荷", "检查浏览器中的 HTTP 网络请求与响应情况。"
	}
	if containsWordFold(s, "click") {
		clickTarget := s
		if zh := reZhPhrase.FindStringSubmatch(s); len(zh) > 1 {
			clickTarget = zh[1]
		} else if cm := reClickTarget.FindStringSubmatch(s); len(cm) > 1 {
			clickTarget = cm[1]
		}
		clickTarget = strings.TrimSpace(clickTarget)
		return "浏览器点击页面元素", TruncateRunes("点击「"+clickTarget+"」", 46), "在页面中执行点击交互（目标：" + clickTarget + "）。"
	}
	return "浏览器页面交互", TruncateRunes(s, 46), "执行浏览器自动化操作：" + s
}

// DescribeToolStep produces a semantic Chinese card title, subtitle, category, and explanation.
func DescribeToolStep(toolName, targetPath, commandRaw, summary string, stepIndex int) ToolDescription {
	_ = stepIndex
	prefix := ""
	rawName := strings.TrimSpace(toolName)
	if rawName == "" {
		rawName = "tool"
	}
	lower := strings.ToLower(rawName)
	pathInfo, hasPath := ParseFriendlyPath(targetPath)
	if !hasPath && (strings.HasPrefix(summary, "/") || (len(summary) > 2 && summary[1] == ':')) {
		pathInfo, hasPath = ParseFriendlyPath(summary)
	}

	firstNonEmpty := func(vals ...string) string {
		for _, v := range vals {
			if strings.TrimSpace(v) != "" {
				return strings.TrimSpace(v)
			}
		}
		return ""
	}

	// 1. File reads (including DSH read_image)
	switch lower {
	case "read_file", "read", "view_file", "inspect_local_file", "view_file_outline", "view_code_item", "read_image":
		act := "读取文件内容"
		badge := "读取"
		if lower == "read_image" {
			act = "查看图像文件"
			badge = "图像"
		}
		sub := TruncateRunes(firstNonEmpty(summary, targetPath, "未记录路径"), 62)
		exp := "读取文件内容以分析上下文。"
		if hasPath {
			if lower == "read_image" {
				act = "查看图像 · " + pathInfo.Base
			} else {
				act = "读取 · " + pathInfo.Base
			}
			sub = pathInfo.CompactFull
			exp = "读取查看文件 " + pathInfo.CompactFull + " 的内容。"
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         sub,
			BadgeLabel:       badge,
			Category:         CatFileRead,
			PlainExplanation: exp,
			HoverTooltip:     firstNonEmpty(targetPath, summary, rawName),
		}

	// 2. File edits
	case "edit_file", "edit", "multiedit", "notebookedit", "replace", "replace_file_content", "multi_replace_file_content", "apply_patch":
		act := "修改文件内容"
		if lower == "apply_patch" {
			act = "应用代码补丁 (Patch)"
		}
		sub := TruncateRunes(firstNonEmpty(summary, targetPath, "未记录路径"), 62)
		exp := "修改已有文件的内容。"
		if hasPath {
			act = "修改 · " + pathInfo.Base
			sub = pathInfo.CompactFull
			exp = "对已有文件 " + pathInfo.CompactFull + " 进行代码或文本修改。"
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         sub,
			BadgeLabel:       "修改",
			Category:         CatFileWrite,
			PlainExplanation: exp,
			HoverTooltip:     firstNonEmpty(targetPath, summary, rawName),
		}

	// 3. File creation / writes
	case "write_file", "write", "create_file", "sftp_write", "write_remote_file":
		act := "新建/写入文件"
		sub := TruncateRunes(firstNonEmpty(summary, targetPath, "未记录路径"), 62)
		exp := "向磁盘创建或写入新文件。"
		if hasPath {
			act = "写入 · " + pathInfo.Base
			sub = pathInfo.CompactFull
			exp = "创建或完整写入文件 " + pathInfo.CompactFull + "。"
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         sub,
			BadgeLabel:       "写入",
			Category:         CatFileWrite,
			PlainExplanation: exp,
			HoverTooltip:     firstNonEmpty(targetPath, summary, rawName),
		}

	// 4. File deletes
	case "delete_file", "remove_file", "sftp_remove", "sftp_delete":
		act := "删除文件"
		sub := "移除指定文件"
		exp := "删除指定的文件。"
		if hasPath {
			act = "删除 · " + pathInfo.Base
			sub = pathInfo.CompactFull
			exp = "删除文件 " + pathInfo.CompactFull + "。"
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         sub,
			BadgeLabel:       "删除",
			Category:         CatFileWrite,
			PlainExplanation: exp,
			HoverTooltip:     firstNonEmpty(targetPath, rawName),
		}

	// 5. Directory & code search
	case "list_dir", "ls", "sftp_list", "list_directory":
		act := "查看目录结构"
		sub := TruncateRunes(firstNonEmpty(targetPath, summary, "当前目录"), 46)
		if hasPath {
			act = "浏览目录 · " + pathInfo.Base
			sub = "路径：" + pathInfo.CompactFull
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         sub,
			BadgeLabel:       "浏览目录",
			Category:         CatFileRead,
			PlainExplanation: "列出指定文件夹下的子目录与文件清单。",
			HoverTooltip:     firstNonEmpty(targetPath, summary, rawName),
		}
	case "grep_search", "grep":
		kw := firstNonEmpty(summary, targetPath)
		sub := "按规则检索代码库文本"
		if kw != "" {
			sub = TruncateRunes("搜索："+kw, 46)
		}
		return ToolDescription{
			Title:            prefix + "搜索代码关键字",
			Subtitle:         sub,
			BadgeLabel:       "代码搜索",
			Category:         CatSearch,
			PlainExplanation: "在代码库中按正则表达式或关键字全局搜索匹配内容。",
			HoverTooltip:     firstNonEmpty(kw, rawName),
		}
	case "find_by_name", "glob":
		pat := firstNonEmpty(summary, targetPath)
		sub := "按通配符检索文件路径"
		if pat != "" {
			sub = TruncateRunes("匹配："+pat, 46)
		}
		return ToolDescription{
			Title:            prefix + "按名称查找文件",
			Subtitle:         sub,
			BadgeLabel:       "查找文件",
			Category:         CatSearch,
			PlainExplanation: "按文件名或通配模式检索工作区文件路径。",
			HoverTooltip:     firstNonEmpty(pat, rawName),
		}

	// 6. Shell / SSH / PowerShell / Codex exec command execution
	case "run_command", "bash", "pwsh", "powershell", "exec", "exec_command", "shell", "run", "run_background", "terminal_run", "send_command", "execute_command":
		act, sub, exp := analyzeShellCommand(firstNonEmpty(commandRaw, targetPath), summary)
		badge := "终端命令"
		if lower == "run_background" {
			badge = "后台命令"
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         sub,
			BadgeLabel:       badge,
			Category:         CatCommand,
			PlainExplanation: exp,
			HoverTooltip:     firstNonEmpty(commandRaw, summary, rawName),
		}

	// 7. Subagent & Agent Team orchestration (Antigravity + DeepSeek DSH + Codex + Claude Code)
	case "invoke_subagent", "define_subagent", "manage_subagents", "swarm", "spawn_teammate", "spawn_agent", "subagent", "task", "agent", "wait_agent", "wait", "list_agents", "interrupt_agent":
		act := "派发子代理任务"
		badge := "委派"
		switch lower {
		case "define_subagent":
			act = "定义子代理角色"
		case "manage_subagents", "list_agents":
			act = "查询活动子代理状态"
			badge = "代理列表"
		case "wait_agent", "wait":
			act = "等待子代理/任务完成"
			badge = "等待协作"
		case "interrupt_agent":
			act = "中断子代理执行"
			badge = "中断代理"
		case "spawn_teammate", "spawn_agent":
			act = "派发团队协作子代理"
		}
		sub := "启动独立子会话协作处理"
		if summary != "" {
			sub = TruncateRunes(summary, 58)
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         sub,
			BadgeLabel:       badge,
			Category:         CatSubagent,
			PlainExplanation: act + "（" + firstNonEmpty(summary, "多代理协作") + "）。",
			HoverTooltip:     firstNonEmpty(summary, rawName),
		}
	case "send_message":
		rawTarget := strings.TrimSpace(firstNonEmpty(summary, targetPath))
		sub := "向协作会话返回执行结果"
		if reUUIDExact.MatchString(rawTarget) {
			sub = "发往会话 " + rawTarget[:8] + "…"
		} else if rawTarget != "" {
			sub = TruncateRunes("目标："+rawTarget, 58)
		}
		return ToolDescription{
			Title:            prefix + "发送代理协作消息",
			Subtitle:         sub,
			BadgeLabel:       "代理通信",
			Category:         CatSubagent,
			PlainExplanation: "在多代理会话之间传递任务指令或核验结论。",
			HoverTooltip:     firstNonEmpty(rawTarget, rawName),
		}

	// 8. Background task, Team Taskboard, Goal, Skill & user interaction tools
	case "team_task_create", "team_task_update", "team_task_get", "team_task_list", "todo_write", "todowrite", "todoread", "create_goal", "update_goal", "get_goal":
		act := "管理协作任务看板"
		badge := "任务看板"
		switch lower {
		case "team_task_create":
			act = "创建团队协作任务"
		case "team_task_update":
			act = "更新团队任务进度"
		case "team_task_get", "team_task_list":
			act = "读取团队任务清单"
		case "todo_write", "todowrite", "todoread":
			act = "更新执行待办清单 (Todo)"
			badge = "待办"
		case "create_goal", "update_goal", "get_goal":
			act = "规划/同步长程目标 (Goal)"
			badge = "目标"
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         TruncateRunes(firstNonEmpty(summary, targetPath, "多代理任务编排"), 58),
			BadgeLabel:       badge,
			Category:         CatTask,
			PlainExplanation: act + "。",
			HoverTooltip:     firstNonEmpty(summary, rawName),
		}
	case "present":
		return ToolDescription{
			Title:            prefix + "向用户交付阶段成果文件",
			Subtitle:         TruncateRunes(firstNonEmpty(summary, targetPath, "汇总交付产物清单"), 58),
			BadgeLabel:       "交付",
			Category:         CatTask,
			PlainExplanation: "整理并向用户展示本阶段产出的关键文件与说明。",
			HoverTooltip:     firstNonEmpty(summary, targetPath, rawName),
		}
	case "skill", "load_workspace_dependencies", "working_directory":
		act := "加载专业技能模块 (Skill)"
		badge := "技能"
		if lower != "skill" {
			act = "加载工作区环境与依赖"
			badge = "环境"
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         TruncateRunes(firstNonEmpty(summary, targetPath, rawName), 58),
			BadgeLabel:       badge,
			Category:         CatTask,
			PlainExplanation: act + "。",
			HoverTooltip:     firstNonEmpty(summary, targetPath, rawName),
		}
	case "manage_task", "job_output", "job_kill", "job_list":
		actKey := strings.ToLower(strings.TrimSpace(firstNonEmpty(summary, targetPath)))
		act, sub := "管理后台任务", "查询或操作后台运行进程"
		switch {
		case actKey == "status" || lower == "job_output":
			act, sub = "查看后台任务输出", firstNonEmpty(summary, "读取后台进程存活状态与最新输出")
		case actKey == "list" || lower == "job_list":
			act, sub = "列出运行中后台任务", "查看当前挂载的后台守护进程"
		case actKey == "kill" || lower == "job_kill":
			act, sub = "停止后台运行任务", firstNonEmpty(summary, "终止指定的后台任务进程")
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         TruncateRunes(sub, 58),
			BadgeLabel:       "后台任务",
			Category:         CatTask,
			PlainExplanation: act + "：" + sub + "。",
			HoverTooltip:     firstNonEmpty(summary, rawName),
		}
	case "ask_question", "ask_user_question":
		return ToolDescription{
			Title:            prefix + "向用户确认方案选项",
			Subtitle:         TruncateRunes(firstNonEmpty(summary, "等待用户交互选择"), 58),
			BadgeLabel:       "用户确认",
			Category:         CatTask,
			PlainExplanation: "向用户展示结构化多选问题以确认架构或执行决策。",
			HoverTooltip:     firstNonEmpty(summary, rawName),
		}
	case "search_web", "web_search", "websearch", "read_url_content", "web_fetch", "webfetch":
		act := "检索外部网页与文档"
		if lower == "web_fetch" || lower == "webfetch" || lower == "read_url_content" {
			act = "抓取读取网页文档内容"
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         TruncateRunes(firstNonEmpty(summary, targetPath, "网络资料查询"), 58),
			BadgeLabel:       "网页检索",
			Category:         CatSearch,
			PlainExplanation: "查询网页内容或在线技术文档。",
			HoverTooltip:     firstNonEmpty(summary, targetPath, rawName),
		}
	}

	// DSH AIDoc / Hindsight / REA MCP tools
	if strings.HasPrefix(lower, "mcp__aidoc__") {
		act := "读取项目架构记忆 (AIDoc)"
		if strings.Contains(lower, "update") || strings.Contains(lower, "init") {
			act = "更新同步项目文档库 (AIDoc)"
		}
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         TruncateRunes(firstNonEmpty(summary, pathInfo.CompactFull, targetPath, rawName), 58),
			BadgeLabel:       "知识库",
			Category:         CatMCP,
			PlainExplanation: "调用 AIDoc MCP 同步或查询项目的结构化架构上下文。",
			HoverTooltip:     firstNonEmpty(targetPath, summary, rawName),
		}
	}
	if strings.HasPrefix(lower, "hindsight_") {
		return ToolDescription{
			Title:            prefix + "检索/沉淀历史经验库 (Hindsight)",
			Subtitle:         TruncateRunes(firstNonEmpty(summary, targetPath, rawName), 58),
			BadgeLabel:       "经验库",
			Category:         CatSearch,
			PlainExplanation: "查询或记录跨会话开发经验知识页。",
			HoverTooltip:     firstNonEmpty(summary, rawName),
		}
	}
	if strings.HasPrefix(lower, "mcp__rea__") && !strings.Contains(lower, "browser") && !strings.Contains(lower, "web_") {
		return ToolDescription{
			Title:            prefix + "执行逆向与二进制分析 (REA)",
			Subtitle:         TruncateRunes(firstNonEmpty(summary, pathInfo.CompactFull, targetPath, rawName), 58),
			BadgeLabel:       "逆向分析",
			Category:         CatMCP,
			PlainExplanation: "通过 REA MCP 分析目标二进制产物或运行时特征。",
			HoverTooltip:     firstNonEmpty(targetPath, summary, rawName),
		}
	}

	// Browser tools (substring match)
	if strings.Contains(lower, "browser") || strings.Contains(lower, "webview") || strings.Contains(lower, "page_screenshot") || strings.Contains(lower, "web_page") || strings.Contains(lower, "web_screenshot") {
		act, sub, exp := translateBrowserAction(firstNonEmpty(summary, targetPath))
		return ToolDescription{
			Title:            prefix + act,
			Subtitle:         sub,
			BadgeLabel:       "浏览器",
			Category:         CatBrowser,
			PlainExplanation: exp,
			HoverTooltip:     firstNonEmpty(summary, targetPath, rawName),
		}
	}

	// Fallback generic MCP or custom tool
	sub := TruncateRunes(firstNonEmpty(summary, commandRaw, targetPath, "调用工具 "+rawName), 46)
	cat := CatOther
	badge := "工具步骤"
	if strings.HasPrefix(lower, "mcp_") || strings.Contains(lower, "ssh") || strings.Contains(lower, "host") {
		cat = CatMCP
		badge = "远程操作"
	}
	return ToolDescription{
		Title:            prefix + "调用工具 · " + rawName,
		Subtitle:         sub,
		BadgeLabel:       badge,
		Category:         cat,
		PlainExplanation: "执行工具 " + rawName + "（" + firstNonEmpty(summary, "无附加摘要") + "）。",
		HoverTooltip:     firstNonEmpty(summary, commandRaw, targetPath, rawName),
	}
}

// SummarizeTurnActions condenses a turn's tool descriptions into a single concise Chinese line.
func SummarizeTurnActions(promptSnippet string, descs []ToolDescription) string {
	cleanPrompt := collapseSpaces(promptSnippet)
	if len(descs) == 0 {
		if cleanPrompt != "" {
			return TruncateRunes("提问："+cleanPrompt, 44)
		}
		return "纯文本回复（无工具调用）"
	}
	var reads, writes, cmds, searches, browsers, subagents, mcps int
	for _, d := range descs {
		switch d.Category {
		case CatFileRead:
			reads++
		case CatFileWrite:
			writes++
		case CatCommand:
			cmds++
		case CatSearch:
			searches++
		case CatBrowser:
			browsers++
		case CatSubagent:
			subagents++
		case CatMCP:
			mcps++
		}
	}
	parts := make([]string, 0, 4)
	if writes > 0 {
		parts = append(parts, fmt.Sprintf("改动 %d 处文件", writes))
	}
	if cmds > 0 {
		parts = append(parts, fmt.Sprintf("执行 %d 条命令", cmds))
	}
	if reads+searches > 0 {
		parts = append(parts, fmt.Sprintf("查阅/检索 %d 次", reads+searches))
	}
	if browsers > 0 {
		parts = append(parts, fmt.Sprintf("浏览器 %d 步", browsers))
	}
	if subagents > 0 {
		parts = append(parts, fmt.Sprintf("子代理协作 %d 次", subagents))
	}
	if mcps > 0 {
		parts = append(parts, fmt.Sprintf("主机操作 %d 次", mcps))
	}
	if len(parts) == 0 {
		parts = append(parts, fmt.Sprintf("执行 %d 个步骤", len(descs)))
	}
	joined := strings.Join(parts, " · ")
	if cleanPrompt != "" {
		return TruncateRunes(cleanPrompt+" — "+joined, 54)
	}
	return TruncateRunes(joined, 54)
}

// SummarizeTurnActionCounts produces a compact category breakdown for Turn cards.
func SummarizeTurnActionCounts(descs []ToolDescription) string {
	if len(descs) == 0 {
		return "无工具调用（直接回复）"
	}
	cats := make([]ToolCategory, len(descs))
	for i, d := range descs {
		cats[i] = d.Category
	}
	return fmt.Sprintf("共 %d 步 · %s", len(descs), formatCategoryCounts(cats))
}

// SummarizeNodeCategoryCounts formats category counts for an omitted slice of step GraphNodes.
func SummarizeNodeCategoryCounts(nodes []GraphNode) string {
	if len(nodes) == 0 {
		return ""
	}
	cats := make([]ToolCategory, len(nodes))
	for i, n := range nodes {
		cats[i] = n.Category
	}
	return formatCategoryCounts(cats)
}

func formatCategoryCounts(cats []ToolCategory) string {
	var reads, writes, cmds, searches, browsers, subagents, mcps, others int
	for _, c := range cats {
		switch c {
		case CatFileRead:
			reads++
		case CatFileWrite:
			writes++
		case CatCommand:
			cmds++
		case CatSearch:
			searches++
		case CatBrowser:
			browsers++
		case CatSubagent:
			subagents++
		case CatMCP:
			mcps++
		default:
			others++
		}
	}
	parts := make([]string, 0, 5)
	if writes > 0 {
		parts = append(parts, fmt.Sprintf("修改 ×%d", writes))
	}
	if cmds > 0 {
		parts = append(parts, fmt.Sprintf("命令 ×%d", cmds))
	}
	if reads > 0 {
		parts = append(parts, fmt.Sprintf("读取 ×%d", reads))
	}
	if searches > 0 {
		parts = append(parts, fmt.Sprintf("检索 ×%d", searches))
	}
	if browsers > 0 {
		parts = append(parts, fmt.Sprintf("浏览器 ×%d", browsers))
	}
	if subagents > 0 {
		parts = append(parts, fmt.Sprintf("委派 ×%d", subagents))
	}
	if mcps > 0 {
		parts = append(parts, fmt.Sprintf("远程 ×%d", mcps))
	}
	if others > 0 && len(parts) == 0 {
		parts = append(parts, fmt.Sprintf("操作 ×%d", others))
	}
	return strings.Join(parts, " · ")
}
