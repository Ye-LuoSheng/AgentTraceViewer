package agentgraph

import (
	"fmt"
	"math"
	"sort"
)

// Card geometry constants in world (unzoomed logical pixel) coordinates.
const (
	SpineCardWidth        = float32(340)
	RootSessionCardHeight = float32(108)
	TurnCardHeight        = float32(102)
	EmptyTurnCardHeight   = float32(76)

	StepCardWidth      = float32(398)
	StepCardHeight     = float32(78)
	StepMoreCardHeight = float32(38)
	ServerOpCardHeight = float32(78)

	SubagentCardWidth  = float32(328)
	SubagentCardHeight = float32(100)

	SpineGapY     = float32(26)
	BranchGapX    = float32(64)
	StepGapY      = float32(8)
	CanvasPadding = float32(28)

	MinZoom = float32(0.25)
	MaxZoom = float32(2.20)

	maxInlineStepsPerTurn = 3
)

// NodeCardHeight returns the world-space card height for a node kind.
func NodeCardHeight(kind NodeKind) float32 {
	switch kind {
	case NodeTurn:
		return TurnCardHeight
	case NodeTool:
		return StepCardHeight
	case NodeStepMore:
		return StepMoreCardHeight
	case NodeServerOp:
		return ServerOpCardHeight
	default:
		return RootSessionCardHeight
	}
}

// LayoutOptions configures turn ordering and branch/step folding.
type LayoutOptions struct {
	Collapsed    map[string]bool
	FullSteps    map[string]bool
	ReverseTurns bool
}

// PositionedNode is one visible GraphNode placed at world coordinates (X, Y).
type PositionedNode struct {
	Node            GraphNode `json:"node"`
	X               float32   `json:"x"`
	Y               float32   `json:"y"`
	Width           float32   `json:"width"`
	Height          float32   `json:"height"`
	Depth           int       `json:"depth"`
	ChildCount      int       `json:"childCount"`
	DescendantCount int       `json:"descendantCount"`
	Collapsed       bool      `json:"collapsed"`
}

// BusLine is one non-overlapping spine or orthogonal branch segment in world space.
// Each vertical trunk is emitted once per parent so alpha never stacks into bright poles.
type BusLine struct {
	OwnerID  string   `json:"ownerId"`
	TargetID string   `json:"targetId"`
	Kind     EdgeKind `json:"kind"`
	X1       float32  `json:"x1"`
	Y1       float32  `json:"y1"`
	X2       float32  `json:"x2"`
	Y2       float32  `json:"y2"`
	Arrow    bool     `json:"arrow"`
}

// PositionedEdge is retained for compatibility with callers inspecting pairwise links.
type PositionedEdge struct {
	FromID string   `json:"fromId"`
	ToID   string   `json:"toId"`
	Kind   EdgeKind `json:"kind"`
	X1     float32  `json:"x1"`
	Y1     float32  `json:"y1"`
	C1X    float32  `json:"c1x"`
	C1Y    float32  `json:"c1y"`
	C2X    float32  `json:"c2x"`
	C2Y    float32  `json:"c2y"`
	X2     float32  `json:"x2"`
	Y2     float32  `json:"y2"`
	MidX   float32  `json:"midX"`
	MidY   float32  `json:"midY"`
}

// GraphLayout holds the complete positioned flow graph for rendering and hit-testing.
type GraphLayout struct {
	Nodes          []PositionedNode `json:"nodes"`
	BusLines       []BusLine        `json:"busLines"`
	Edges          []PositionedEdge `json:"edges"`
	IndexByID      map[string]int   `json:"-"`
	CollapsibleIDs []string         `json:"collapsibleIds"`
	TotalNodes     int              `json:"totalNodes"`
	VisibleNodes   int              `json:"visibleNodes"`
	MaxDepth       int              `json:"maxDepth"`
	Width          float32          `json:"width"`
	Height         float32          `json:"height"`
}

// DefaultReverseTurns returns true when a session has enough turns that showing
// the most recent turns at the top of the spine saves vertical scrolling.
func DefaultReverseTurns(graph SessionGraph) bool {
	return graph.TotalTurns > 5
}

// ComputeDefaultCollapsed computes smart initial branch folding using default turn order.
func ComputeDefaultCollapsed(graph SessionGraph) map[string]bool {
	return ComputeDefaultCollapsedForOrder(graph, DefaultReverseTurns(graph))
}

// ComputeDefaultCollapsedForOrder keeps the top 4 displayed turns (plus any failed turns)
// expanded and folds older turns + large (>6 step) subagent branches.
func ComputeDefaultCollapsedForOrder(graph SessionGraph, reverseTurns bool) map[string]bool {
	out := make(map[string]bool)
	if len(graph.Nodes) == 0 {
		return out
	}

	var rootTurns []GraphNode
	for _, n := range graph.Nodes {
		if n.Kind == NodeTurn && n.ParentNodeID == graph.RootNodeID {
			rootTurns = append(rootTurns, n)
		} else if n.Kind == NodeSession && n.NodeID != graph.RootNodeID {
			if n.StepCount > 6 && !n.IsFailed() && n.Status != StatusRunning {
				out[n.NodeID] = true
			}
		}
	}

	sort.Slice(rootTurns, func(i, j int) bool {
		return rootTurns[i].TurnNumber < rootTurns[j].TurnNumber
	})
	if reverseTurns {
		for i, j := 0, len(rootTurns)-1; i < j; i, j = i+1, j-1 {
			rootTurns[i], rootTurns[j] = rootTurns[j], rootTurns[i]
		}
	}

	const keepTopExpanded = 4
	for idx, t := range rootTurns {
		if idx >= keepTopExpanded && !t.IsFailed() && t.Status != StatusRunning {
			out[t.NodeID] = true
		}
	}
	return out
}

// Layout computes the structured Spine-and-Branch flow layout with default options.
func Layout(graph SessionGraph, collapsed map[string]bool) GraphLayout {
	return LayoutWithOptions(graph, LayoutOptions{
		Collapsed:    collapsed,
		ReverseTurns: DefaultReverseTurns(graph),
	})
}

// LayoutWithOptions places the Root Session and sequential Turns along a clean left
// vertical timeline spine, branching each Turn's tool steps (and spawned Subagents)
// horizontally to the right via single-pass orthogonal bus connectors.
func LayoutWithOptions(graph SessionGraph, opts LayoutOptions) GraphLayout {
	if len(graph.Nodes) == 0 {
		return GraphLayout{IndexByID: map[string]int{}}
	}

	nodeByID := make(map[string]GraphNode, len(graph.Nodes))
	for _, n := range graph.Nodes {
		nodeByID[n.NodeID] = n
	}
	root, ok := nodeByID[graph.RootNodeID]
	if !ok {
		root = graph.Nodes[0]
	}

	turnsBySession := make(map[string][]GraphNode)
	stepsByTurn := make(map[string][]GraphNode)
	subagentsByParent := make(map[string][]GraphNode)

	for _, n := range graph.Nodes {
		if n.NodeID == root.NodeID {
			continue
		}
		switch n.Kind {
		case NodeTurn:
			turnsBySession[n.ParentNodeID] = append(turnsBySession[n.ParentNodeID], n)
		case NodeTool, NodeServerOp:
			stepsByTurn[n.ParentNodeID] = append(stepsByTurn[n.ParentNodeID], n)
		case NodeSession:
			parentID := n.ParentNodeID
			if parentID == "" {
				parentID = root.NodeID
			}
			subagentsByParent[parentID] = append(subagentsByParent[parentID], n)
		}
	}

	for sid := range turnsBySession {
		list := turnsBySession[sid]
		sort.Slice(list, func(i, j int) bool {
			return list[i].TurnNumber < list[j].TurnNumber
		})
		turnsBySession[sid] = list
	}

	var nodes []PositionedNode
	var busLines []BusLine
	indexByID := make(map[string]int, len(graph.Nodes))
	var collapsibleIDs []string
	maxDepth := 0
	maxRight := float32(0)
	maxBottom := float32(0)

	addNode := func(n GraphNode, x, y, w, h float32, depth, childCount, descCount int, isCollapsed bool) int {
		rx := float32(math.Round(float64(x)))
		ry := float32(math.Round(float64(y)))
		idx := len(nodes)
		indexByID[n.NodeID] = idx
		nodes = append(nodes, PositionedNode{
			Node:            n,
			X:               rx,
			Y:               ry,
			Width:           w,
			Height:          h,
			Depth:           depth,
			ChildCount:      childCount,
			DescendantCount: descCount,
			Collapsed:       isCollapsed,
		})
		if depth > maxDepth {
			maxDepth = depth
		}
		if rx+w > maxRight {
			maxRight = rx + w
		}
		if ry+h > maxBottom {
			maxBottom = ry + h
		}
		if childCount > 0 && n.NodeID != root.NodeID && n.Kind != NodeStepMore {
			collapsibleIDs = append(collapsibleIDs, n.NodeID)
		}
		return idx
	}

	emitOrthogonalBranch := func(ownerID string, kind EdgeKind, fromRightX, fromPortY, childLeftX float32, childPorts []struct {
		id string
		y  float32
	}) {
		if len(childPorts) == 0 {
			return
		}
		if len(childPorts) == 1 && math.Abs(float64(childPorts[0].y-fromPortY)) <= 2.0 {
			busLines = append(busLines, BusLine{
				OwnerID:  ownerID,
				TargetID: childPorts[0].id,
				Kind:     kind,
				X1:       fromRightX,
				Y1:       fromPortY,
				X2:       childLeftX,
				Y2:       childPorts[0].y,
				Arrow:    true,
			})
			return
		}
		busX := float32(math.Round(float64(fromRightX + (childLeftX-fromRightX)*0.44)))
		minY := fromPortY
		maxY := fromPortY
		for _, cp := range childPorts {
			if cp.y < minY {
				minY = cp.y
			}
			if cp.y > maxY {
				maxY = cp.y
			}
		}
		// 1. Single horizontal stem from parent card to busX
		busLines = append(busLines, BusLine{
			OwnerID: ownerID,
			Kind:    kind,
			X1:      fromRightX,
			Y1:      fromPortY,
			X2:      busX,
			Y2:      fromPortY,
		})
		// 2. Single vertical trunk (drawn ONCE — zero alpha stacking!)
		if maxY > minY+0.5 {
			busLines = append(busLines, BusLine{
				OwnerID: ownerID,
				Kind:    kind,
				X1:      busX,
				Y1:      minY,
				X2:      busX,
				Y2:      maxY,
			})
		}
		// 3. Individual horizontal ticks into each child card
		for _, cp := range childPorts {
			busLines = append(busLines, BusLine{
				OwnerID:  ownerID,
				TargetID: cp.id,
				Kind:     kind,
				X1:       busX,
				Y1:       cp.y,
				X2:       childLeftX,
				Y2:       cp.y,
				Arrow:    true,
			})
		}
	}

	visitedSessions := map[string]bool{root.NodeID: true}

	var countSessionSteps func(sessNodeID string) int
	countSessionSteps = func(sessNodeID string) int {
		total := 0
		for _, t := range turnsBySession[sessNodeID] {
			total += len(stepsByTurn[t.NodeID])
		}
		return total
	}

	var placeStepBranch func(ownerID string, turnNum int, rawSteps []GraphNode, stepX, topY float32, depth int, parentRightX, parentPortY float32) float32
	var placeSubagentBranch func(parentID string, subs []GraphNode, subX, topY float32, depth int, parentRightX, parentPortY float32) float32

	placeSubagentBranch = func(parentID string, subs []GraphNode, subX, topY float32, depth int, parentRightX, parentPortY float32) float32 {
		cursorY := topY
		var subPorts []struct {
			id string
			y  float32
		}
		for _, sub := range subs {
			if visitedSessions[sub.NodeID] || depth > 8 {
				continue
			}
			visitedSessions[sub.NodeID] = true
			subTurns := turnsBySession[sub.NodeID]
			directChildCount := len(subTurns)
			descSteps := countSessionSteps(sub.NodeID)
			if len(subTurns) == 1 {
				directChildCount = len(stepsByTurn[subTurns[0].NodeID])
			}
			if descSteps == 0 {
				descSteps = directChildCount
			}
			isSubCollapsed := opts.Collapsed[sub.NodeID]
			addNode(sub, subX, cursorY, SubagentCardWidth, SubagentCardHeight, depth, directChildCount, descSteps, isSubCollapsed)

			subPortY := float32(math.Round(float64(cursorY + 34)))
			subPorts = append(subPorts, struct {
				id string
				y  float32
			}{id: sub.NodeID, y: subPortY})

			blockBottom := cursorY + SubagentCardHeight
			if !isSubCollapsed && directChildCount > 0 {
				nextX := subX + SubagentCardWidth + BranchGapX
				if len(subTurns) == 1 {
					// Single-turn subagent: connect Subagent card directly to its steps without a redundant "Turn 1" box!
					stBottom := placeStepBranch(sub.NodeID, subTurns[0].TurnNumber, stepsByTurn[subTurns[0].NodeID], nextX, cursorY, depth+1, subX+SubagentCardWidth, subPortY)
					if stBottom > blockBottom {
						blockBottom = stBottom
					}
				} else {
					// Multi-turn subagent: stack its turns vertically to the right, and each turn's steps to its right
					tCursorY := cursorY
					var tPorts []struct {
						id string
						y  float32
					}
					for _, st := range subTurns {
						stSteps := stepsByTurn[st.NodeID]
						stCollapsed := opts.Collapsed[st.NodeID]
						stH := TurnCardHeight
						if len(stSteps) == 0 && len(subagentsByParent[st.NodeID]) == 0 {
							stH = EmptyTurnCardHeight
						}
						addNode(st, nextX, tCursorY, SpineCardWidth, stH, depth+1, len(stSteps), len(stSteps), stCollapsed)
						tpY := float32(math.Round(float64(tCursorY + min(float32(34), stH*0.5))))
						tPorts = append(tPorts, struct {
							id string
							y  float32
						}{id: st.NodeID, y: tpY})
						tBottom := tCursorY + stH
						if !stCollapsed && len(stSteps) > 0 {
							bBot := placeStepBranch(st.NodeID, st.TurnNumber, stSteps, nextX+SpineCardWidth+BranchGapX, tCursorY, depth+2, nextX+SpineCardWidth, tpY)
							if bBot > tBottom {
								tBottom = bBot
							}
						}
						tCursorY = tBottom + 14
					}
					emitOrthogonalBranch(sub.NodeID, EdgeTurn, subX+SubagentCardWidth, subPortY, nextX, tPorts)
					if tCursorY-14 > blockBottom {
						blockBottom = tCursorY - 14
					}
				}
			}
			cursorY = blockBottom + 14
		}
		emitOrthogonalBranch(parentID, EdgeSpawn, parentRightX, parentPortY, subX, subPorts)
		if cursorY > topY {
			return cursorY - 14
		}
		return topY
	}

	placeStepBranch = func(ownerID string, turnNum int, rawSteps []GraphNode, stepX, topY float32, depth int, parentRightX, parentPortY float32) float32 {
		displaySteps := buildDisplayStepSlice(ownerID, turnNum, rawSteps, subagentsByParent, opts.FullSteps[ownerID])
		if len(displaySteps) == 0 {
			return topY
		}
		cursorY := topY
		var stepPorts []struct {
			id string
			y  float32
		}
		for _, step := range displaySteps {
			h := NodeCardHeight(step.Kind)
			subs := subagentsByParent[step.NodeID]
			isStepCollapsed := opts.Collapsed[step.NodeID]
			subDesc := 0
			for _, sb := range subs {
				subDesc += 1 + countSessionSteps(sb.NodeID)
			}
			addNode(step, stepX, cursorY, StepCardWidth, h, depth, len(subs), subDesc, isStepCollapsed)
			portY := float32(math.Round(float64(cursorY + h*0.5)))
			stepPorts = append(stepPorts, struct {
				id string
				y  float32
			}{id: step.NodeID, y: portY})

			rowBottom := cursorY + h
			if len(subs) > 0 && !isStepCollapsed {
				subBottom := placeSubagentBranch(step.NodeID, subs, stepX+StepCardWidth+BranchGapX, cursorY, depth+1, stepX+StepCardWidth, portY)
				if subBottom > rowBottom {
					rowBottom = subBottom
				}
			}
			cursorY = rowBottom + StepGapY
		}
		emitOrthogonalBranch(ownerID, EdgeStep, parentRightX, parentPortY, stepX, stepPorts)
		return cursorY - StepGapY
	}

	// 1. Place Root Session card at the top-left of the timeline spine
	rootTurns := make([]GraphNode, len(turnsBySession[root.NodeID]))
	copy(rootTurns, turnsBySession[root.NodeID])
	if opts.ReverseTurns {
		for i, j := 0, len(rootTurns)-1; i < j; i, j = i+1, j-1 {
			rootTurns[i], rootTurns[j] = rootTurns[j], rootTurns[i]
		}
	}

	rootX := CanvasPadding
	rootY := CanvasPadding
	addNode(root, rootX, rootY, SpineCardWidth, RootSessionCardHeight, 0, len(rootTurns), len(graph.Nodes)-1, false)

	spineBottom := rootY + RootSessionCardHeight
	// Attach any direct subagents of root (whose spawn tool call wasn't recorded) beside root
	if directSubs := subagentsByParent[root.NodeID]; len(directSubs) > 0 {
		subBot := placeSubagentBranch(root.NodeID, directSubs, rootX+SpineCardWidth+BranchGapX, rootY, 1, rootX+SpineCardWidth, rootY+38)
		if subBot > spineBottom {
			spineBottom = subBot
		}
	}

	prevSpineID := root.NodeID
	prevSpineBottom := rootY + RootSessionCardHeight
	spineLineX := float32(math.Round(float64(rootX + 38)))
	spineCursorY := spineBottom + SpineGapY

	// 2. Place each Turn along the vertical left spine, with its Steps branching right
	for _, turn := range rootTurns {
		turnSteps := stepsByTurn[turn.NodeID]
		turnCollapsed := opts.Collapsed[turn.NodeID]

		descTotal := len(turnSteps)
		for _, st := range turnSteps {
			for _, sb := range subagentsByParent[st.NodeID] {
				descTotal += 1 + countSessionSteps(sb.NodeID)
			}
		}

		turnTopY := spineCursorY
		turnH := TurnCardHeight
		if len(turnSteps) == 0 && len(subagentsByParent[turn.NodeID]) == 0 {
			turnH = EmptyTurnCardHeight
		}
		addNode(turn, rootX, turnTopY, SpineCardWidth, turnH, 0, len(turnSteps), descTotal, turnCollapsed)

		// Sequential vertical spine line from previous card bottom to this Turn top
		busLines = append(busLines, BusLine{
			OwnerID:  prevSpineID,
			TargetID: turn.NodeID,
			Kind:     EdgeSpine,
			X1:       spineLineX,
			Y1:       prevSpineBottom,
			X2:       spineLineX,
			Y2:       turnTopY,
			Arrow:    true,
		})
		prevSpineID = turn.NodeID
		prevSpineBottom = turnTopY + turnH

		turnBlockBottom := turnTopY + turnH
		if !turnCollapsed && len(turnSteps) > 0 {
			stepX := rootX + SpineCardWidth + BranchGapX
			turnPortY := float32(math.Round(float64(turnTopY + min(float32(34), turnH*0.5))))
			branchBot := placeStepBranch(turn.NodeID, turn.TurnNumber, turnSteps, stepX, turnTopY, 1, rootX+SpineCardWidth, turnPortY)
			if branchBot > turnBlockBottom {
				turnBlockBottom = branchBot
			}

			// Also attach any subagents whose parent was recorded as the turn itself
			if turnSubs := subagentsByParent[turn.NodeID]; len(turnSubs) > 0 {
				subBot := placeSubagentBranch(turn.NodeID, turnSubs, stepX, turnBlockBottom+StepGapY, 1, rootX+SpineCardWidth, turnPortY)
				if subBot > turnBlockBottom {
					turnBlockBottom = subBot
				}
			}
		}

		spineCursorY = turnBlockBottom + SpineGapY
	}

	return GraphLayout{
		Nodes:          nodes,
		BusLines:       busLines,
		IndexByID:      indexByID,
		CollapsibleIDs: collapsibleIDs,
		TotalNodes:     len(graph.Nodes),
		VisibleNodes:   len(nodes),
		MaxDepth:       maxDepth,
		Width:          float32(math.Ceil(float64(maxRight + CanvasPadding))),
		Height:         float32(math.Ceil(float64(maxBottom + CanvasPadding))),
	}
}

// buildDisplayStepSlice folds long runs of routine steps inside a single turn into a
// clickable NodeStepMore summary pill while always preserving the opening steps,
// closing steps, failed steps, and subagent-spawning steps.
func buildDisplayStepSlice(ownerID string, turnNum int, steps []GraphNode, subagentsByParent map[string][]GraphNode, showFull bool) []GraphNode {
	n := len(steps)
	if n <= maxInlineStepsPerTurn {
		return steps
	}
	if showFull {
		out := make([]GraphNode, 0, n+1)
		out = append(out, steps...)
		out = append(out, GraphNode{
			NodeID:           fmt.Sprintf("more:%s:fold", ownerID),
			ParentNodeID:     ownerID,
			Kind:             NodeStepMore,
			TurnNumber:       turnNum,
			HiddenStepCount:  -1,
			Title:            fmt.Sprintf("▲ 收起中间常规步骤（共 %d 步）", n),
			ActionDigest:     "仅保留首尾与关键异常/子代理步骤",
			PlainExplanation: "点击收起该轮次中间的常规工具步骤。",
		})
		return out
	}

	keep := make([]bool, n)
	for i := 0; i < n; i++ {
		if i < 3 || i == n-1 {
			keep[i] = true
			continue
		}
		if steps[i].IsFailed() || steps[i].Status == StatusRunning || steps[i].Kind == NodeServerOp || len(subagentsByParent[steps[i].NodeID]) > 0 {
			keep[i] = true
		}
	}

	out := make([]GraphNode, 0, 12)
	i := 0
	for i < n {
		if keep[i] {
			out = append(out, steps[i])
			i++
			continue
		}
		j := i
		for j < n && !keep[j] {
			j++
		}
		hiddenLen := j - i
		if hiddenLen == 1 {
			// Never replace a single step with a "1 omitted step" card.
			out = append(out, steps[i])
		} else {
			digest := SummarizeNodeCategoryCounts(steps[i:j])
			title := fmt.Sprintf("⋯ 展开中间省略的 %d 个步骤", hiddenLen)
			if digest != "" {
				title = fmt.Sprintf("⋯ 展开中间 %d 步（%s）", hiddenLen, digest)
			}
			out = append(out, GraphNode{
				NodeID:           fmt.Sprintf("more:%s:%d", ownerID, i),
				ParentNodeID:     ownerID,
				Kind:             NodeStepMore,
				TurnNumber:       turnNum,
				HiddenStepCount:  hiddenLen,
				Title:            title,
				ActionDigest:     digest,
				PlainExplanation: "点击展开查看本轮中间省略的全部步骤明细。",
			})
		}
		i = j
	}
	return out
}

// ClampZoom constrains zoom within [MinZoom, MaxZoom].
func ClampZoom(z float32) float32 {
	if z < MinZoom {
		return MinZoom
	}
	if z > MaxZoom {
		return MaxZoom
	}
	return z
}

// FitViewport computes panX, panY, zoom so the entire layout fits cleanly in viewport (vw x vh)
// when the user clicks "Fit Graph" for a bird's-eye overview.
func FitViewport(vw, vh, worldW, worldH float32) (panX, panY, zoom float32) {
	if vw <= 40 || vh <= 40 || worldW <= 0 || worldH <= 0 {
		return 24, 20, 0.96
	}
	pad := float32(24)
	availW := max(vw-pad*2, 40)
	availH := max(vh-pad*2, 40)
	zx := availW / worldW
	zy := availH / worldH
	z := min(zx, zy)
	if z > 1.0 {
		z = 1.0
	}
	z = ClampZoom(z)
	scaledW := worldW * z
	scaledH := worldH * z
	px := max((vw-scaledW)*0.5, 16)
	py := max((vh-scaledH)*0.5, 16)
	return px, py, z
}

// ReadingViewport computes a crisp, 100%-readable initial top-left viewport so cards
// and step descriptions are immediately legible on open, while vertical scrolling
// explores subsequent turns naturally.
func ReadingViewport(vw, vh, worldW float32) (panX, panY, zoom float32) {
	if vw <= 40 || vh <= 40 {
		return 22, 18, 0.96
	}
	// Target fitting Spine (340) + Gap (52) + Step (398) + margins (~836px) comfortably.
	targetWidth := min(max(worldW, 836), 860)
	z := (vw - 36) / targetWidth
	if z > 1.0 {
		z = 1.0
	}
	if z < 0.78 {
		z = 0.78
	}
	z = ClampZoom(z)
	return 20, 18, z
}

// ZoomAtPoint adjusts zoom around cursor offset (relX, relY) measured from canvas top-left.
func ZoomAtPoint(panX, panY, oldZoom, targetZoom, relX, relY float32) (nextPanX, nextPanY, clampedZoom float32) {
	if oldZoom <= 0 {
		oldZoom = 1.0
	}
	clampedZoom = ClampZoom(targetZoom)
	worldX := (relX - panX) / oldZoom
	worldY := (relY - panY) / oldZoom
	nextPanX = relX - worldX*clampedZoom
	nextPanY = relY - worldY*clampedZoom
	return nextPanX, nextPanY, clampedZoom
}
