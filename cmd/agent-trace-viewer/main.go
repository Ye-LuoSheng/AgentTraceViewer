package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"

	"agent-trace-viewer/internal/agentgraph"
	"agent-trace-viewer/internal/api"
	"agent-trace-viewer/internal/mcpserver"
	"agent-trace-viewer/internal/webui"
)

const appVersion = "0.2.5"

func main() {
	// Never pollute stdout when running as an MCP stdio server.
	log.SetOutput(os.Stderr)

	args := os.Args[1:]
	cmd := "serve"
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		cmd = args[0]
		args = args[1:]
	}

	switch cmd {
	case "serve":
		if err := runServe(args); err != nil {
			log.Fatalf("agent-trace-viewer: %v", err)
		}
	case "mcp":
		if err := runMCP(args); err != nil {
			log.Fatalf("agent-trace-viewer mcp: %v", err)
		}
	case "version", "--version", "-v":
		fmt.Println("agent-trace-viewer", appVersion)
	default:
		fmt.Fprintf(os.Stderr, "Usage: agent-trace-viewer [serve|mcp|version] [flags]\n")
		os.Exit(2)
	}
}

func runServe(args []string) error {
	fs := flag.NewFlagSet("serve", flag.ContinueOnError)
	addr := fs.String("addr", "127.0.0.1:18765", "HTTP listen address")
	dataDir := fs.String("data-dir", "", "Directory storing agent-graph.db")
	htmlPath := fs.String("html", "", "Optional override path to built index.html")
	hostSource := fs.String("host-source", "", "Optional host agent source to scope default sync (e.g. ANTIGRAVITY)")
	retentionDays := fs.Int("retention-days", 30, "Prune non-running, unpinned sessions older than N days (0 disables)")
	maxSessions := fs.Int("max-sessions", 200, "Keep at most N non-running, unpinned root sessions (0 disables)")
	noRedact := fs.Bool("no-redact", false, "Disable secret redaction before persisting command/output previews")
	openBrowser := fs.Bool("open", false, "Open default browser after startup")
	if err := fs.Parse(args); err != nil {
		return err
	}

	dbPath := agentgraph.ResolveGraphDBPath(*dataDir)
	hostSrc := agentgraph.Source(strings.ToUpper(strings.TrimSpace(*hostSource)))
	engine := agentgraph.NewEngineWithOptions(*dataDir, agentgraph.EngineOptions{
		HostSource:    hostSrc,
		RetentionDays: *retentionDays,
		MaxSessions:   *maxSessions,
		DisableRedact: *noRedact,
	})
	if engine == nil {
		return fmt.Errorf("failed to open agent graph database at %s", dbPath)
	}
	defer engine.Close()

	ln, err := net.Listen("tcp", *addr)
	if err != nil {
		return fmt.Errorf("listen %s: %w", *addr, err)
	}

	var allowedHosts []string
	if tcpAddr, ok := ln.Addr().(*net.TCPAddr); ok && tcpAddr.IP.IsLoopback() {
		port := tcpAddr.Port
		allowedHosts = []string{
			fmt.Sprintf("127.0.0.1:%d", port),
			fmt.Sprintf("localhost:%d", port),
			fmt.Sprintf("[::1]:%d", port),
		}
	}
	authToken := strings.TrimSpace(os.Getenv("AGENT_TRACE_VIEWER_AUTH_TOKEN"))

	svc := api.NewService(engine, dbPath)
	handler := api.NewHandlerWithOptions(
		svc,
		func() string { return webui.LoadHTML(*htmlPath) },
		api.HandlerOptions{
			AuthToken:    authToken,
			AllowedHosts: allowedHosts,
		},
	)

	srv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
	}

	url := "http://" + ln.Addr().String()
	log.Printf("Agent Trace Viewer listening at %s (db: %s)", url, dbPath)

	if *openBrowser {
		go func() {
			time.Sleep(250 * time.Millisecond)
			launchBrowser(url)
		}()
	}

	errCh := make(chan error, 1)
	go func() {
		if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
			errCh <- err
		}
		close(errCh)
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)

	select {
	case err := <-errCh:
		return err
	case <-sigCh:
		log.Println("Shutting down...")
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		return srv.Shutdown(ctx)
	}
}

func runMCP(args []string) error {
	fs := flag.NewFlagSet("mcp", flag.ContinueOnError)
	dataDir := fs.String("data-dir", "", "Directory storing agent-graph.db")
	htmlPath := fs.String("html", "", "Optional override path to built index.html")
	hostSource := fs.String("host-source", "", "Optional host agent source to scope default sync (e.g. ANTIGRAVITY)")
	retentionDays := fs.Int("retention-days", 30, "Prune non-running, unpinned sessions older than N days (0 disables)")
	maxSessions := fs.Int("max-sessions", 200, "Keep at most N non-running, unpinned root sessions (0 disables)")
	noRedact := fs.Bool("no-redact", false, "Disable secret redaction before persisting command/output previews")
	readOnly := fs.Bool("read-only", false, "Expose only the 4 read-only query tools (disable UI resources and mutating app_* tools)")
	if err := fs.Parse(args); err != nil {
		return err
	}

	dbPath := agentgraph.ResolveGraphDBPath(*dataDir)
	hostSrc := agentgraph.Source(strings.ToUpper(strings.TrimSpace(*hostSource)))
	engine := agentgraph.NewEngineWithOptions(*dataDir, agentgraph.EngineOptions{
		HostSource:    hostSrc,
		RetentionDays: *retentionDays,
		MaxSessions:   *maxSessions,
		DisableRedact: *noRedact,
	})
	if engine == nil {
		return fmt.Errorf("failed to open agent graph database at %s", dbPath)
	}
	defer engine.Close()

	svc := api.NewService(engine, dbPath)
	return mcpserver.RunStdioWithOptions(
		svc,
		func() string { return webui.LoadHTML(*htmlPath) },
		mcpserver.Options{ReadOnly: *readOnly},
	)
}

func launchBrowser(targetURL string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", targetURL)
	case "darwin":
		cmd = exec.Command("open", targetURL)
	default:
		cmd = exec.Command("xdg-open", targetURL)
	}
	_ = cmd.Start()
}
