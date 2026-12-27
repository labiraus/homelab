package worldbuilder

import (
	"fmt"
	"testing"
)

// Exercise the validation and dependency work shared by concurrent previews.
// Database lock compatibility is tested separately against real PostgreSQL.
func BenchmarkPreview5000(b *testing.B) {
	before := Snapshot{"main": {ID: "main", Kind: "timeline", Label: "Main"}}
	before["person"] = Record{ID: "person", Kind: "type", Label: "Person"}
	before["hero"] = Record{ID: "hero", Kind: "entity", Type: "person", Label: "Traveller"}
	before["source"] = Record{ID: "source", Kind: "source", Label: "Journal"}
	for i := 0; i < 4996; i++ {
		id := fmt.Sprintf("entry_%04d", i)
		before[id] = Record{ID: id, Kind: "event", Label: id, Subject: "hero", From: ptr(int64(i)), Source: "source", Timeline: "main"}
	}
	edited := before["hero"]
	edited.Label = "Bridge keeper"
	ops := []Operation{{Action: "put", ID: "hero", Record: &edited}}
	b.ReportAllocs()
	b.ResetTimer()
	b.RunParallel(func(pb *testing.PB) {
		for pb.Next() {
			if _, err := Apply(before, ops); err != nil {
				b.Error(err)
				return
			}
			p := changePreview{Timeline: "main"}
			if err := p.compare(before, ops, 20, 100); err != nil || len(p.Records) != 1 || len(p.Related) != 20 || p.Total != 4997 {
				b.Errorf("incorrect preview page: total=%d err=%v", p.Total, err)
				return
			}
		}
	})
}

// Offline upper-bound domain microbenchmark, not representative LAN throughput.
func BenchmarkBoundedCanon5000(b *testing.B) {
	snapshot := Snapshot{"main": {ID: "main", Kind: "timeline", Label: "Main"}, "person": {ID: "person", Kind: "type", Label: "Person"}}
	for i := 0; i < 4998; i++ {
		id := fmt.Sprintf("person_%04d", i)
		snapshot[id] = Record{ID: id, Kind: "entity", Type: "person", Label: "Bridge traveller " + id}
	}
	record := Record{ID: "person_0000", Kind: "entity", Type: "person", Label: "Updated traveller"}
	op := []Operation{{Action: "put", ID: record.ID, Record: &record}}
	b.ReportAllocs()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		after, err := Apply(snapshot, op)
		if err != nil {
			b.Fatal(err)
		}
		if len(Records(after, "main", "traveller", nil)) != 4998 {
			b.Fatal("bounded canon query lost records")
		}
	}
}
