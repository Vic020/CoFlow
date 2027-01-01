package store

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"sync"
	"time"
)

var ErrNotFound = errors.New("record not found")
var ErrForbidden = errors.New("not the author")
var ErrReportConflict = errors.New("report precondition failed")

type Link struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}
type Comment struct {
	ParentID  string     `json:"parent_id,omitempty"`
	DeletedAt *time.Time `json:"deleted_at,omitempty"`
	ID        string     `json:"id"`
	ReportID  string     `json:"report_id"`
	AuthorID  string     `json:"author_id"`
	Body      string     `json:"body"`
	CreatedAt time.Time  `json:"created_at"`
}
type TodoMove struct {
	ID               string `json:"id"`
	ColumnID         string `json:"column_id"`
	ExpectedRevision int    `json:"expected_revision"`
}

// ReportCondition is request-only. It participates in operation replay but
// must not be stored in the report, returned to readers or logged in history.
type ReportCondition struct {
	ExpectedUpdatedAt *time.Time `json:"expected_updated_at,omitempty"`
	CreateOnly        bool       `json:"create_only,omitempty"`
}

func (c ReportCondition) Check(current Report) error {
	if c.CreateOnly && current.ID != "" {
		return ErrReportConflict
	}
	if c.ExpectedUpdatedAt != nil && (current.ID == "" || !current.UpdatedAt.Equal(*c.ExpectedUpdatedAt)) {
		return ErrReportConflict
	}
	return nil
}

type Report struct {
	Condition            ReportCondition `json:"-"`
	TodoIDs              []string        `json:"todo_ids,omitempty"`
	TodoMoves            []TodoMove      `json:"todo_moves,omitempty"`
	OperationID          string          `json:"operation_id,omitempty"`
	DeletedAt            *time.Time      `json:"deleted_at,omitempty"`
	ID                   string          `json:"id"`
	TeamID               string          `json:"team_id"`
	AuthorID             string          `json:"author_id"`
	SourceID             string          `json:"source_id"`
	Title                string          `json:"title"`
	Body                 string          `json:"body"`
	ProjectID            string          `json:"project_id"`
	Domain               string          `json:"domain"`
	Domains              []string        `json:"domains"`
	ProjectName          string          `json:"project_name,omitempty"`
	ClassificationInput  json.RawMessage `json:"classification_input,omitempty"`
	ClassificationLocked bool            `json:"classification_locked"`
	Agent                string          `json:"agent"`
	Model                string          `json:"model"`
	Status               string          `json:"status"`
	Links                []Link          `json:"links"`
	Mentions             []string        `json:"mentions"`
	CreatedAt            time.Time       `json:"created_at"`
	UpdatedAt            time.Time       `json:"updated_at"`
	Comments             []Comment       `json:"comments"`
}
type Member struct {
	AvatarData string `json:"avatar_data,omitempty"`
	ID         string `json:"id"`
	Name       string `json:"name"`
	Role       string `json:"role"`
	Color      string `json:"color"`
}
type Project struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Domains []string `json:"domains"`
	Status  string   `json:"status"`
}

var Members = []Member{{ID: "chen", Name: "陈一", Role: "研发", Color: "mint"}, {ID: "lin", Name: "林悦", Role: "运营", Color: "rose"}, {ID: "zhou", Name: "周可", Role: "视频制作", Color: "blue"}, {ID: "xu", Name: "许然", Role: "产品", Color: "lime"}, {ID: "wang", Name: "王霖", Role: "设计", Color: "violet"}}
var Projects = []Project{{"website", "官网改版", []string{"产品", "研发", "设计"}, "进行中"}, {"launch", "新品发布", []string{"运营", "视频制作", "内容"}, "进行中"}, {"brand", "品牌内容建设", []string{"内容", "运营"}, "规划中"}}
var Domains = []string{"产品", "研发", "设计", "运营", "内容", "视频制作"}

func ID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b[:])
}

type Repository interface {
	List(context.Context, string) ([]Report, error)
	Save(context.Context, Report) (Report, error)
	Get(context.Context, string, string) (Report, error)
	Detail(context.Context, string, string) (Report, error)
	Comment(context.Context, string, Comment) (Comment, error)
}
type Memory struct {
	mu      sync.Mutex
	reports []Report
	path    string
}

func NewMemory(path string) (*Memory, error) {
	m := &Memory{path: path, reports: []Report{}}
	if path != "" {
		b, err := os.ReadFile(path)
		if err == nil {
			if err = json.Unmarshal(b, &m.reports); err != nil {
				return nil, err
			}
			return m, nil
		}
		if !os.IsNotExist(err) {
			return nil, err
		}
	}
	m.reports = Seed(time.Now())
	return m, nil
}
func (m *Memory) persist() error {
	if m.path == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(m.path), 0700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(m.reports, "", "  ")
	if err != nil {
		return err
	}
	tmp := m.path + ".tmp"
	if err = os.WriteFile(tmp, b, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, m.path)
}
func cloneTime(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	v := *t
	return &v
}

// The store owns its snapshots. Strings and time values can be shared, but
// callers may mutate any slice or pointer after either a read or a write.
func clone(r Report) Report {
	r.Condition = ReportCondition{}
	r.DeletedAt = cloneTime(r.DeletedAt)
	r.TodoIDs = slices.Clone(r.TodoIDs)
	r.TodoMoves = slices.Clone(r.TodoMoves)
	r.Domains = slices.Clone(r.Domains)
	r.ClassificationInput = slices.Clone(r.ClassificationInput)
	r.Links = slices.Clone(r.Links)
	r.Mentions = slices.Clone(r.Mentions)
	r.Comments = slices.Clone(r.Comments)
	for i := range r.Comments {
		r.Comments[i].DeletedAt = cloneTime(r.Comments[i].DeletedAt)
	}
	return r
}

func nextReportTime(previous, candidate time.Time) time.Time {
	if !candidate.After(previous) {
		return previous.Add(time.Microsecond)
	}
	return candidate
}

func (m *Memory) List(_ context.Context, team string) ([]Report, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	count := 0
	for i := range m.reports {
		if m.reports[i].TeamID == team {
			count++
		}
	}
	out := make([]Report, 0, count)
	for _, r := range m.reports {
		if r.TeamID == team {
			out = append(out, clone(r))
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt.After(out[j].CreatedAt) })
	return out, nil
}
func (m *Memory) Get(_ context.Context, team, id string) (Report, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, r := range m.reports {
		if r.ID == id && r.TeamID == team {
			return clone(r), nil
		}
	}
	return Report{}, ErrNotFound
}
func (m *Memory) Detail(ctx context.Context, team, id string) (Report, error) {
	return m.Get(ctx, team, id)
}
func (m *Memory) Save(_ context.Context, r Report) (Report, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	condition := r.Condition
	r.Comments = nil
	r = clone(r)
	for i, v := range m.reports {
		if v.TeamID == r.TeamID && v.AuthorID == r.AuthorID && v.SourceID == r.SourceID {
			if err := condition.Check(v); err != nil {
				return Report{}, err
			}
			r.UpdatedAt = nextReportTime(v.UpdatedAt, r.UpdatedAt)
			r.ID = v.ID
			r.CreatedAt = v.CreatedAt
			r.Comments = v.Comments
			m.reports[i] = r
			if err := m.persist(); err != nil {
				m.reports[i] = v
				return Report{}, err
			}
			return clone(r), nil
		}
	}
	if err := condition.Check(Report{}); err != nil {
		return Report{}, err
	}
	r.Comments = []Comment{}
	old := m.reports
	m.reports = append(m.reports, r)
	if err := m.persist(); err != nil {
		m.reports = old
		return Report{}, err
	}
	return clone(r), nil
}
func (m *Memory) Comment(_ context.Context, team string, c Comment) (Comment, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for i, r := range m.reports {
		if r.ID == c.ReportID && r.TeamID == team {
			stored := c
			stored.DeletedAt = cloneTime(c.DeletedAt)
			m.reports[i].Comments = append(r.Comments, stored)
			m.reports[i].UpdatedAt = nextReportTime(r.UpdatedAt, c.CreatedAt)
			if err := m.persist(); err != nil {
				m.reports[i] = r
				return Comment{}, err
			}
			return c, nil
		}
	}
	return Comment{}, ErrNotFound
}
func Seed(now time.Time) []Report {
	loc, _ := time.LoadLocation("Asia/Shanghai")
	n := now.In(loc)
	base := time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, loc)
	rows := []Report{
		{ID: "demo-mobile", AuthorID: "chen", Title: "完成首页移动端适配", Body: "导航与内容布局已适配移动端，预览已更新。等待设计确认后合并。\n\n- 完成导航折叠与筛选面板\n- 调整手机端简报与评论布局\n- 请 @王霖 确认视觉效果", ProjectID: "website", Domain: "研发", Agent: "Codex", Model: "演示来源", Status: "review", Links: []Link{{"Next.js 文档", "https://nextjs.org/docs"}, {"交付示例", "https://github.com/vercel/next.js"}}, Mentions: []string{"wang"}, CreatedAt: base.Add(14*time.Hour + 30*time.Minute)},
		{ID: "demo-growth", AuthorID: "lin", Title: "首轮渠道推广已上线", Body: "完成 3 个渠道的发布，整理了首日数据与下一轮投放建议。", ProjectID: "launch", Domain: "运营", Agent: "Claude Code", Status: "delivered", Links: []Link{{"运营文档示例", "https://www.notion.com"}}, CreatedAt: base.Add(13*time.Hour + 45*time.Minute)},
		{ID: "demo-video", AuthorID: "zhou", Title: "宣传片初剪完成，等待产品镜头", Body: "已完成 60 秒版本初剪，还缺新版产品界面录屏，需要 @陈一 协助提供。\n\n需要录制：注册 → 创建项目 → 上报进展的完整流程。", ProjectID: "launch", Domain: "视频制作", Agent: "Claude Code", Status: "blocked", Links: []Link{{"视频工具示例", "https://www.blackmagicdesign.com/products/davinciresolve"}}, Mentions: []string{"chen"}, CreatedAt: base.Add(11*time.Hour + 20*time.Minute)},
		{ID: "demo-product", AuthorID: "xu", Title: "确认注册流程与首版功能范围", Body: "评审结论与交付标准已整理，研发可按最新文档推进。", ProjectID: "website", Domain: "产品", Agent: "Codex", Status: "progress", Links: []Link{{"设计工具示例", "https://www.figma.com"}}, CreatedAt: base.Add(10*time.Hour + 5*time.Minute)},
		{ID: "demo-design", AuthorID: "wang", Title: "完成官网首页视觉稿 v2", Body: "根据评审意见更新视觉稿，优化了导航层级与首屏信息结构。", ProjectID: "website", Domain: "设计", Agent: "Claude Code", Status: "delivered", Links: []Link{{"视觉稿工具示例", "https://www.figma.com"}}, CreatedAt: base.Add(-6 * time.Hour)},
	}
	for i := range rows {
		r := &rows[i]
		if i < 4 {
			// Keep sample reports earlier than the first real report, even before dawn.
			r.CreatedAt = base.Add(time.Duration(float64(now.Sub(base)) * []float64{0.85, 0.65, 0.45, 0.25}[i]))
		}
		r.TeamID = "demo"
		r.SourceID = r.ID
		r.UpdatedAt = r.CreatedAt
		r.Comments = []Comment{}
		if r.Mentions == nil {
			r.Mentions = []string{}
		}
	}
	rows[2].Comments = []Comment{{ID: "demo-comment", ReportID: "demo-video", AuthorID: "chen", Body: "收到，移动端确认后补录产品演示。", CreatedAt: rows[2].CreatedAt.Add(30 * time.Minute)}}
	return rows
}
