package worldbuilder

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"reflect"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type privateDraftRequest struct {
	Action   string          `json:"action"`
	Account  string          `json:"account"`
	Timeline string          `json:"timeline"`
	Revision *int64          `json:"revision"`
	At       *ExactTick      `json:"at,omitempty"`
	ID       string          `json:"id,omitempty"`
	Version  json.RawMessage `json:"version,omitempty"`
}

// Check editor structure without requiring a finished, publishable proposal.
// Store the original JSON so optional fields and exact tick strings round trip.
func validPrivateDraft(raw json.RawMessage) bool {
	var v struct {
		CreatedAt  *int64      `json:"createdAt"`
		Operations []Operation `json:"operations"`
		Reason     *string     `json:"reason"`
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if d.Decode(&v) != nil || v.CreatedAt == nil || *v.CreatedAt < 0 || *v.CreatedAt > 8640000000000000 || v.Reason == nil || len(*v.Reason) > 8000 || len(v.Operations) == 0 || len(v.Operations) > 100 {
		return false
	}
	seen := map[string]bool{}
	for _, op := range v.Operations {
		if !identifier.MatchString(op.ID) || seen[op.ID] {
			return false
		}
		seen[op.ID] = true
		switch op.Action {
		case "put":
			if op.Record == nil || op.Record.ID != op.ID || op.Record.Kind == "" {
				return false
			}
		case "delete":
			if op.Record != nil {
				return false
			}
		default:
			return false
		}
	}
	return true
}

func (sc *scope) privateDrafts(w http.ResponseWriter, r *http.Request, thread, message string, limit, offset int64) (any, error) {
	// The capability also requires direct membership, including for admins.
	if !sc.world.Capabilities["privateDrafts"] || r.Method != "POST" {
		return nil, missing
	}
	if _, err := uuid.Parse(thread); err != nil {
		return nil, missing
	}
	if _, err := uuid.Parse(message); err != nil {
		return nil, missing
	}
	var b privateDraftRequest
	if err := decode(w, r, &b); err != nil {
		return nil, err
	}
	if b.Account != sc.actor {
		return nil, forbidden
	}
	ctx := r.Context()
	var rev int64
	var timeline string
	var at *ExactTick
	err := sc.tx.QueryRow(ctx, `SELECT c.revision,c.timeline,c.at FROM worldbuilder.conversation c
        JOIN worldbuilder.conversation_message m ON (c.world_id,c.id)=(m.world_id,m.conversation_id)
        WHERE c.world_id=$1 AND c.id=$2 AND m.id=$3 AND m.status='complete'
        AND m.request->>'workflow'='canon_proposal' AND m.result IS NOT NULL`, sc.world.ID, thread, message).Scan(&rev, &timeline, &at)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, missing
	}
	if err != nil {
		return nil, err
	}
	if b.Revision == nil || *b.Revision != rev || b.Timeline != timeline || !reflect.DeepEqual(b.At, at) {
		return nil, conflict("open the original conversation scope")
	}
	const owner = `world_id=$1 AND conversation_id=$2 AND message_id=$3 AND owner=$4`
	const one = owner + ` AND id=$5`
	if b.Action == "list" {
		if b.ID != "" || len(b.Version) != 0 {
			return nil, bad("unexpected version")
		}
		if limit > 10 {
			limit = 10
		}
		rows, err := sc.tx.Query(ctx, `SELECT id::text,payload FROM worldbuilder.private_draft WHERE `+owner+` ORDER BY id LIMIT $5 OFFSET $6`, sc.world.ID, thread, message, sc.actor, limit+1, offset)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		type item struct {
			ID      string          `json:"id"`
			Version json.RawMessage `json:"version"`
		}
		versions := []item{}
		more := false
		for rows.Next() {
			if int64(len(versions)) == limit {
				more = true
				break
			}
			var v item
			if err := rows.Scan(&v.ID, &v.Version); err != nil {
				return nil, err
			}
			versions = append(versions, v)
		}
		return map[string]any{"items": versions, "more": more}, rows.Err()
	}
	id, err := uuid.Parse(b.ID)
	if err != nil || id.Version() != 4 || id.String() != b.ID {
		return nil, bad("expected a version UUID")
	}
	switch b.Action {
	case "keep":
		if !validPrivateDraft(b.Version) {
			return nil, bad("invalid private version")
		}
		_, err = sc.tx.Exec(ctx, `INSERT INTO worldbuilder.private_draft(world_id,conversation_id,message_id,owner,id,payload)
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`, sc.world.ID, thread, message, sc.actor, b.ID, b.Version)
		if err != nil {
			return nil, err
		}
		var erased, same bool
		err = sc.tx.QueryRow(ctx, `SELECT payload IS NULL,payload IS NOT DISTINCT FROM $6::jsonb FROM worldbuilder.private_draft WHERE `+one, sc.world.ID, thread, message, sc.actor, b.ID, b.Version).Scan(&erased, &same)
		if err != nil {
			return nil, err
		}
		if erased {
			return nil, &Problem{410, "deleted", "version was deleted"}
		}
		if !same {
			return nil, conflict("version ID already has different edits")
		}
	case "delete":
		if len(b.Version) != 0 {
			return nil, bad("unexpected version")
		}
		// A repeated delete is harmless. A delayed keep cannot recreate erased text.
		_, err = sc.tx.Exec(ctx, `UPDATE worldbuilder.private_draft SET payload=NULL WHERE `+one+` AND payload IS NOT NULL`, sc.world.ID, thread, message, sc.actor, b.ID)
		if err != nil {
			return nil, err
		}
	default:
		return nil, bad("unknown private draft action")
	}
	return map[string]string{"id": b.ID}, nil
}
