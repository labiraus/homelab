package worldbuilder

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestConcurrentPreviewsExcludeWorldWriters(t *testing.T) {
	h := setup(t)
	w := h.world()
	store := &Store{Pool: h.pool}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	first, err := store.acquireWorld(ctx, w, "reader@example.test", true)
	if err != nil {
		t.Fatal(err)
	}
	defer first.tx.Rollback(context.Background())

	// Use the actual second preview transaction. A serializing FOR UPDATE
	// would time out here while the first preview holds its shared lock.
	req := previewRequest{BaseRevision: ptr(0), Timeline: "main", Operations: fixture()}
	start := time.Now()
	result, err := store.preview(ctx, w, "editor@example.test", req, 100, 0)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("second preview with the first transaction open: %v", time.Since(start))
	if len(result.Records) != len(req.Operations) || result.ValidationError != "" {
		t.Fatalf("incomplete comparison: %+v", result)
	}
	_, err = h.pool.Exec(ctx, "SELECT id FROM worldbuilder.world WHERE id=$1 FOR UPDATE NOWAIT", w)
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "55P03" {
		t.Fatalf("expected writer lock refusal, got %v", err)
	}
	if err := first.tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	// A real proposal can acquire the exclusive lock after both readers exit.
	h.draft(w, 0, req.Operations)
}

func TestPreviewDoesNotSaveAndMatchesPublishedBase(t *testing.T) {
	h := setup(t)
	w := h.world()
	h.publish(w, h.draft(w, 0, fixture()))
	path := "/" + w + "/changes/preview"
	ops := []Operation{{Action: "put", ID: "hero", Record: &Record{ID: "hero", Kind: "entity", Label: "Survivor", Type: "person"}}}
	body := map[string]any{"baseRevision": 1, "timeline": "main", "at": "10", "operations": ops}
	counts := func() [4]int {
		var n [4]int
		err := h.pool.QueryRow(context.Background(), `SELECT
            (SELECT count(*) FROM worldbuilder.revision WHERE world_id=$1),
            (SELECT count(*) FROM worldbuilder.change_set WHERE world_id=$1),
            (SELECT count(*) FROM worldbuilder.audit WHERE world_id=$1),
            (SELECT count(*) FROM worldbuilder.outbox WHERE world_id=$1)`, w).Scan(&n[0], &n[1], &n[2], &n[3])
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	preview := func(q string) changePreview {
		var p changePreview
		if err := json.Unmarshal(h.call("reader@example.test", "POST", path+q, body, 200), &p); err != nil {
			t.Fatal(err)
		}
		return p
	}
	original := counts()
	p := preview("?limit=1")
	if p.ValidationError != "" || p.BaseRevision != 1 || p.CurrentRevision != 1 || len(p.Records) != 1 ||
		p.Records[0].Before.Label != "Hero" || p.Records[0].After.Label != "Survivor" || p.Total != 3 || len(p.Related) != 1 || p.Related[0].ID != "age" {
		t.Fatalf("wrong preview: %+v", p)
	}
	if page := preview("?offset=1&limit=1"); page.Related[0].ID != "edge" {
		t.Fatal("missing incoming dependency")
	}
	body["at"] = "9223372036854775807"
	if page := preview(""); page.Total != 2 || page.Related[0].ID != "edge" || *page.At != 9223372036854775807 {
		t.Fatal("expired fact leaked or tick changed")
	}
	body["operations"] = []Operation{{ID: "age", Action: "delete"}}
	if page := preview(""); len(page.Records) != 0 || len(page.OutsideScope) != 1 || page.Total != 0 {
		t.Fatal("hidden record leaked")
	}
	body["operations"] = []Operation{{ID: "hero", Action: "delete"}}
	if page := preview(""); page.ValidationError == "" || page.Records[0].After != nil {
		t.Fatal("unchecked dangling references")
	}
	h.call("outsider@example.test", "POST", path, body, 404)
	body["timeline"] = "missing"
	h.call("reader@example.test", "POST", path, body, 422)
	body["timeline"] = "main"
	body["operations"] = ops
	delete(body, "baseRevision")
	h.call("reader@example.test", "POST", path, body, 422)
	if counts() != original {
		t.Fatal("preview wrote persistent state")
	}
	id := h.draft(w, 1, ops)
	var diff struct {
		Records []RecordDiff `json:"records"`
	}
	if err := json.Unmarshal(h.call("reader@example.test", "GET", "/"+w+"/changes/"+id+"/diff", nil, 200), &diff); err != nil || !reflect.DeepEqual(diff.Records, p.Records) {
		t.Fatalf("saved diff diverged: %v %+v", err, diff)
	}
	h.publish(w, id)
	body["baseRevision"] = 1
	stale := preview("")
	if stale.CurrentRevision != 2 || stale.BaseRevision != 1 || !reflect.DeepEqual(stale.Records, p.Records) {
		t.Fatal("stale preview silently rebased")
	}
}
