package assistant

import (
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"slices"
	"strings"
	"testing"
	"testing/iotest"
	"unicode/utf8"
)

// Exercise both SSE framing and provider-level deltas. Transport fragmentation
// (OneByteReader) may split UTF-8, but each JSON string delta is a whole string.
func writeTestFrame(b *strings.Builder, event message, multiline bool) {
	if !multiline {
		b.WriteString("data:" + string(mustJSON(event)) + "\n\n")
		return
	}
	raw, _ := json.MarshalIndent(event, "", " ")
	b.WriteString(": heartbeat\r\ndata: " + strings.ReplaceAll(string(raw), "\n", "\r\ndata: ") + "\r\n\r\n")
}

// Any partition of these mixed scripts, escapes and split placeholder keys
// must yield the same visible preview, independent of protocol and wire format.
func TestPropertyStreamPreview(t *testing.T) {
	const key = "synthetic-key-for-preview"
	const text = "📆 进展\n" + key + " \"done\"\\e\u0301\r\ndata: [DONE] " + key + key + " 完"
	r := rand.New(rand.NewPCG(3, 12))
	for i := range 32 {
		for _, protocol := range []string{"chat-completions", "responses"} {
			var stream, shown strings.Builder
			for rest := []rune(text); len(rest) > 0; {
				n := min(len(rest), 1+r.IntN(18))
				part := string(rest[:n])
				rest = rest[n:]
				frame := message{"type": "response.output_text.delta", "delta": part}
				if protocol == "chat-completions" {
					frame = message{"choices": []message{
						{"index": 1, "delta": message{"content": "ignored"}},
						{"index": 0, "delta": message{"content": part, "reasoning_content": "hidden"}},
					}}
				}
				writeTestFrame(&stream, frame, r.IntN(2) == 0)
			}
			if protocol == "responses" {
				writeTestFrame(&stream, message{"type": "response.completed", "response": message{"status": "completed"}}, true)
			} else {
				writeTestFrame(&stream, message{"choices": []message{{"finish_reason": "stop"}}}, false)
				if i%2 == 0 {
					stream.WriteString("data: [DONE]\n\n")
				}
			}
			body, err := readProviderStream(iotest.OneByteReader(strings.NewReader(stream.String())), protocol, key, func(s string) {
				if !utf8.ValidString(s) {
					t.Fatalf("%s trial %d split a rune", protocol, i)
				}
				shown.WriteString(s)
			})
			if err != nil || !json.Valid(body) || shown.String() != strings.ReplaceAll(text, key, "[redacted]") {
				t.Fatalf("%s trial %d: preview or terminal frame changed, err=%v", protocol, i, err)
			}
		}
	}
}

// Sparse, interleaved tool IDs 0..7. The reconstructed calls must be ordered
// by index, with every fragment exactly once. No tool payload enters preview.
func TestPropertyInterleavedStreamCalls(t *testing.T) {
	r := rand.New(rand.NewPCG(11, 92))
	for trial := range 48 {
		indexes := r.Perm(8)[:1+r.IntN(8)]
		var stream strings.Builder
		for part := range 3 {
			r.Shuffle(len(indexes), func(i, j int) { indexes[i], indexes[j] = indexes[j], indexes[i] })
			for _, index := range indexes {
				id := fmt.Sprint(index)
				call := message{"index": index, "id": []string{"call", "-", id}[part], "function": message{
					"name":      []string{"find_", "todo", "s"}[part],
					"arguments": []string{"{\"q\":\"", "进展" + id, "\"}"}[part],
				}}
				writeTestFrame(&stream, message{"choices": []message{{"delta": message{"tool_calls": []message{call}}}}}, r.IntN(3) == 0)
			}
		}
		deltas := stream.String()
		finish := func(reason string) string {
			return "data: " + string(mustJSON(message{"choices": []message{{"finish_reason": reason}}})) + "\n\n"
		}
		parse := func(s string) ([]byte, error) {
			return readProviderStream(strings.NewReader(s), "chat-completions", "", func(s string) {
				if s != "" {
					t.Fatalf("tool fragment in preview at trial %d", trial)
				}
			})
		}
		for _, suffix := range []string{"", finish("stop"), finish("tool_calls"), finish("length")} {
			if body, err := parse(deltas + suffix); err == nil || body != nil {
				t.Fatalf("trial %d accepted unfinished tool calls", trial)
			}
		}
		body, err := parse(deltas + finish("tool_calls") + "data: [DONE]")
		var out struct {
			Choices []struct {
				Message struct {
					Calls []message `json:"tool_calls"`
				}
			}
		}
		if err != nil || json.Unmarshal(body, &out) != nil || len(out.Choices) != 1 {
			t.Fatalf("trial %d result: %v", trial, err)
		}
		slices.Sort(indexes)
		var want []message
		for _, index := range indexes {
			id := fmt.Sprint(index)
			want = append(want, message{"id": "call-" + id, "type": "function", "function": message{
				"name": "find_todos", "arguments": "{\"q\":\"进展" + id + "\"}",
			}})
		}
		if string(mustJSON(out.Choices[0].Message.Calls)) != string(mustJSON(want)) {
			t.Fatalf("trial %d lost, reordered or mixed arguments", trial)
		}
	}
}

// Both tool-size policies count decoded UTF-8 bytes across all frames,
// independently of the provider's split point and JSON escaping.
func TestPropertyStreamArgumentLimits(t *testing.T) {
	for _, tc := range []struct {
		name  string
		limit int
	}{{"find_todos", 20000}, {"propose_context", 64 << 10}, {"propose_", 20000}, {"propose_context_extra", 20000}} {
		for _, n := range []int{tc.limit - 1, tc.limit, tc.limit + 1} {
			rest := n - len(`{"q":""}`)
			args := `{"q":"` + strings.Repeat("汉", rest/3) + strings.Repeat("a", rest%3) + `"}`
			// The name can arrive after the arguments or stop at a prefix.
			splits := [][2]int{{1, len(tc.name)}, {6, len(tc.name)}, {len(args) - 1, len(tc.name)}}
			for i := range len(tc.name) {
				splits = append(splits, [2]int{len(args), i})
			}
			for _, split := range splits {
				var stream strings.Builder
				names := []string{tc.name[:split[1]], tc.name[split[1]:]}
				for i, part := range []string{args[:split[0]], args[split[0]:]} {
					fn := message{"arguments": part}
					if names[i] != "" {
						fn["name"] = names[i]
					}
					delta := message{"tool_calls": []message{{"index": 0, "function": fn}}}
					writeTestFrame(&stream, message{"choices": []message{{"delta": delta}}}, false)
				}
				writeTestFrame(&stream, message{"choices": []message{{"finish_reason": "tool_calls"}}}, false)
				stream.WriteString("data: [DONE]\n\n")
				body, err := readProviderStream(strings.NewReader(stream.String()), "chat-completions", "", func(string) {})
				if n <= tc.limit {
					if err != nil || body == nil {
						t.Fatalf("%s rejected %d bytes split at %v: %v", tc.name, n, split, err)
					}
				} else if err == nil || err.Error() != toolArgumentsTooLarge || body != nil {
					t.Fatalf("%s accepted oversized arguments or lost reason: %v", tc.name, err)
				}
			}
		}
	}
}
