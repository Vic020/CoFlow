package assistant

import (
	"strings"
	"testing"
)

// One complete response per iteration, including SSE framing, provider parsing,
// the preview callback and final result encoding. No model or network access.
func BenchmarkAssistantStream(b *testing.B) {
	frame := func(delta string) string {
		return `data: {"choices":[{"index":0,"delta":` + delta + " }]}\n\n"
	}
	finish := func(reason string) string {
		return `data: {"choices":[{"index":0,"finish_reason":"` + reason + `"}],"usage":{"total_tokens":9000}}` + "\n\ndata: [DONE]\n\n"
	}
	for _, tc := range []struct{ name, frames string }{
		{"Text4096", strings.Repeat(frame(`{"reasoning_content":"分析"}`), 1024) +
			strings.Repeat(frame(`{"content":"进展更新"}`), 4096) + finish("stop")},
		{"Context2048", frame(`{"tool_calls":[{"index":0,"id":"c","function":{"name":"propose_context","arguments":"{\"knowledge\":{\"kind\":\"document\",\"visibility\":\"team\",\"title\":\"进展\",\"body\":\""}}]}`) +
			strings.Repeat(frame(`{"tool_calls":[{"index":0,"function":{"arguments":"每日进"}}]}`), 2048) +
			frame(`{"tool_calls":[{"index":0,"function":{"arguments":"\"}}"}}]}`) + finish("tool_calls")},
	} {
		b.Run(tc.name, func(b *testing.B) {
			b.ReportAllocs()
			b.SetBytes(int64(len(tc.frames)))
			for b.Loop() {
				if _, err := readProviderStream(strings.NewReader(tc.frames), "chat-completions", "synthetic-preview-key", func(string) {}); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}

func BenchmarkAssistantEvidenceWindow(b *testing.B) {
	group := []message{
		{"role": "assistant", "tool_calls": []message{{"id": "read", "type": "function", "function": message{"name": "read_report", "arguments": "{}"}}}},
		{"role": "tool", "tool_call_id": "read", "content": strings.Repeat("项目进展", 180)},
	}
	b.ReportAllocs()
	for b.Loop() {
		var w evidenceWindow
		for range 48 {
			w.push(group)
		}
		if len(w.Notes) == 0 {
			b.Fatal("no eviction")
		}
	}
}
