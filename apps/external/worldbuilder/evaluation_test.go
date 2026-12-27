package worldbuilder

import (
	"encoding/json"
	"os"
	"testing"
)

// The processor accepts evidence as data. Verify that the same synthetic world
// can actually be published and queried by the service that owns canon.
func TestWorldbuilderEvaluation(t *testing.T) {
	if _, err := os.Stat("../../processor"); os.IsNotExist(err) {
		t.Skip("processor fixtures require the full repository checkout")
	}
	raw, err := os.ReadFile("../../processor/test/fixtures/worldbuilder-evaluation.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Timeline string
		Revision int64
		Records  []Record
		Cases    []struct {
			ID     string
			Accept bool
			Output struct {
				Citations  []string
				Operations []Operation
				Findings   []struct{ Citations []string }
			}
		}
	}
	if err := json.Unmarshal(raw, &fixture); err != nil {
		t.Fatal(err)
	}
	var seed []Operation
	for _, r := range fixture.Records {
		seed = append(seed, Operation{Action: "put", ID: r.ID, Record: &r})
	}
	published, err := Apply(Snapshot{}, seed)
	if err != nil {
		t.Fatal(err)
	}

	accepted := map[string]bool{}
	for _, c := range fixture.Cases {
		if !c.Accept {
			continue
		}
		accepted[c.ID] = true
		t.Run(c.ID, func(t *testing.T) {
			citations := c.Output.Citations
			for _, f := range c.Output.Findings {
				citations = append(citations, f.Citations...)
			}
			for _, id := range citations {
				if r, ok := published[id]; !ok || !Visible(r, fixture.Timeline, nil) {
					t.Errorf("citation %q is outside published evidence", id)
				}
			}
			ops := c.Output.Operations
			for i, op := range ops {
				// The processor fills in missing IDs for put operations.
				if op.Action == "put" && op.Record != nil && op.ID == "" {
					ops[i].ID = op.Record.ID
				}
			}
			if len(ops) > 0 {
				if _, err := Apply(published, ops); err != nil {
					t.Fatal(err)
				}
			}
			switch c.ID {
			case "council-incoming-influence":
				filter := relationshipFilter{direction: "incoming", predicate: "influences", neighborType: "faction"}
				page, err := relationshipPage(published, "council", fixture.Timeline, fixture.Revision, nil, 4, 0, filter)
				if err != nil {
					t.Fatal(err)
				}
				if page.Total != 1 || len(page.Records) != 1 || page.Records[0].Subject != "veyr" || page.Records[0].Target != "council" {
					t.Fatalf("expected only House Veyr influencing the Council, got %+v", page)
				}
			case "aldric-survival-draft":
				p := changePreview{Timeline: fixture.Timeline}
				if err := p.compare(published, ops, 100, 0); err != nil {
					t.Fatal(err)
				}
				if len(p.Records) != 1 || p.Records[0].ID != "aldric-alive" || published["aldric-alive"].Value != false {
					t.Fatalf("expected one draft change and an unchanged published fact, got %+v", p)
				}
				diff := p.Records[0]
				if diff.Before == nil || diff.Before.Value != false || diff.After == nil || diff.After.Value != true {
					t.Fatalf("expected survival to change from false to true, got %+v", diff)
				}
				related := map[string]bool{}
				for _, r := range p.Related {
					related[r.ID] = true
				}
				if !related["burial"] || !related["succession"] {
					t.Fatalf("expected both consequences for review, got %v", related)
				}
			}
		})
	}
	if !accepted["council-incoming-influence"] || !accepted["aldric-survival-draft"] {
		t.Fatal("missing accepted Ashfall scenarios")
	}
}
