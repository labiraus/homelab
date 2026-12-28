package worldbuilder

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestPrivateDraftOwnershipAndDeletion(t *testing.T) {
	h := setup(t)
	world, thread, message := h.world(), uuid.NewString(), uuid.NewString()
	const owner = "reader@example.test"
	const other = "editor@example.test"
	const tick = "-9223372036854775808"
	route := "/" + world + "/conversations"
	h.call(owner, "POST", route, map[string]any{"id": thread, "title": "Notes", "revision": 0, "timeline": "main", "at": tick}, 200)
	_, err := h.pool.Exec(context.Background(), `INSERT INTO worldbuilder.conversation_message(world_id,conversation_id,id,actor,request,result,status)
 VALUES($1,$2,$3,$4,'{"workflow":"canon_proposal"}','{"baseRevision":0}','complete')`, world, thread, message, other)
	if err != nil {
		t.Fatal(err)
	}
	messages := route + "/" + thread + "/messages"
	path := messages + "/" + message + "/versions"
	base := func(action string) map[string]any {
		return map[string]any{"account": owner, "action": action, "revision": 0, "timeline": "main", "at": tick}
	}
	id := uuid.NewString()
	version := map[string]any{"reason": "Private writing", "createdAt": 42, "operations": []any{map[string]any{"action": "put", "id": "entry", "record": map[string]any{"id": "entry", "kind": "event", "from": "9223372036854775807"}}}}
	keep := base("keep")
	keep["id"] = id
	keep["version"] = version
	keep["at"] = 0
	h.call(owner, "POST", path, keep, 409)
	keep["at"] = tick
	h.call(other, "POST", path, keep, 403)
	h.call(owner, "POST", path, keep, 200)
	h.call(owner, "POST", path, keep, 200)
	version["reason"] = "Different private writing"
	h.call(owner, "POST", path, keep, 409)
	keep["id"] = uuid.NewString()
	h.call(owner, "POST", path, keep, 200)
	if raw := h.call(owner, "POST", path+"?limit=1", base("list"), 200); !strings.Contains(string(raw), `"more":true`) {
		t.Fatal(string(raw))
	}
	for _, actor := range []string{other, "owner@example.test"} {
		list := base("list")
		list["account"] = actor
		if raw := h.call(actor, "POST", path, list, 200); !strings.Contains(string(raw), `"items":[]`) {
			t.Fatal(string(raw))
		}
		list["action"] = "delete"
		list["id"] = id
		h.call(actor, "POST", path, list, 200)
		if raw := h.call(actor, "GET", messages, nil, 200); strings.Contains(string(raw), "Private writing") {
			t.Fatal("private version entered shared history")
		}
	}
	raw := h.call(owner, "POST", path, base("list"), 200)
	if strings.Count(string(raw), "9223372036854775807") != 2 {
		t.Fatal(string(raw))
	}
	del := base("delete")
	del["id"] = id
	h.call(owner, "POST", path, del, 200)
	h.call(owner, "POST", path, del, 200)
	keep["id"] = id
	version["reason"] = "Private writing"
	h.call(owner, "POST", path, keep, 410)
	raw = h.call(owner, "POST", path, base("list"), 200)
	if strings.Contains(string(raw), "Private writing") || !strings.Contains(string(raw), `"version":null`) {
		t.Fatal(string(raw))
	}
	var current World
	if err = json.Unmarshal(h.call(owner, "GET", "/"+world, nil, 200), &current); err != nil || current.Revision != 0 || !current.Capabilities["privateDrafts"] {
		t.Fatalf("unexpected world: %+v", current)
	}
	h.call("owner@example.test", "POST", "/"+world+"/administration", AdminRequest{RequestID: uuid.NewString(), ExpectedVersion: current.AdminVersion, Action: "remove_member", Principal: owner, Reason: "Revoke"}, 200)
	for _, body := range []map[string]any{base("list"), del, keep} {
		h.call(owner, "POST", path, body, 404)
	}
}

func TestPrivateDraftPayload(t *testing.T) {
	for _, invalid := range []string{`{}`, `{"createdAt":1,"reason":"","operations":[]}`, `{"createdAt":1,"reason":"","operations":[{"id":"x","action":"approve"}]}`, `{"createdAt":1,"reason":"","operations":[{"id":"x","action":"delete"}],"sessionId":"private"}`} {
		if validPrivateDraft(json.RawMessage(invalid)) {
			t.Fatal(invalid)
		}
	}
}
