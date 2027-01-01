package store

import (
	"coflow/api/internal/db"
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Postgres struct {
	pool *pgxpool.Pool
	q    *db.Queries
}

func NewPostgres(ctx context.Context, url string) (*Postgres, error) {
	p, err := pgxpool.New(ctx, url)
	if err != nil {
		return nil, err
	}
	if err = p.Ping(ctx); err != nil {
		p.Close()
		return nil, err
	}
	return &Postgres{p, db.New(p)}, nil
}
func (p *Postgres) Pool() *pgxpool.Pool { return p.pool }
func (p *Postgres) Close()              { p.pool.Close() }
func FromDB(v db.Report) Report {
	r := Report{ID: v.ID, TeamID: v.TeamID, AuthorID: v.AuthorID, SourceID: v.SourceID, Title: v.Title, Body: v.Body, ProjectID: v.ProjectID, Domain: v.Domain, Agent: v.Agent, Model: v.Model, Status: v.Status, CreatedAt: v.CreatedAt.Time, UpdatedAt: v.UpdatedAt.Time, Links: []Link{}, Mentions: []string{}, Comments: []Comment{}, Domains: v.Domains, ClassificationInput: v.ClassificationInput, ClassificationLocked: v.ClassificationLocked}
	if v.DeletedAt.Valid {
		r.DeletedAt = &v.DeletedAt.Time
	}
	// Empty arrays already match the initialized slices. JSON null must
	// still decode to nil, as before.
	if string(v.Links) != "[]" {
		_ = json.Unmarshal(v.Links, &r.Links)
	}
	if string(v.Mentions) != "[]" {
		_ = json.Unmarshal(v.Mentions, &r.Mentions)
	}
	return r
}
func (p *Postgres) List(ctx context.Context, team string) ([]Report, error) {
	rows, err := p.q.ListReports(ctx, team)
	if err != nil {
		return nil, err
	}
	cs, err := p.q.ListComments(ctx, team)
	if err != nil {
		return nil, err
	}
	return assembleReports(rows, cs), nil
}

// Report IDs are primary keys. Index only rows visible in the first query;
// a report added before the second query may already have comments.
func assembleReports(rows []db.Report, cs []db.Comment) []Report {
	out := make([]Report, len(rows))
	for i := range rows {
		out[i] = FromDB(rows[i])
	}
	if len(cs) == 0 || len(out) == 0 {
		return out
	}
	byID := make(map[string]int, len(rows))
	for i := range out {
		byID[out[i].ID] = i
	}
	counts := make([]int, len(out))
	for i := range cs {
		if row, ok := byID[cs[i].ReportID]; ok {
			counts[row]++
		}
	}
	for i, n := range counts {
		if n > 0 {
			out[i].Comments = make([]Comment, 0, n)
		}
	}
	// Preserve the database order, including ties and nested replies.
	for i := range cs {
		c := &cs[i]
		if row, ok := byID[c.ReportID]; ok {
			out[row].Comments = append(out[row].Comments, Comment{ParentID: c.ParentID, ID: c.ID, ReportID: c.ReportID, AuthorID: c.AuthorID, Body: c.Body, CreatedAt: c.CreatedAt.Time})
		}
	}
	return out
}

// Detail reads the visible report and its discussion in one statement so
// comments cannot come from a different snapshot than the edit precondition.
// Internal callers that do not need the discussion keep using Get.
func (p *Postgres) Detail(ctx context.Context, team, id string) (Report, error) {
	row, err := p.q.GetReportDetail(ctx, db.GetReportDetailParams{ID: id, TeamID: team})
	if errors.Is(err, pgx.ErrNoRows) {
		return Report{}, ErrNotFound
	}
	if err != nil {
		return Report{}, err
	}
	r := FromDB(row.Report)
	if err = json.Unmarshal(row.Discussion, &r.Comments); err != nil {
		return Report{}, err
	}
	// json_agg uses the database session zone. Match pgx's binary timestamptz
	// decoding in List even when the application host uses another zone.
	for i := range r.Comments {
		r.Comments[i].CreatedAt = r.Comments[i].CreatedAt.Local()
	}
	return r, nil
}

func (p *Postgres) Get(ctx context.Context, team, id string) (Report, error) {
	r, err := p.q.GetReport(ctx, db.GetReportParams{ID: id, TeamID: team})
	if errors.Is(err, pgx.ErrNoRows) {
		return Report{}, ErrNotFound
	}
	if err != nil {
		return Report{}, err
	}
	return FromDB(r), nil
}
func (p *Postgres) Save(ctx context.Context, r Report) (Report, error) { return SaveWith(ctx, p.q, r) }
func SaveWith(ctx context.Context, q *db.Queries, r Report) (Report, error) {
	links, _ := json.Marshal(r.Links)
	mentions, _ := json.Marshal(r.Mentions)
	if r.Domains == nil {
		r.Domains = []string{}
		if r.Domain != "" {
			r.Domains = []string{r.Domain}
		}
	}
	if len(r.ClassificationInput) == 0 {
		r.ClassificationInput = []byte(`{}`)
	}
	var expected pgtype.Timestamptz
	if t := r.Condition.ExpectedUpdatedAt; t != nil {
		expected = pgtype.Timestamptz{Time: *t, Valid: true}
	}
	v, err := q.UpsertReport(ctx, db.UpsertReportParams{
		ID: r.ID, TeamID: r.TeamID, AuthorID: r.AuthorID, SourceID: r.SourceID,
		Title: r.Title, Body: r.Body, Domains: r.Domains,
		ClassificationInput: r.ClassificationInput, ClassificationLocked: r.ClassificationLocked,
		ProjectID: r.ProjectID, Domain: r.Domain, Agent: r.Agent, Model: r.Model, Status: r.Status, Links: links, Mentions: mentions,
		CreatedAt: pgtype.Timestamptz{Time: r.CreatedAt, Valid: true}, UpdatedAt: pgtype.Timestamptz{Time: r.UpdatedAt, Valid: true},
		ExpectedUpdatedAt: expected, CreateOnly: r.Condition.CreateOnly,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return Report{}, ErrReportConflict
	}
	if err != nil {
		return Report{}, err
	}
	return FromDB(v), nil
}
func (p *Postgres) Comment(ctx context.Context, team string, c Comment) (Comment, error) {
	if _, err := p.Get(ctx, team, c.ReportID); err != nil {
		return Comment{}, err
	}
	err := p.q.CreateComment(ctx, db.CreateCommentParams{ID: c.ID, ReportID: c.ReportID, AuthorID: c.AuthorID, Body: c.Body, CreatedAt: pgtype.Timestamptz{Time: c.CreatedAt, Valid: true}})
	return c, err
}
