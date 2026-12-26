package worldbuilder

import (
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"pkg/canonsearch"
	"strings"
	"time"
)

type ReasonRequest struct {
	InferenceProfile *InferenceProfile  `json:"inferenceProfile,omitempty"`
	At               *ExactTick         `json:"at,omitempty"`
	Review           *ReviewContext     `json:"review,omitempty"`
	Generation       *GenerationContext `json:"generation,omitempty"`
	Story            *StoryContext      `json:"story,omitempty"`
	RequestID        string             `json:"requestId,omitempty"`
	WorldID          string             `json:"worldId"`
	Revision         int64              `json:"revision"`
	Timeline         string             `json:"timeline"`
	Question         string             `json:"question"`
	Workflow         string             `json:"workflow"`
	Evidence         []Evidence         `json:"evidence"`
	Provisional      Snapshot           `json:"provisional,omitempty"`
	ContextScope     string             `json:"contextScope"`
}
type ReasonResult struct {
	Inference           *ProxyInference     `json:"inference,omitempty"`
	EstablishedAccounts []Evidence          `json:"establishedAccounts,omitempty"`
	Findings            []AdvisoryFinding   `json:"findings,omitempty"`
	Deterministic       *DeterministicCheck `json:"deterministic,omitempty"`
	SessionVersion      *int64              `json:"sessionVersion,omitempty"`
	Choices             []StoryChoice       `json:"choices,omitempty"`
	MemorySummary       string              `json:"memorySummary,omitempty"`
	Provenance          Provenance          `json:"provenance"`
	BaseRevision        int64               `json:"baseRevision"`
	Answer              string              `json:"answer"`
	Unknown             bool                `json:"unknown"`
	Citations           []string            `json:"citations"`
	Operations          []Operation         `json:"operations"`
	Model               string              `json:"model"`
	Usage               map[string]any      `json:"usage"`
	EvidenceScope       EvidenceScope       `json:"evidenceScope"`
}
type Reasoner func(context.Context, ReasonRequest) (ReasonResult, error)

type ReasonInput struct {
	References       []string          `json:"references,omitempty"`
	InferenceProfile *InferenceProfile `json:"-"` // Server-owned pin; never accepted from browsers/tools.
	At               *ExactTick        `json:"at,omitempty"`
	ChangeID         string            `json:"changeId,omitempty"`
	Workflow         string            `json:"workflow"`
	Question         string            `json:"question"`
	Timeline         string            `json:"timeline"`
	Revision         int64             `json:"revision"`
	SessionID        string            `json:"sessionId,omitempty"`
	ExpectedVersion  *int64            `json:"expectedVersion,omitempty"`
}
type GenerationContext struct {
	ID       string   `json:"id"`
	Part     int      `json:"part"`
	Parts    int      `json:"parts"`
	Previous []string `json:"previous"`
}

func (sc *scope) reason(w http.ResponseWriter, r *http.Request, fn Reasoner, budget *InferenceBudget) (any, error) {
	var b ReasonInput
	if err := decode(w, r, &b); err != nil {
		return nil, err
	}
	return sc.generate(r.Context(), b, fn, budget, nil)
}
func (sc *scope) generate(ctx context.Context, b ReasonInput, fn Reasoner, budget *InferenceBudget, generation *GenerationContext) (response any, returnErr error) {
	if fn == nil {
		return nil, &Problem{503, "unavailable", "Worldbuilder inference is not configured"}
	}
	if len(b.Question) == 0 || len(b.Question) > 4000 {
		return nil, bad("question required (max 4000 characters)")
	}
	if b.Workflow != "canon_query" && b.Workflow != "canon_proposal" && b.Workflow != "consistency_check" && b.Workflow != "story_turn" && b.Workflow != "narrative_generate" {
		return nil, bad("unsupported reasoning workflow")
	}
	if b.Workflow == "canon_proposal" && !sc.can("author", "reader") {
		return nil, forbidden
	}
	if b.Workflow == "canon_proposal" && b.Revision != sc.world.Revision {
		return nil, conflict("AI proposals require current canon; reload before generating")
	}
	if b.ChangeID != "" && b.Workflow != "consistency_check" {
		return nil, bad("proposal review context requires consistency_check")
	}
	var review *ReviewContext
	var deterministic *DeterministicCheck
	var provisional Snapshot
	var story *StoryContext
	if len(b.References) > 16 {
		return nil, bad("at most 16 reference IDs are allowed")
	}
	requiredRefs := append([]string(nil), b.References...)
	if b.Workflow == "story_turn" {
		s, err := sc.session(ctx, b.SessionID)
		if err != nil {
			return nil, err
		}
		if s.PinnedRevision != b.Revision || s.Timeline != b.Timeline {
			return nil, bad("story scope does not match pinned canon")
		}
		if b.ExpectedVersion == nil || *b.ExpectedVersion != s.Version {
			return nil, conflict("story version changed; reload before generating")
		}
		provisional = s.State
		context, e := sc.storyContext(ctx, s)
		if e != nil {
			return nil, e
		}
		story = &context
		if s.Definition != nil {
			requiredRefs = append(requiredRefs, s.Definition.Participants...)
		}
	}
	snapshot, err := sc.snapshot(ctx, b.Revision)
	if err != nil {
		return nil, err
	}
	if b.Workflow == "consistency_check" {
		if err = Validate(snapshot); err != nil {
			return nil, err
		}
		deterministic = &DeterministicCheck{Passed: true, Revision: b.Revision, ChangeID: b.ChangeID}
		if b.ChangeID != "" {
			c, e := sc.change(ctx, b.ChangeID)
			if e != nil {
				return nil, e
			}
			if c.BaseRevision != b.Revision {
				return nil, conflict("review must use the proposal base revision")
			}
			if e = sc.validateChange(ctx, c); e != nil {
				return nil, e
			}
			review = &ReviewContext{ChangeID: c.ID, BaseRevision: c.BaseRevision, Operations: c.Operations}
			for _, op := range c.Operations {
				requiredRefs = append(requiredRefs, op.ID)
				if op.Record != nil {
					requiredRefs = append(requiredRefs, recordReferences(*op.Record)...)
				}
			}
		}
	}
	if snapshot[b.Timeline].Kind != "timeline" {
		return nil, bad("unknown timeline")
	}
	for _, id := range b.References {
		record, ok := snapshot[id]
		if !ok || !Visible(record, b.Timeline, (*int64)(b.At)) {
			return nil, bad("a referenced record is unavailable at this revision, timeline or time")
		}
	}
	evidenceSnapshot := snapshot
	if b.At != nil {
		evidenceSnapshot = Snapshot{}
		for id, r := range snapshot {
			if Visible(r, b.Timeline, (*int64)(b.At)) {
				evidenceSnapshot[id] = r
			}
		}
	}
	records, evidenceScope, err := sc.evidenceContext(ctx, evidenceSnapshot, b.Revision, b.Timeline, b.Question, provisional, requiredRefs...)
	if err != nil {
		return nil, err
	}
	request := ReasonRequest{At: b.At, WorldID: sc.world.ID, Revision: b.Revision, Timeline: b.Timeline, Question: b.Question, Workflow: b.Workflow, Evidence: Citations(sc.world.ID, b.Revision, b.Timeline, records), Provisional: provisional, ContextScope: evidenceScope.Coverage}
	request.Story = story
	request.Review = review
	request.Generation = generation
	if budget != nil {
		pin := budget.pin()
		request.InferenceProfile = &pin
	}
	if b.InferenceProfile != nil {
		request.InferenceProfile = b.InferenceProfile
	}
	raw, _ := json.Marshal(request)
	if len(raw)+100 > 100000 { // Reserve space for the correlation ID.
		return nil, bad("canon context exceeds inference budget")
	}
	provenance := Provenance{Workflow: b.Workflow}
	semantic := false
	if sc.vector != nil && budget != nil && b.Revision == sc.world.Revision && evidenceScope.CanonRecordCount > 100 {
		if err = sc.vectorReady(ctx, b.Revision); err == nil {
			semantic = true
		} else {
			evidenceScope.DiscoveryStatus = "semantic_unavailable_lexical_context"
		}
	}
	if budget != nil {
		intent := request
		if semantic {
			intent.ContextScope += ":hybrid:" + sc.vector.Model.Profile.ID()
		}
		provenance, err = budget.reserve(ctx, sc.actor, b.SessionID, intent)
		if err != nil {
			return nil, err
		}
		request.RequestID = provenance.RequestID
	}
	started := time.Now()
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	var completed ReasonResult
	var retrieval canonsearch.Usage
	defer func() {
		if budget == nil {
			return
		}
		provenance.LatencyMS = time.Since(started).Milliseconds()
		if semantic {
			if completed.Usage == nil {
				completed.Usage = map[string]any{}
			}
			completed.Usage["retrieval"] = retrieval
		}
		slog.InfoContext(ctx, "worldbuilder inference completed", "requestId", provenance.RequestID, "workflow", b.Workflow, "latencyMs", provenance.LatencyMS, "valid", returnErr == nil)
		if e := budget.finish(provenance, completed, returnErr == nil); e != nil {
			slog.ErrorContext(ctx, "inference ledger completion failed", "requestId", provenance.RequestID)
			if returnErr == nil {
				response = nil
				returnErr = &Problem{503, "inference_ledger", "inference completion could not be recorded"}
			}
		}
	}()
	// All evidence below is derived from this immutable snapshot. Claims and
	// metering are already durable in independent transactions. Do not hold a
	// world or administrator lock while waiting for a remote provider.
	if err := sc.tx.Rollback(ctx); err != nil {
		return nil, err
	}
	if semantic {
		lexical, e := sc.lexicalCandidates(ctx, evidenceSnapshot, b.Revision, b.Timeline, b.Question, nil)
		if e != nil {
			return nil, e
		}
		d, e := sc.vector.Find(ctx, sc.world.ID, b.Revision, visibleIDs(evidenceSnapshot, b.Timeline, (*int64)(b.At)), b.Question, provenance.RequestID)
		retrieval = d.Usage
		if e != nil {
			return nil, &Problem{502, "semantic_unavailable", "semantic evidence retrieval failed; the attempt remains charged to your allowance"}
		}
		ranked, e := sc.reciprocalRank(evidenceSnapshot, lexical, d, b.Question, nil, 20, 0)
		if e != nil {
			return nil, e
		}
		records, evidenceScope, e = sc.evidenceContextWithSearch(ctx, evidenceSnapshot, b.Revision, b.Timeline, b.Question, provisional, &ranked, requiredRefs...)
		if e != nil {
			return nil, e
		}
		request.Evidence = Citations(sc.world.ID, b.Revision, b.Timeline, records)
		raw, _ = json.Marshal(request)
		if len(raw) > 100000 {
			return nil, bad("semantic canon context exceeds inference budget")
		}
	}
	result, err := fn(ctx, request)
	if semantic {
		if result.Usage == nil {
			result.Usage = map[string]any{}
		}
		result.Usage["retrieval"] = retrieval
	}
	completed = result
	if err != nil {
		return nil, err
	}
	allowed := map[string]bool{}
	for _, e := range request.Evidence {
		allowed[e.ID] = true
	}
	for _, id := range result.Citations {
		if !allowed[id] {
			return nil, bad("inference returned an unresolvable citation")
		}
	}
	if err = validateFindings(b.Workflow, result.Findings, allowed); err != nil {
		return nil, err
	}
	result.Deterministic = deterministic
	if !result.Unknown && len(result.Citations) == 0 {
		return nil, bad("inference returned an ungrounded answer")
	}
	if len(result.Answer) > 16000 || strings.TrimSpace(result.Answer) == "" {
		return nil, bad("invalid inference response")
	}
	if (b.Workflow == "canon_query" || b.Workflow == "consistency_check" || b.Workflow == "narrative_generate") && len(result.Operations) > 0 {
		return nil, bad("read-only workflow returned mutations")
	}
	if err = validateStoryMemory(result.MemorySummary, result.Choices); err != nil {
		return nil, err
	}
	if result.MemorySummary != "" && b.Workflow != "story_turn" {
		return nil, bad("only story turns may propose a memory summary")
	}
	if len(result.Choices) > 0 && b.Workflow != "story_turn" && b.Workflow != "narrative_generate" {
		return nil, bad("choices require a creative workflow")
	}
	result.SessionVersion = nil
	if story != nil {
		result.SessionVersion = &story.Version
	}
	if len(result.Operations) > 0 {
		if b.Workflow == "story_turn" {
			if err = validateStoryOperations(result.Operations, b.Timeline); err != nil {
				return nil, err
			}
		}
		combined := Snapshot{}
		for k, v := range snapshot {
			combined[k] = v
		}
		for k, v := range provisional {
			combined[k] = v
		}
		if _, err = applyWithMode(combined, result.Operations, story != nil && story.Mode == "sandbox"); err != nil {
			return nil, err
		}
	}
	effective := []Record{}
	superseded := map[string]bool{}
	for _, r := range records {
		if r.Kind == "established_account" && r.Supersedes != "" {
			superseded[r.Supersedes] = true
		}
	}
	for _, r := range records {
		if r.Kind == "established_account" && !superseded[r.ID] {
			effective = append(effective, r)
		}
	}
	result.EstablishedAccounts = Citations(sc.world.ID, b.Revision, b.Timeline, effective)
	result.BaseRevision = b.Revision
	result.EvidenceScope = evidenceScope
	provenance.LatencyMS = time.Since(started).Milliseconds()
	if budget != nil && budget.Mode == "proxy" && result.Model == "none" {
		provenance.AccountingStatus = "not_requested"
	}
	if budget != nil && budget.Mode == "proxy" && result.Model != "none" && result.Inference == nil {
		return nil, bad("missing proxy provenance")
	}
	if result.Inference != nil && budget != nil && budget.Mode == "proxy" {
		p := result.Inference
		if p.RequestID != provenance.RequestID || p.Profile != provenance.Profile || p.ProfileRevision != provenance.ProfileRevision {
			return nil, bad("inference provenance mismatch")
		}
		provenance.ProxyRequestID, provenance.Provider = p.RequestID, p.Provider
		provenance.AccountingStatus, provenance.EstimatedMicros, provenance.ReservedMicros = p.AccountingStatus, p.EstimatedMicros, p.ReservedMicros
	}
	result.Provenance = provenance
	// Reauthorize under the same lock as audit, message and job completion.
	fresh, err := sc.store.lockWorld(ctx, sc.world.ID, sc.actor)
	if err != nil {
		return nil, err
	}
	*sc = *fresh
	if sc.world.Archived {
		return nil, conflict("world archived during generation")
	}
	if b.Workflow == "canon_proposal" && sc.world.Revision != b.Revision {
		return nil, conflict("canon changed during proposal generation")
	}
	if story != nil {
		current, err := sc.session(ctx, b.SessionID)
		if err != nil {
			return nil, err
		}
		if current.Version != story.Version || current.PinnedRevision != b.Revision || current.Timeline != b.Timeline {
			return nil, conflict("story changed during generation")
		}
	}
	if review != nil {
		current, err := sc.change(ctx, b.ChangeID)
		if err != nil {
			return nil, err
		}
		if err := sc.validateChange(ctx, current); err != nil {
			return nil, err
		}
	}
	// Output remains a candidate. UI explicitly creates a draft or persists a provisional turn.
	err = sc.audit(ctx, "ai."+b.Workflow, b.SessionID, map[string]any{"revision": b.Revision, "timeline": b.Timeline, "model": result.Model, "usage": result.Usage, "citations": result.Citations, "evidenceScope": evidenceScope, "provenance": provenance, "findings": result.Findings, "deterministic": deterministic})
	return result, err
}

type ProxyInference struct {
	Model            string `json:"model"`
	Currency         string `json:"currency"`
	RequestID        string `json:"requestId"`
	Profile          string `json:"profile"`
	ProfileRevision  string `json:"profileRevision"`
	Provider         string `json:"provider"`
	AccountingStatus string `json:"accountingStatus"`
	EstimatedMicros  int64  `json:"estimatedMicros"`
	ReservedMicros   int64  `json:"reservedMicros"`
}
