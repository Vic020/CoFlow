package assistant

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"github.com/jackc/pgx/v5"
)

type WebConfig struct {
	ID              string     `json:"id"`
	Name            string     `json:"name"`
	Scope           string     `json:"scope"`
	Provider        string     `json:"provider"`
	Revision        int        `json:"revision"`
	Default         bool       `json:"is_default"`
	VerifiedAt      *time.Time `json:"verified_at"`
	Editable        bool       `json:"editable"`
	ModelConfigID   string     `json:"model_config_id,omitempty"`
	modelVerifiedAt *time.Time
	secret          []byte
	owner           *string
	team            *string
}
type WebConfigInput struct {
	WebConfig
	APIKey            string `json:"api_key"`
	ExpectedRevision  int    `json:"expected_revision"`
	VerificationToken string `json:"verification_token"`
}

// A model rename preserves its verification. Rotation, revocation and deletion
// invalidate the linked verification without removing the user's web settings.
const webVerifiedSQL = `CASE WHEN model_config_id IS NULL OR EXISTS (
 SELECT 1 FROM assistant_configs src
 WHERE src.id=assistant_web_configs.model_config_id AND src.provider='deepseek'
 AND src.team_id IS NOT DISTINCT FROM assistant_web_configs.team_id
 AND src.owner_id IS NOT DISTINCT FROM assistant_web_configs.owner_id
 AND src.verified_at=assistant_web_configs.model_verified_at
) THEN verified_at END`
const webConfigCols = `id,name,provider,revision,is_default,` + webVerifiedSQL + `,secret,team_id,owner_id,COALESCE(model_config_id,''),model_verified_at`

func scanWebConfig(row pgx.Row, p identity.Principal) (WebConfig, error) {
	var c WebConfig
	e := row.Scan(&c.ID, &c.Name, &c.Provider, &c.Revision, &c.Default, &c.VerifiedAt, &c.secret, &c.team, &c.owner, &c.ModelConfigID, &c.modelVerifiedAt)
	c.Scope = "team"
	if c.owner != nil {
		c.Scope = "personal"
	}
	c.Editable = c.owner != nil || admin(p)
	return c, e
}
func (s *Service) WebConfigs(ctx context.Context, p identity.Principal) ([]WebConfig, error) {
	rows, e := s.Pool.Query(ctx, `SELECT `+webConfigCols+` FROM assistant_web_configs WHERE (team_id=$1 AND owner_id IS NULL) OR (team_id IS NULL AND owner_id=$2) ORDER BY is_default DESC,created_at,id`, p.TeamID, p.UserID)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []WebConfig{}
	for rows.Next() {
		c, e := scanWebConfig(rows, p)
		if e != nil {
			return nil, e
		}
		out = append(out, c)
	}
	return out, rows.Err()
}
func (s *Service) webConfig(ctx context.Context, p identity.Principal, id string) (WebConfig, error) {
	c, e := scanWebConfig(s.Pool.QueryRow(ctx, `SELECT `+webConfigCols+` FROM assistant_web_configs WHERE id=$1 AND ((team_id=$2 AND owner_id IS NULL) OR (team_id IS NULL AND owner_id=$3))`, id, p.TeamID, p.UserID), p)
	if errors.Is(e, pgx.ErrNoRows) {
		return c, &identity.Error{Status: 404, Message: "联网配置不可用"}
	}
	return c, e
}
func (s *Service) webModel(ctx context.Context, p identity.Principal, scope, id string) (Config, error) {
	model, err := s.config(ctx, p, id)
	if err != nil {
		return Config{}, err
	}
	// A custom gateway key must never be sent to the public DeepSeek endpoint.
	base := strings.TrimSuffix(model.BaseURL, "/")
	if model.Scope != scope || model.Provider != "deepseek" || model.VerifiedAt == nil ||
		(base != "https://api.deepseek.com" && base != "https://api.deepseek.com/v1") {
		return Config{}, invalid("请选择同一范围内已验证的 DeepSeek 官方配置")
	}
	return model, nil
}

func (s *Service) webKey(ctx context.Context, c WebConfig, p identity.Principal) (string, error) {
	if c.ModelConfigID != "" {
		model, err := s.webModel(ctx, p, c.Scope, c.ModelConfigID)
		if err != nil {
			return "", err
		}
		if c.modelVerifiedAt == nil || !model.VerifiedAt.Equal(*c.modelVerifiedAt) {
			return "", invalid("请先验证联网配置")
		}
		return s.open(model, p.TeamID)
	}
	team := p.TeamID
	if c.owner != nil {
		team = ""
	}
	return s.open(Config{ID: "web:" + c.ID, secret: c.secret, owner: c.owner, keyTeam: &team}, p.TeamID)
}
func webProofInput(in WebConfigInput) ConfigInput {
	model := "search-fetch"
	if in.ModelConfigID != "" {
		model += ":" + in.ModelConfigID + ":" + in.modelVerifiedAt.UTC().Format(time.RFC3339Nano)
	}
	return ConfigInput{Config: Config{Scope: in.Scope, Provider: in.Provider, Protocol: "web-tools", BaseURL: webBase(in.Provider), Model: model}, ExpectedRevision: in.ExpectedRevision}
}
func (s *Service) prepareWebConfig(ctx context.Context, p identity.Principal, id string, in WebConfigInput) (WebConfigInput, WebConfig, string, error) {
	old := WebConfig{}
	if p.Kind != "session" {
		return in, old, "", identity.Denied("仅网页登录可管理 AI 配置")
	}
	if in.Scope != "personal" && in.Scope != "team" {
		return in, old, "", invalid("请选择配置来源")
	}
	if in.Scope == "team" && !admin(p) {
		return in, old, "", identity.Denied("只有管理员可管理团队 AI 配置")
	}
	if _, e := s.aead(); e != nil {
		return in, old, "", e
	}
	in.Name = strings.TrimSpace(in.Name)
	if webBase(in.Provider) == "" {
		return in, old, "", invalid("请选择联网服务商")
	}
	if len(in.Name) > 100 {
		return in, old, "", invalid("联网配置名称过长")
	}
	if id != "" {
		var e error
		old, e = s.webConfig(ctx, p, id)
		if e != nil {
			return in, old, "", e
		}
		if !old.Editable || old.Scope != in.Scope {
			return in, old, "", identity.Denied("无权编辑此 AI 配置")
		}
		if old.Revision != in.ExpectedRevision {
			return in, old, "", conflict()
		}
	}
	key := strings.TrimSpace(in.APIKey)
	if in.ModelConfigID != "" {
		if in.Provider != "deepseek" || key != "" {
			return in, old, "", invalid("请选择一种密钥来源")
		}
		model, err := s.webModel(ctx, p, in.Scope, in.ModelConfigID)
		if err != nil {
			return in, old, "", err
		}
		in.modelVerifiedAt = model.VerifiedAt
		if in.Name == "" {
			in.Name = model.Name
		}
		key, err = s.open(model, p.TeamID)
		if err != nil {
			return in, old, "", err
		}
	} else if key == "" && old.ID != "" && old.ModelConfigID == "" {
		if old.Provider != in.Provider {
			return in, old, "", invalid("服务商已更改，请重新填写 API Key")
		}
		var e error
		key, e = s.webKey(ctx, old, p)
		if e != nil {
			return in, old, "", e
		}
	}
	if key == "" || len(key) > 4096 || strings.ContainsAny(key, "\r\n") {
		return in, old, "", invalid("请填写有效的 API Key")
	}
	if in.Name == "" {
		in.Name = map[string]string{"deepseek": "DeepSeek", "tavily": "Tavily", "exa": "Exa", "firecrawl": "Firecrawl"}[in.Provider]
	}
	return in, old, key, nil
}
func (s *Service) VerifyWebConfig(ctx context.Context, p identity.Principal, in WebConfigInput) (ConfigVerification, error) {
	in, _, key, e := s.prepareWebConfig(ctx, p, in.ID, in)
	if e != nil {
		return ConfigVerification{}, e
	}
	leave, e := s.enter()
	if e != nil {
		return ConfigVerification{}, e
	}
	defer leave()
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	w := newWebSession("https://example.com/")
	w.provider = in.Provider
	if _, e = s.webTool(ctx, w, "web_search", `{"query":"CoFlow documentation"}`, key); e != nil {
		return ConfigVerification{}, e
	}
	if _, e = s.webTool(ctx, w, "web_fetch", `{"url":"https://example.com/"}`, key); e != nil {
		return ConfigVerification{}, e
	}
	expiry := time.Now().Add(10 * time.Minute).Truncate(time.Second)
	value := strconv.FormatInt(expiry.Unix(), 10) + "." + verificationFingerprint(p, "web:"+in.ID, webProofInput(in), key)
	return ConfigVerification{VerificationToken: value + "." + s.signVerification(value), ExpiresAt: expiry}, nil
}
func (s *Service) SaveWebConfig(ctx context.Context, p identity.Principal, id string, in WebConfigInput) (WebConfig, error) {
	in, old, key, e := s.prepareWebConfig(ctx, p, id, in)
	if e != nil {
		return old, e
	}
	verified := old.VerifiedAt
	if in.VerificationToken != "" {
		if !s.validVerification(p, "web:"+id, webProofInput(in), key, in.VerificationToken, time.Now()) {
			return old, invalid("验证已失效，请重新验证后保存")
		}
		now := time.Now()
		verified = &now
	} else {
		previous := ""
		if old.ID != "" {
			previous, e = s.webKey(ctx, old, p)
			if e != nil {
				return old, e
			}
		}
		if old.ID == "" || old.Provider != in.Provider || old.ModelConfigID != in.ModelConfigID || previous != key || verified == nil {
			return old, invalid("请先验证联网配置")
		}
	}
	if id == "" {
		id = store.ID()
	}
	var team, owner any
	keyTeam := p.TeamID
	who := ""
	lock := "team:" + p.TeamID
	if in.Scope == "personal" {
		owner = p.UserID
		who = p.UserID
		keyTeam = ""
		lock = "account:" + p.UserID
	} else {
		team = p.TeamID
	}
	var secret []byte
	if in.ModelConfigID == "" {
		secret, e = s.seal("web:"+id, keyTeam, who, key)
		if e != nil {
			return old, e
		}
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return old, e
	}
	defer tx.Rollback(ctx)
	if _, e = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, "web-config:"+lock); e != nil {
		return old, e
	}
	if in.ModelConfigID != "" {
		var sourceID string
		e = tx.QueryRow(ctx, `SELECT id FROM assistant_configs WHERE id=$1 AND verified_at=$2 FOR SHARE`, in.ModelConfigID, in.modelVerifiedAt).Scan(&sourceID)
		if errors.Is(e, pgx.ErrNoRows) {
			return old, conflict()
		}
		if e != nil {
			return old, e
		}
	}
	if in.Default {
		if _, e = tx.Exec(ctx, `UPDATE assistant_web_configs SET is_default=false WHERE team_id IS NOT DISTINCT FROM $1::text AND owner_id IS NOT DISTINCT FROM $2::text`, team, owner); e != nil {
			return old, e
		}
	}
	if old.ID == "" {
		_, e = tx.Exec(ctx, `INSERT INTO assistant_web_configs(id,team_id,owner_id,name,provider,secret,is_default,verified_at,model_config_id,model_verified_at)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8,NULLIF($9,''),$10)`, id, team, owner, in.Name, in.Provider, secret, in.Default, verified, in.ModelConfigID, in.modelVerifiedAt)
	} else {
		tag, err := tx.Exec(ctx, `UPDATE assistant_web_configs SET name=$1,provider=$2,secret=$3,is_default=$4,verified_at=$5,
			model_config_id=NULLIF($8,''),model_verified_at=$9,revision=revision+1,updated_at=now() WHERE id=$6 AND revision=$7`, in.Name, in.Provider, secret, in.Default, verified, id, in.ExpectedRevision, in.ModelConfigID, in.modelVerifiedAt)
		e = err
		if e == nil && tag.RowsAffected() != 1 {
			return old, conflict()
		}
	}
	if e != nil {
		return old, e
	}
	if e = tx.Commit(ctx); e != nil {
		return old, e
	}
	return s.webConfig(ctx, p, id)
}
func (s *Service) DeleteWebConfig(ctx context.Context, p identity.Principal, id string, revision int) error {
	c, e := s.webConfig(ctx, p, id)
	if e != nil {
		return e
	}
	if !c.Editable {
		return identity.Denied("无权编辑此 AI 配置")
	}
	tag, e := s.Pool.Exec(ctx, `DELETE FROM assistant_web_configs WHERE id=$1 AND revision=$2 AND ((team_id=$3 AND owner_id IS NULL) OR (team_id IS NULL AND owner_id=$4))`, id, revision, p.TeamID, p.UserID)
	if e == nil && tag.RowsAffected() != 1 {
		return conflict()
	}
	return e
}
