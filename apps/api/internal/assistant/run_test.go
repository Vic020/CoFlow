package assistant

import (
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
