package assistant

import (
	"coflow/api/internal/identity"
	"context"
	"errors"
	"strings"
	"testing"
)

func TestStreamTruncationRecognizedBeforeSentinel(t *testing.T) {
	for protocol, data := range map[string]string{
		"responses":        `{"type":"response.incomplete","response":{"incomplete_details":{"reason":"max_output_tokens"}}}`,
		"chat-completions": `{"choices":[{"finish_reason":"length","delta":{"content":"partial"}}]}`,
	} {
		out, err := readProviderStream(strings.NewReader("data: "+data+"\n\n"), protocol, "", func(string) {})
		if err == nil || err.Error() != outputLimitMessage || out != nil {
			t.Fatalf("%s: incomplete generation was not identified: %v", protocol, err)
		}
	}
}

func TestSourceWindowAccountsForEncodedSize(t *testing.T) {
	rows := []string{strings.Repeat("汉", 12000), strings.Repeat("a", 29000), "ok"}
	a, b := sourceWindow(0, rows)
	c, d := sourceWindow(b, rows)
	if a != 0 || b != 1 || c != 1 || d != 3 {
		t.Fatal("incorrect page boundaries", a, b, c, d)
	}
}

func TestRunDiagnosticCategories(t *testing.T) {
	for err, want := range map[error]string{
		errors.New("模型服务返回 HTTP 429，private"): "http_429",
		errors.New("模型工具参数无效"):                "invalid_response",
		errors.New(invalidToolCallID):         "tool_call_id_invalid",
		errors.New(toolArgumentsTooLarge):     "tool_arguments_too_large",
		errors.New("模型工具请求过多，请缩小范围"):          "invalid_response",
		errors.New("模型回复过长"):                  "output_length",
		errors.New(resultLimitMessage):        "result_too_large",
		errors.New("模型域名不可达"):                 "network",
		errors.New("private"):                 "unknown",
		context.DeadlineExceeded:              "timeout",
	} {
		if got := runFailure(context.Background(), err, nil).Code; got != want {
			t.Errorf("got %s, want %s", got, want)
		}
	}
	for status, want := range map[int]string{400: "invalid_input", 403: "forbidden", 404: "not_found", 409: "conflict", 429: "rate_limit", 500: "unknown"} {
		if got := toolErrorCode(&identity.Error{Status: status, Message: "private"}); got != want {
			t.Errorf("got %s, want %s", got, want)
		}
	}
}
