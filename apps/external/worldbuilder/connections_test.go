package worldbuilder

import (
	"encoding/json"
	"fmt"
	"testing"
)

func TestConnectionsScopedPinnedAndTemporal(t *testing.T) {
	h := setup(t)
	w := h.world()
	h.publish(w, h.draft(w, 0, fixture()))
	p := "/" + w + "/records/hero/connections?revision=1&timeline=main&at=30"
	var got struct {
		Records []Record `json:"records"`
		Total   int      `json:"total"`
	}
	if err := json.Unmarshal(h.call("reader@example.test", "GET", p, nil, 200), &got); err != nil {
		t.Fatal(err)
	}
	foundEdge := false
	for _, r := range got.Records {
		if r.ID == "age" {
			t.Fatal("expired fact leaked into traversal")
		}
		if r.ID == "edge" {
			foundEdge = true
		}
	}
	if !foundEdge {
		t.Fatal("incoming relationship missing")
	}
	h.call("stranger@example.test", "GET", p, nil, 404)
	h.call("reader@example.test", "GET", "/"+w+"/records/hero/connections?revision=0&timeline=main", nil, 404)
	h.call("reader@example.test", "GET", p+"&limit=1&offset=999", nil, 200)
	h.call("reader@example.test", "GET", "/"+w+"/records/hero/connections?revision=1&timeline=foreign", nil, 422)
}

func TestRelationshipPageScopedLabelsAndPagination(t *testing.T) {
	h := setup(t)
	w := h.world()
	ops := append(fixture(),
		Operation{Action: "put", ID: "back", Record: &Record{ID: "back", Kind: "relationship", Subject: "friend", Target: "hero", Predicate: "friend", Timeline: "main", Source: "source", Until: ptr(30)}},
		Operation{Action: "put", ID: "other", Record: &Record{ID: "other", Kind: "timeline", Label: "Other"}},
		Operation{Action: "put", ID: "elsewhere", Record: &Record{ID: "elsewhere", Kind: "relationship", Subject: "hero", Target: "friend", Predicate: "friend", Timeline: "other", Source: "source"}},
	)
	h.publish(w, h.draft(w, 0, ops))
	h.publish(w, h.draft(w, 1, []Operation{{Action: "put", ID: "hero", Record: &Record{ID: "hero", Kind: "entity", Type: "person", Label: "Later name"}}}))
	p := "/" + w + "/records/hero/connections?revision=1&timeline=main&kind=relationship&limit=1"
	for _, tc := range []struct {
		query, edge string
		total       int
	}{
		{"&at=10", "back", 2},
		{"&at=10&offset=1", "edge", 2},
		{"&at=30", "edge", 1},
	} {
		var got struct {
			Labels  map[string]string
			Records []Record
			Total   int
		}
		if err := json.Unmarshal(h.call("reader@example.test", "GET", p+tc.query, nil, 200), &got); err != nil {
			t.Fatal(err)
		}
		if len(got.Records) != 1 || got.Records[0].ID != tc.edge || got.Total != tc.total ||
			len(got.Labels) != 3 || got.Labels["hero"] != "Hero" || got.Labels["friend"] != "Friend" || got.Labels["source"] != "Author notes" {
			t.Fatalf("bad scoped page for %s: %+v", tc.query, got)
		}
	}
	h.call("stranger@example.test", "GET", p, nil, 404)
	h.call("reader@example.test", "GET", "/"+w+"/records/source/connections?timeline=main&kind=relationship", nil, 422)
	h.call("reader@example.test", "GET", "/"+w+"/records/hero/connections?timeline=main&kind=unknown", nil, 422)
}

func TestRelationshipPageBeyondOverview(t *testing.T) {
	s := Snapshot{
		"main":   {ID: "main", Kind: "timeline"},
		"z":      {ID: "z", Kind: "entity", Label: "Council"},
		"ally":   {ID: "ally", Kind: "entity", Label: "Ally"},
		"notes":  {ID: "notes", Kind: "source", Label: "Notes"},
		"hidden": {ID: "hidden", Kind: "source", Label: "Off timeline", Timeline: "elsewhere"},
		"one":    {ID: "one", Kind: "relationship", Subject: "z", Target: "ally", Source: "hidden"},
		"two":    {ID: "two", Kind: "relationship", Subject: "ally", Target: "z", Source: "notes"},
	}
	for i := range 500 {
		id := fmt.Sprintf("a-%03d", i)
		s[id] = Record{ID: id, Kind: "entity", Label: "Other"}
	}
	if Records(s, "main", "", nil)[499].ID >= "z" {
		t.Fatal("fixture must put the subject beyond the overview")
	}
	got, err := relationshipPage(s, "z", "main", 2, ptr(0), 1, 0)
	if err != nil {
		t.Fatal(err)
	}
	if got.Total != 2 || len(got.Records) != 1 || got.Records[0].ID != "one" ||
		len(got.Labels) != 2 || got.Labels["z"] != "Council" || got.Labels["ally"] != "Ally" {
		t.Fatalf("unexpected page or labels from an invisible or unpaged source: %+v", got)
	}
}
