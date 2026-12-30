package agentgraph

import (
	"log"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"sync/atomic"
	"time"
)

// EngineOptions configures host scoping, retention, and redaction.
type EngineOptions struct {
	HostSource    Source
	RetentionDays int
	MaxSessions   int
	DisableRedact bool
}

// Engine runs background incremental synchronization from local Antigravity,
// DeepSeek DSH, Codex, and Claude Code stores into agent-graph.db and wakes subscribers on change.
type Engine struct {
	store         *Store
	dbPath        string
	hostSource    Source
	retentionDays int
	maxSessions   int
	ag            *antigravitySyncer
	dsh           *dshSyncer
	codex         *codexSyncer
	claude        *claudeCodeSyncer

	revision atomic.Uint64
	syncing  atomic.Bool

	mu          sync.Mutex
	nextSubID   int
	subscribers map[int]func()

	trigger chan struct{}
	done    chan struct{}
	wg      sync.WaitGroup
}

// ResolveGraphDBPath returns the agent-graph.db path inside dataDir (or the default
// user config directory when dataDir is empty).
func ResolveGraphDBPath(dataDir string) string {
	if dataDir == "" {
		dir, err := os.UserConfigDir()
		if err != nil || dir == "" {
			dir = os.TempDir()
		}
		dataDir = filepath.Join(dir, "AgentTraceViewer")
	}
	return filepath.Join(dataDir, "agent-graph.db")
}

// NewEngine opens agent-graph.db and starts the background incremental watcher
// across all supported local agent runtimes.
func NewEngine(dataDir string) *Engine {
	return NewEngineWithHost(dataDir, SourceAll)
}

// NewEngineWithHost opens agent-graph.db and scopes default syncing to hostSource
// unless the persisted sync_all_agents preference is enabled.
func NewEngineWithHost(dataDir string, hostSource Source) *Engine {
	return NewEngineWithOptions(dataDir, EngineOptions{
		HostSource:    hostSource,
		RetentionDays: 30,
		MaxSessions:   200,
	})
}

// NewEngineWithOptions opens agent-graph.db with full retention and redaction options.
func NewEngineWithOptions(dataDir string, opts EngineOptions) *Engine {
	dbPath := ResolveGraphDBPath(dataDir)
	store, err := OpenStore(dbPath)
	if err != nil {
		log.Printf("agent-trace-viewer: agent graph store disabled: %v", err)
		return nil
	}
	store.SetRedactEnabled(!opts.DisableRedact)
	e := &Engine{
		store:         store,
		dbPath:        dbPath,
		hostSource:    opts.HostSource,
		retentionDays: opts.RetentionDays,
		maxSessions:   opts.MaxSessions,
		ag:            newAntigravitySyncer(),
		dsh:           newDSHSyncer(),
		codex:         newCodexSyncer(),
		claude:        newClaudeCodeSyncer(),
		subscribers:   make(map[int]func()),
		trigger:       make(chan struct{}, 1),
		done:          make(chan struct{}),
	}
	e.revision.Store(1)
	e.wg.Add(1)
	go e.loop()
	return e
}

// HostSource returns the configured host runtime source (empty for standalone mode).
func (e *Engine) HostSource() Source {
	if e == nil {
		return SourceAll
	}
	return e.hostSource
}

// SyncAllAgents reports whether all local agent runtimes are being synced.
func (e *Engine) SyncAllAgents() bool {
	if e == nil || e.hostSource == SourceAll {
		return true
	}
	return e.store.SyncAllAgents(false)
}

// SetSyncAllAgents persists the sync-all preference and triggers an immediate refresh.
func (e *Engine) SetSyncAllAgents(enabled bool) error {
	if e == nil || e.store == nil {
		return nil
	}
	if err := e.store.SetSyncAllAgents(enabled); err != nil {
		return err
	}
	if enabled {
		e.RefreshNow()
	}
	e.notify()
	return nil
}

func (e *Engine) shouldSyncSource(src Source) bool {
	if e == nil || e.hostSource == SourceAll || e.SyncAllAgents() {
		return true
	}
	return e.hostSource == src
}

// Store returns the underlying SQLite graph store (nil-safe).
func (e *Engine) Store() *Store {
	if e == nil {
		return nil
	}
	return e.store
}

// Revision returns a monotonically increasing number bumped whenever synced data changes.
func (e *Engine) Revision() uint64 {
	if e == nil {
		return 0
	}
	return e.revision.Load()
}

// Syncing reports whether a sync pass is currently running.
func (e *Engine) Syncing() bool {
	if e == nil {
		return false
	}
	return e.syncing.Load()
}

// RefreshNow triggers an immediate background sync pass.
func (e *Engine) RefreshNow() {
	if e == nil {
		return
	}
	select {
	case e.trigger <- struct{}{}:
	default:
	}
}

// Subscribe registers a window invalidation callback and returns an unsubscribe closure.
func (e *Engine) Subscribe(fn func()) func() {
	if e == nil || fn == nil {
		return func() {}
	}
	e.mu.Lock()
	e.nextSubID++
	id := e.nextSubID
	e.subscribers[id] = fn
	e.mu.Unlock()
	return func() {
		e.mu.Lock()
		delete(e.subscribers, id)
		e.mu.Unlock()
	}
}

func (e *Engine) notify() {
	e.revision.Add(1)
	e.mu.Lock()
	fns := make([]func(), 0, len(e.subscribers))
	for _, fn := range e.subscribers {
		fns = append(fns, fn)
	}
	e.mu.Unlock()
	for _, fn := range fns {
		fn()
	}
}

func (e *Engine) loop() {
	defer e.wg.Done()

	e.runSyncPass(true)
	e.runMaintenance()

	nextInterval := func() time.Duration {
		if e.store != nil && e.store.HasRunningSessions() {
			return 1 * time.Second
		}
		return 2500 * time.Millisecond
	}

	timer := time.NewTimer(nextInterval())
	defer timer.Stop()
	pruneTicker := time.NewTicker(6 * time.Hour)
	defer pruneTicker.Stop()

	resetTimer := func() {
		if !timer.Stop() {
			select {
			case <-timer.C:
			default:
			}
		}
		timer.Reset(nextInterval())
	}

	for {
		select {
		case <-e.done:
			return
		case <-e.trigger:
			e.runSyncPass(true)
			resetTimer()
		case <-pruneTicker.C:
			e.runMaintenance()
		case <-timer.C:
			e.runSyncPass(false)
			timer.Reset(nextInterval())
		}
	}
}

func (e *Engine) runMaintenance() {
	if e.store == nil {
		return
	}
	pruned, err := e.store.PruneOldSessions(e.retentionDays, e.maxSessions)
	if err != nil {
		log.Printf("agent-trace-viewer: prune error: %v", err)
		return
	}
	if err := e.store.MaybeVacuum(pruned, e.dbPath); err != nil {
		log.Printf("agent-trace-viewer: vacuum error: %v", err)
	}
	if pruned > 0 {
		log.Printf("agent-trace-viewer: pruned %d expired/excess sessions", pruned)
		e.notify()
	}
}

func (e *Engine) runSyncPass(forceNotify bool) {
	var allowedIDs map[string]bool
	manualOnly := e.store != nil && e.store.ManualSyncOnly()
	if manualOnly {
		allowedIDs = e.store.PinnedSyncIDs()
	}
	var minModTime time.Time
	if !manualOnly && e.retentionDays > 0 {
		minModTime = time.Now().Add(-time.Duration(e.retentionDays) * 24 * time.Hour)
	}
	e.syncing.Store(true)
	var changedAG, changedDSH, changedCodex, changedClaude bool
	if e.shouldSyncSource(SourceAntigravity) {
		changedAG, _ = e.ag.syncWithCutoff(e.store, allowedIDs, minModTime)
	}
	if e.shouldSyncSource(SourceDeepSeekDSH) {
		changedDSH, _ = e.dsh.syncWithCutoff(e.store, allowedIDs, minModTime)
	}
	if e.shouldSyncSource(SourceCodex) {
		changedCodex, _ = e.codex.syncWithCutoff(e.store, allowedIDs, minModTime)
	}
	if e.shouldSyncSource(SourceClaudeCode) {
		changedClaude, _ = e.claude.syncWithCutoff(e.store, allowedIDs, minModTime)
	}
	e.syncing.Store(false)

	if changedAG || changedDSH || changedCodex || changedClaude || forceNotify {
		e.notify()
	}
}

// DeleteSession removes a session (and its descendants) from the graph store and
// prevents background auto-sync from re-importing it.
func (e *Engine) DeleteSession(sessionID string) error {
	if e == nil || e.store == nil || sessionID == "" {
		return nil
	}
	if err := e.store.DeleteSession(sessionID); err != nil {
		return err
	}
	e.notify()
	return nil
}

// DiscoverConversations scans all local agent runtimes for available conversations and
// marks which ones are currently present in agent-graph.db.
func (e *Engine) DiscoverConversations() ([]SyncCandidate, bool) {
	if e == nil || e.store == nil {
		return nil, false
	}
	existing := e.store.ExistingSessionIDSet()
	manualOnly := e.store.ManualSyncOnly()

	var all []SyncCandidate
	if e.shouldSyncSource(SourceAntigravity) {
		all = append(all, e.ag.discover()...)
	}
	if e.shouldSyncSource(SourceDeepSeekDSH) {
		all = append(all, e.dsh.discover()...)
	}
	if e.shouldSyncSource(SourceCodex) {
		all = append(all, e.codex.discover()...)
	}
	if e.shouldSyncSource(SourceClaudeCode) {
		all = append(all, e.claude.discover()...)
	}

	for i := range all {
		all[i].Synced = existing[all[i].ID]
	}
	sort.SliceStable(all, func(i, j int) bool {
		if all[i].UpdatedAtMs != all[j].UpdatedAtMs {
			return all[i].UpdatedAtMs > all[j].UpdatedAtMs
		}
		return all[i].ID < all[j].ID
	})
	return all, manualOnly
}

// ApplySelectiveSync persists the user's selected/unselected conversations, deletes
// unchecked ones from the graph, and immediately syncs newly checked conversations.
func (e *Engine) ApplySelectiveSync(selectedIDs, unselectedIDs []string, manualOnly bool) error {
	if e == nil || e.store == nil {
		return nil
	}
	if err := e.store.ApplySelectiveSyncPlan(selectedIDs, unselectedIDs, manualOnly); err != nil {
		return err
	}
	if len(selectedIDs) > 0 {
		selSet := make(map[string]bool, len(selectedIDs))
		for _, id := range selectedIDs {
			selSet[id] = true
		}
		e.ag.clearStampsFor(selSet)
		e.dsh.clearStampsFor(selSet)
		e.codex.clearStampsFor(selSet)
		e.claude.clearStampsFor(selSet)

		e.syncing.Store(true)
		if e.shouldSyncSource(SourceAntigravity) {
			_, _ = e.ag.sync(e.store, selSet)
		}
		if e.shouldSyncSource(SourceDeepSeekDSH) {
			_, _ = e.dsh.sync(e.store, selSet)
		}
		if e.shouldSyncSource(SourceCodex) {
			_, _ = e.codex.sync(e.store, selSet)
		}
		if e.shouldSyncSource(SourceClaudeCode) {
			_, _ = e.claude.sync(e.store, selSet)
		}
		e.syncing.Store(false)
	}
	e.notify()
	return nil
}

// Close stops the background watcher and closes agent-graph.db.
func (e *Engine) Close() {
	if e == nil {
		return
	}
	select {
	case <-e.done:
		return
	default:
		close(e.done)
	}
	e.wg.Wait()
	_ = e.store.Close()
}
