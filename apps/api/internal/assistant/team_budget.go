package assistant

import (
	"context"
	"errors"
	"log"
	"time"

	"coflow/api/internal/identity"
	"github.com/jackc/pgx/v5"
)

const teamBudgetMessage = "团队 AI 配置本月调用次数已用尽，请切换配置或联系管理员"

// Count attempts, not turns or estimated cost. Multiple tool rounds and each
// retry are separate dispatches. Unreported includes outstanding attempts.
type TeamBudget struct {
	Limit      int       `json:"limit"`
	Used       int64     `json:"used"`
	Tokens     int64     `json:"tokens"`
	Unreported int64     `json:"unreported"`
	ResetsAt   time.Time `json:"resets_at"`
	Revision   int64     `json:"revision"`
	Exhausted  bool      `json:"exhausted"`
}

type BudgetInput struct {
	Limit            *int  `json:"limit"`
	ExpectedRevision int64 `json:"expected_revision"`
}

// The database clock establishes a single boundary across API instances.
// On an idle configuration the first read after rollover already shows zero.
const budgetMonth = `date_trunc('month', statement_timestamp() AT TIME ZONE 'UTC')::date`
const budgetCols = `budget_limit,budget_revision,budget_used,budget_tokens,budget_used-budget_reported,budget_month,` + budgetMonth

func scanBudget(row pgx.Row, columns ...any) (TeamBudget, error) {
	var b TeamBudget
	var current time.Time
	var previous *time.Time
	err := row.Scan(append(columns, &b.Limit, &b.Revision, &b.Used, &b.Tokens, &b.Unreported, &previous, &current)...)
	if err != nil {
		return TeamBudget{}, err
	}
	if previous == nil || !current.Equal(*previous) {
		b.Used, b.Tokens, b.Unreported = 0, 0, 0
	}
	b.ResetsAt = current.UTC().AddDate(0, 1, 0)
	b.Exhausted = b.Limit > 0 && b.Used >= int64(b.Limit)
	return b, nil
}

// A reviewed budget lookup returns only the shared configuration's counters.
// It does not load credentials or call the model to check its availability.
func (s *Service) TeamBudget(ctx context.Context, p identity.Principal, id string) (TeamBudget, error) {
	b, err := scanBudget(s.Pool.QueryRow(ctx, `SELECT `+budgetCols+`
 FROM assistant_configs WHERE id=$1 AND team_id=$2 AND owner_id IS NULL`, id, p.TeamID))
	if errors.Is(err, pgx.ErrNoRows) {
		return TeamBudget{}, &identity.Error{Status: 404, Message: "AI 配置不可用"}
	}
	return b, err
}

func (s *Service) SaveTeamBudget(ctx context.Context, p identity.Principal, id string, in BudgetInput) (TeamBudget, error) {
	if !admin(p) {
		return TeamBudget{}, identity.Denied("只有管理员可管理团队 AI 配置")
	}
	if in.Limit == nil || *in.Limit < 0 || *in.Limit > 1_000_000_000 || in.ExpectedRevision < 1 {
		return TeamBudget{}, invalid("请填写 0 到 1000000000 的整数调用上限和有效预算版本")
	}
	b, err := scanBudget(s.Pool.QueryRow(ctx, `UPDATE assistant_configs SET budget_limit=$3,budget_revision=budget_revision+1
 WHERE id=$1 AND team_id=$2 AND owner_id IS NULL AND budget_revision=$4
 RETURNING `+budgetCols, id, p.TeamID, *in.Limit, in.ExpectedRevision))
	if errors.Is(err, pgx.ErrNoRows) {
		c, e := s.config(ctx, p, id)
		if e != nil {
			return TeamBudget{}, e
		}
		if c.Scope != "team" {
			return TeamBudget{}, &identity.Error{Status: 404, Message: "AI 配置不可用"}
		}
		return TeamBudget{}, conflict()
	}
	return b, err
}

// Reserve in one autocommitted UPDATE before dispatch, even when called from
// an open conversation transaction. Concurrent writers recheck the predicate
// under the row lock. A cancelled or lost response cannot refund a request
// that may already have run. The month guard prevents a delayed previous-month
// statement from resetting a newer counter.
func (s *Service) reserveTeamCall(ctx context.Context, c Config) (time.Time, error) {
	var month time.Time
	// Personal accounts and unsaved connection tests have no team quota.
	if c.Scope != "team" || c.ID == "" {
		return month, nil
	}
	if c.teamID == "" {
		return month, conflict()
	}
	err := s.Pool.QueryRow(ctx, `UPDATE assistant_configs SET
  budget_month=`+budgetMonth+`,
  budget_used=CASE WHEN budget_month=`+budgetMonth+` THEN budget_used+1 ELSE 1 END,
  budget_reported=CASE WHEN budget_month=`+budgetMonth+` THEN budget_reported ELSE 0 END,
  budget_tokens=CASE WHEN budget_month=`+budgetMonth+` THEN budget_tokens ELSE 0 END
 WHERE id=$1 AND team_id=$2 AND owner_id IS NULL AND revision=$3 AND
  (budget_month IS NULL OR budget_month<`+budgetMonth+`
   OR (budget_month=`+budgetMonth+` AND (budget_limit=0 OR budget_used<budget_limit)))
 RETURNING budget_month`, c.ID, c.teamID, c.Revision).Scan(&month)
	if errors.Is(err, pgx.ErrNoRows) {
		var current bool
		if err = s.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM assistant_configs
   WHERE id=$1 AND team_id=$2 AND owner_id IS NULL AND revision=$3)`, c.ID, c.teamID, c.Revision).Scan(&current); err != nil {
			return month, err
		}
		if !current {
			return month, conflict()
		}
		return month, &identity.Error{Status: 429, Message: teamBudgetMessage}
	}
	return month, err
}

// Only aggregate confirmed tokens for the month of dispatch. The durable
// request count stands even when usage is absent or an update fails. Never
// replay the model call to recover optional telemetry.
func (s *Service) recordTeamUsage(ctx context.Context, c Config, month time.Time, tokens int) {
	if month.IsZero() {
		return
	}
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	_, err := s.Pool.Exec(ctx, `UPDATE assistant_configs SET budget_tokens=budget_tokens+$4,budget_reported=budget_reported+1
 WHERE id=$1 AND team_id=$2 AND owner_id IS NULL AND budget_month=$3`, c.ID, c.teamID, month, tokens)
	if err != nil {
		log.Print("team model usage unavailable")
	}
}
