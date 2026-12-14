package assistant

import (
	"context"
	"encoding/json"
	"errors"

	"coflow/api/internal/identity"
	"coflow/api/internal/workspace"
	"github.com/jackc/pgx/v5"
)

func isTaskMove(kind, change string) bool {
	return kind == "propose_task_change" && (change == "move" || change == "complete" || change == "reopen")
}

// Keep the exact original input, including the empty column_id used for
// complete/reopen. Its fingerprint is also how Todo verifies sibling writes.
func taskMove(id string, a ToolArgs) workspace.AssistantMove {
	in := workspace.TodoInput{OperationID: "assistant:" + id, Action: a.ChangeAction, ExpectedRevision: a.ExpectedRevision, BoardRevision: a.BoardRevision}
	in.ColumnID = a.ColumnID
	in.Fields = map[string]json.RawMessage{
		"operation_id": mustJSON(in.OperationID), "action": mustJSON(in.Action),
		"expected_revision": mustJSON(in.ExpectedRevision), "board_revision": mustJSON(in.BoardRevision),
		"column_id": mustJSON(in.ColumnID),
	}
	return workspace.AssistantMove{TodoID: a.TodoID, Input: in}
}

func siblingMoves(actions []Action, id string, a ToolArgs) []workspace.AssistantMove {
	var peers []workspace.AssistantMove
	for _, card := range actions {
		if card.ID == id || card.Kind != "propose_task_change" {
			continue
		}
		var other ToolArgs
		if json.Unmarshal(card.Payload, &other) == nil && isTaskMove(card.Kind, other.ChangeAction) &&
			other.TodoID != a.TodoID && other.BoardRevision == a.BoardRevision {
			peers = append(peers, taskMove(card.ID, other))
		}
	}
	return peers
}

func savedMovePeers(ctx context.Context, tx pgx.Tx, p identity.Principal, conversation, id string, a ToolArgs) ([]workspace.AssistantMove, error) {
	var actions []Action
	err := tx.QueryRow(ctx, `SELECT turn->'actions' FROM assistant_conversations c,
		jsonb_array_elements(c.document->'turns') AS turn
		WHERE c.id=$1 AND c.team_id=$2 AND c.owner_id=$3
		AND turn->'actions' @> jsonb_build_array(jsonb_build_object('id',$4::text))`,
		conversation, p.TeamID, p.UserID, id).Scan(&actions)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil // Without a saved turn the original strict check applies.
	}
	return siblingMoves(actions, id, a), err
}

// A failed confirmation is terminal except for an explicit retry of a legacy
// board conflict. Never retry automatically on load, refresh or duplicate POST.
func legacyMoveConflict(card Action, result json.RawMessage) bool {
	if card.Kind != "propose_task_change" || card.State != "failed" {
		return false
	}
	var failure struct {
		Error string `json:"error"`
	}
	return json.Unmarshal(result, &failure) == nil && failure.Error == workspace.TodoConflictMessage
}

func (s *Service) canRetryMove(ctx context.Context, p identity.Principal, card Action, actions []Action) (bool, error) {
	var args ToolArgs
	if json.Unmarshal(card.Payload, &args) != nil || !isTaskMove(card.Kind, args.ChangeAction) {
		return false, nil
	}
	peers := siblingMoves(actions, card.ID, args)
	if len(peers) == 0 {
		return false, nil
	}
	return s.Workspace.CanRetryAssistantMove(ctx, p, taskMove(card.ID, args), peers)
}
