package agentgraph

import "regexp"

var (
	rePEMPrivateKey = regexp.MustCompile(`-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----`)
	reOpenAIKey     = regexp.MustCompile(`\bsk-(?:proj-|ant-|or-|live-|test-)?[A-Za-z0-9_-]{16,}\b`)
	reGitHubToken   = regexp.MustCompile(`\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b`)
	reAWSAccessKey  = regexp.MustCompile(`\bAKIA[0-9A-Z]{16}\b`)
	reAuthHeader    = regexp.MustCompile(`(?i)\b(Bearer|Basic)\s+([A-Za-z0-9._~+/=-]{12,})`)
	reDBURLPassword = regexp.MustCompile(`(?i)\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp)://([^:\s/@]+):([^@\s/]+)@`)
	reKeyValueSec   = regexp.MustCompile(`(?i)\b(password|passwd|pwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|client[_-]?secret|auth[_-]?token)\s*([=:])\s*(['"]?)([^\s'"\r\n,;]{6,})(['"]?)`)
)

// RedactSecrets replaces common credentials and tokens with typed placeholders.
// It leaves already-redacted markers untouched.
func RedactSecrets(s string) string {
	if s == "" {
		return s
	}
	out := rePEMPrivateKey.ReplaceAllString(s, "[REDACTED:PRIVATE_KEY]")
	out = reOpenAIKey.ReplaceAllString(out, "[REDACTED:API_KEY]")
	out = reGitHubToken.ReplaceAllString(out, "[REDACTED:GITHUB_TOKEN]")
	out = reAWSAccessKey.ReplaceAllString(out, "[REDACTED:AWS_KEY]")
	out = reAuthHeader.ReplaceAllString(out, "$1 [REDACTED:TOKEN]")
	out = reDBURLPassword.ReplaceAllString(out, "$1://$2:[REDACTED:PASSWORD]@")
	out = reKeyValueSec.ReplaceAllStringFunc(out, func(match string) string {
		parts := reKeyValueSec.FindStringSubmatch(match)
		if len(parts) < 6 {
			return match
		}
		val := parts[4]
		if len(val) >= 10 && val[:10] == "[REDACTED:" {
			return match
		}
		return parts[1] + parts[2] + parts[3] + "[REDACTED:SECRET]" + parts[5]
	})
	return out
}
