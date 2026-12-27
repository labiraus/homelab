package worldbuilder

import "sort"

type relationshipFilter struct {
	direction    string
	predicate    string
	neighborType string
}

type relationshipResult struct {
	Predicates    []string          `json:"predicates"`
	NeighborTypes map[string]string `json:"neighborTypes"`
	RecordID      string            `json:"recordId"`
	Revision      int64             `json:"revision"`
	Timeline      string            `json:"timeline"`
	Records       []Record          `json:"records"`
	Total         int64             `json:"total"`
	Labels        map[string]string `json:"labels"`
}

// relationshipPage selects edges before pagination. Only resolve names for the
// returned page, under the same visibility rules as an individual record read.
func relationshipPage(snapshot Snapshot, id, timeline string, revision int64, at *int64, limit, offset int64, filter relationshipFilter) (*relationshipResult, error) {
	if snapshot[timeline].Kind != "timeline" {
		return nil, bad("unknown timeline")
	}
	root, ok := snapshot[id]
	if !ok || !Visible(root, timeline, at) {
		return nil, missing
	}
	if root.Kind != "entity" {
		return nil, bad("relationship focus requires an entity")
	}
	if filter.direction != "" && filter.direction != "incoming" && filter.direction != "outgoing" {
		return nil, bad("relationship direction must be incoming or outgoing")
	}
	// Derive choices from the full visible neighbourhood. A zero-match
	// combination must still offer all the choices needed to change it.
	types := map[string]string{}
	predicates := []string{}
	seen := map[string]bool{}
	ids := []string{}
	for _, r := range snapshot {
		if r.Kind != "relationship" || (r.Subject != id && r.Target != id) || !Visible(r, timeline, at) {
			continue
		}
		if !seen[r.Predicate] {
			seen[r.Predicate] = true
			predicates = append(predicates, r.Predicate)
		}
		other := r.Subject
		if other == id {
			other = r.Target
		}
		kind := ""
		if entity, ok := snapshot[other]; ok && Visible(entity, timeline, at) {
			if t, ok := snapshot[entity.Type]; ok && t.Kind == "type" && Visible(t, timeline, at) {
				kind = t.ID
				types[kind] = t.Label
			}
		}
		if (filter.direction == "incoming" && r.Target != id) ||
			(filter.direction == "outgoing" && r.Subject != id) ||
			(filter.predicate != "" && r.Predicate != filter.predicate) ||
			(filter.neighborType != "" && kind != filter.neighborType) {
			continue
		}
		ids = append(ids, r.ID)
	}
	sort.Strings(predicates)
	sort.Strings(ids)
	total := int64(len(ids))
	start := min(offset, total)
	labels := map[string]string{id: root.Label}
	records := []Record{}
	for _, key := range ids[start : start+min(limit, total-start)] {
		r := snapshot[key]
		records = append(records, r)
		for _, ref := range []string{r.Subject, r.Target, r.Source} {
			if linked, ok := snapshot[ref]; ok && Visible(linked, timeline, at) {
				labels[ref] = linked.Label
			}
		}
	}
	return &relationshipResult{
		Predicates: predicates, NeighborTypes: types,
		RecordID: id, Revision: revision, Timeline: timeline,
		Records: records, Total: total, Labels: labels,
	}, nil
}

// Connections returns explicit forward/back references at one immutable scope.
// It never follows attributes as URLs or interprets source text as references.
func Connections(snapshot Snapshot, id, timeline string, at *int64) ([]Record, error) {
	if snapshot[timeline].Kind != "timeline" {
		return nil, bad("unknown timeline")
	}
	root, ok := snapshot[id]
	if !ok || !Visible(root, timeline, at) {
		return nil, missing
	}
	wanted := map[string]bool{}
	for _, ref := range recordReferences(root) {
		wanted[ref] = true
	}
	result := []Record{}
	for _, record := range Records(snapshot, timeline, "", at) {
		if record.ID == id {
			continue
		}
		linked := wanted[record.ID]
		for _, ref := range recordReferences(record) {
			if ref == id {
				linked = true
			}
		}
		if linked {
			result = append(result, record)
		}
	}
	return result, nil
}
