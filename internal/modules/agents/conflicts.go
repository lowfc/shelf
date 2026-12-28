package agents

import (
	"context"
	"maps"
	"slices"
	"strings"

	"github.com/jmoiron/sqlx"
)

type tagConflict struct {
	Proposal int64 `json:"proposal"`
	Tracks   int   `json:"tracks"`
}

// Compare saved revisions across the whole pending Inbox, independent of list filters.
func (m *Module) tagConflicts(ctx context.Context, wanted map[int64]bool) (map[int64]map[string][]tagConflict, error) {
	result := make(map[int64]map[string][]tagConflict)
	if len(wanted) == 0 {
		return result, nil
	}
	var rows []struct {
		ID      int64
		Base    string
		Ops     string
		Pending string
	}
	query, args, err := sqlx.In(`WITH pairs AS (
 SELECT DISTINCT a.proposal_id AS wanted, b.proposal_id AS peer
 FROM agents_targets a JOIN agents_targets b ON a.path=b.path AND a.proposal_id!=b.proposal_id
 JOIN agents_proposals other ON other.id=b.proposal_id
 WHERE a.proposal_id IN (?) AND other.pending>0 AND other.withdrawn_at IS NULL
 )
 SELECT p.id, r.base, r.ops, json_group_array(o.op_id) AS pending
 FROM agents_proposals p JOIN agents_revisions r ON r.proposal_id=p.id AND r.revision=p.head
 JOIN agents_ops o ON o.proposal_id=p.id AND o.decision='pending' AND o.type='tag'
 WHERE p.pending>0 AND p.withdrawn_at IS NULL AND p.id IN (SELECT wanted FROM pairs UNION SELECT peer FROM pairs)
 GROUP BY p.id`, slices.Collect(maps.Keys(wanted)))
	if err != nil {
		return nil, err
	}
	err = m.db.R.SelectContext(ctx, &rows, query, args...)
	if err != nil {
		return nil, err
	}
	keys := map[string]string{}
	if lib := m.library(); lib != nil {
		for _, f := range lib.Fields() {
			if f.Key != "" {
				keys[f.Name] = "key:" + strings.ToUpper(f.Key)
			}
		}
	}
	type target struct {
		track int64
		slot  string
	}
	type suggestion struct {
		id     int64
		op     string
		values []string
	}
	byTarget := map[target][]suggestion{}
	for _, row := range rows {
		pending := map[string]bool{}
		for _, id := range decodeJSON(row.Pending, []string{}) {
			pending[id] = true
		}
		aliases := map[int64]map[string][]string{}
		for _, b := range decodeJSON(row.Base, []conflictBase{}) {
			aliases[b.TrackID] = b.FieldKeys
		}
		for _, op := range decodeOps(row.Ops) {
			if !pending[op.ID] {
				continue
			}
			for _, tr := range op.Tracks {
				// Revisions can name the same field while recording different aliases.
				slots := []string{op.slot()}
				if aliases := aliases[tr.TrackID][op.Field]; len(aliases) > 0 {
					slots = append(slots, aliases...)
				} else if key := keys[op.Field]; key != "" {
					slots = append(slots, key)
				}
				for _, slot := range slots {
					k := target{tr.TrackID, slot}
					byTarget[k] = append(byTarget[k], suggestion{row.ID, op.ID, tr.Values})
				}
			}
		}
	}
	// Several keys can feed one field. Count each track only once per peer.
	type field struct {
		id int64
		op string
	}
	conflicts := map[field]map[int64]map[int64]bool{}
	for k, group := range byTarget {
		for _, a := range group {
			if !wanted[a.id] {
				continue
			}
			for _, b := range group {
				if a.id == b.id || slices.Equal(a.values, b.values) {
					continue
				}
				f := field{a.id, a.op}
				if conflicts[f] == nil {
					conflicts[f] = map[int64]map[int64]bool{}
				}
				if conflicts[f][b.id] == nil {
					conflicts[f][b.id] = map[int64]bool{}
				}
				conflicts[f][b.id][k.track] = true
			}
		}
	}
	for f, peers := range conflicts {
		if result[f.id] == nil {
			result[f.id] = map[string][]tagConflict{}
		}
		for _, peer := range slices.Sorted(maps.Keys(peers)) {
			result[f.id][f.op] = append(result[f.id][f.op], tagConflict{peer, len(peers[peer])})
		}
	}
	return result, nil
}

// Preserve the keys present at review time without exposing them in the API base.
type conflictBase struct {
	BaseTrack
	FieldKeys map[string][]string `json:"field_keys,omitempty"`
}

func (p prepared) conflictBase() []conflictBase {
	fields := map[string]bool{}
	for _, op := range p.ops {
		if op.Field != "" {
			fields[op.Field] = true
		}
	}
	byTrack := map[int64]map[string][]string{}
	for _, tr := range p.album.Tracks {
		for _, tag := range tr.Tags {
			if tag.Extended {
				continue
			}
			for _, field := range tag.Fields {
				if !fields[field] {
					continue
				}
				if byTrack[tr.ID] == nil {
					byTrack[tr.ID] = map[string][]string{}
				}
				byTrack[tr.ID][field] = append(byTrack[tr.ID][field], "key:"+strings.ToUpper(tag.Key))
			}
		}
	}
	base := make([]conflictBase, len(p.base))
	for i, b := range p.base {
		base[i] = conflictBase{b, byTrack[b.TrackID]}
	}
	return base
}
