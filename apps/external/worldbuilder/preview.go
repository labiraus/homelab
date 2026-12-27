package worldbuilder

import (
	"context"
	"errors"
	"sort"
)

type previewRequest struct {
	BaseRevision *int64      `json:"baseRevision"`
	Timeline     string      `json:"timeline"`
	At           *ExactTick  `json:"at,omitempty"`
	Operations   []Operation `json:"operations"`
}

type changePreview struct {
	BaseRevision    int64        `json:"baseRevision"`
	CurrentRevision int64        `json:"currentRevision"`
	Timeline        string       `json:"timeline"`
	At              *ExactTick   `json:"at,omitempty"`
	Records         []RecordDiff `json:"records"`
	OutsideScope    []string     `json:"outsideScope"`
	Related         []Record     `json:"related"`
	Total           int          `json:"total"`
	ValidationError string       `json:"validationError,omitempty"`
}

func (s *Store) preview(ctx context.Context, world, actor string, req previewRequest, limit, offset int64) (*changePreview, error) {
	sc, err := s.acquireWorld(ctx, world, actor, true)
	if err != nil {
		return nil, err
	}
	// Even a successful preview must never persist state.
	defer sc.tx.Rollback(ctx)
	if sc.world.Archived {
		return nil, conflict("world is archived; an owner must reopen it before writing")
	}
	if !sc.can("author", "reader") {
		return nil, forbidden
	}
	if req.BaseRevision == nil || *req.BaseRevision < 0 {
		return nil, bad("provide a nonnegative base revision")
	}
	if len(req.Operations) < 1 || len(req.Operations) > 100 {
		return nil, bad("provide between 1 and 100 operations")
	}
	before, err := sc.snapshot(ctx, *req.BaseRevision)
	if err != nil {
		return nil, err
	}
	if before[req.Timeline].Kind != "timeline" {
		return nil, bad("unknown timeline at requested revision")
	}
	p := &changePreview{
		BaseRevision: *req.BaseRevision, CurrentRevision: sc.world.Revision, Timeline: req.Timeline, At: req.At,
		Records: []RecordDiff{}, OutsideScope: []string{}, Related: []Record{},
	}
	// A stale base still supplies a useful comparison but cannot pass a save.
	if p.BaseRevision == p.CurrentRevision {
		if err := sc.checkDraft(ctx, before, req.Operations); err != nil {
			var problem *Problem
			if !errors.As(err, &problem) || problem.Status != 422 {
				return nil, err
			}
			p.ValidationError = problem.Message
		}
	}
	if err := p.compare(before, req.Operations, limit, offset); err != nil {
		return nil, err
	}
	return p, nil
}

// Compare only explicit edits. Follow direct typed references from the before
// and proposed sides, and incoming references to changed IDs and their subjects.
// Never infer links by searching prose or treat proposed data as evidence.
func (p *changePreview) compare(before Snapshot, operations []Operation, limit, offset int64) error {
	touched := map[string]bool{}
	anchors := map[string]bool{}
	wanted := map[string]bool{}
	at := (*int64)(p.At)
	for _, op := range operations {
		if touched[op.ID] || !identifier.MatchString(op.ID) ||
			!(op.Action == "delete" && op.Record == nil || op.Action == "put" && op.Record != nil && op.Record.ID == op.ID) {
			return bad("invalid or duplicate operation in preview")
		}
		touched[op.ID] = true
		old := recordAt(before, op.ID)
		if old != nil && !Visible(*old, p.Timeline, at) || op.Record != nil && !Visible(*op.Record, p.Timeline, at) {
			p.OutsideScope = append(p.OutsideScope, op.ID)
			continue
		}
		if sameRecord(old, op.Record) {
			continue
		}
		p.Records = append(p.Records, RecordDiff{ID: op.ID, Before: old, After: op.Record})
		anchors[op.ID] = true
		for _, side := range []*Record{old, op.Record} {
			if side == nil {
				continue
			}
			for _, ref := range recordReferences(*side) {
				if ref != "" {
					wanted[ref] = true
				}
			}
			if side.Subject != "" {
				anchors[side.Subject] = true
			}
			if side.Target != "" {
				anchors[side.Target] = true
			}
		}
	}
	sort.Slice(p.Records, func(i, j int) bool { return p.Records[i].ID < p.Records[j].ID })
	ids := []string{}
	for id, r := range before {
		if touched[id] || !Visible(r, p.Timeline, at) {
			continue
		}
		linked := wanted[id]
		for _, ref := range recordReferences(r) {
			if anchors[ref] {
				linked = true
				break
			}
		}
		if linked {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	p.Total = len(ids)
	start := min(offset, int64(len(ids)))
	for _, id := range ids[start : start+min(limit, int64(len(ids))-start)] {
		p.Related = append(p.Related, before[id])
	}
	return nil
}
