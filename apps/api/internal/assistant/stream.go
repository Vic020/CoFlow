package assistant

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io"
	"net"
	"strings"
	"unicode/utf8"
)

type streamContext struct{}

// Hold a key-length suffix so a credential split across upstream chunks is never emitted.
func redactedStream(key string, emit func(string)) (func(string), func()) {
	if key == "" {
		return emit, func() {}
	}
	buffer := ""
	send := func(final bool) {
		buffer = strings.ReplaceAll(buffer, key, "[redacted]")
		n := len(buffer)
		if !final {
			n -= len(key)
			if n <= 0 {
				return
			}
			for n > 0 && !utf8.RuneStart(buffer[n]) {
				n--
			}
		}
		if n > 0 {
			emit(buffer[:n])
			buffer = buffer[n:]
		}
	}
	return func(s string) { buffer += s; send(false) }, func() { send(true) }
}

type incompleteStream struct{ data []byte }

func (*incompleteStream) Error() string { return outputLimitMessage }

func readProviderStream(r io.Reader, protocol, key string, emit func(string)) ([]byte, error) {
	const maxBytes = 2 << 20
	limited := &io.LimitedReader{R: r, N: maxBytes + 1}
	scanner := bufio.NewScanner(limited)
	scanner.Buffer(make([]byte, 4096), 1<<20)
	var data []byte
	var text, reasoningText strings.Builder
	// Providers interleave fragments for up to eight indexed calls. Assemble
	// each field once, then emit the final calls in index order.
	type streamCall struct{ id, name, arguments strings.Builder }
	var calls [8]*streamCall
	callCount := 0
	finish := ""
	var usage any
	var response map[string]any
	done := false
	send, flush := redactedStream(key, emit)
	process := func(raw []byte) error {
		if bytes.Equal(bytes.TrimSpace(raw), []byte("[DONE]")) {
			done = true
			return nil
		}
		var event map[string]any
		if json.Unmarshal(raw, &event) != nil {
			return invalid("模型流格式无效")
		}
		if protocol == "responses" && event["type"] == "response.incomplete" {
			resp, _ := event["response"].(map[string]any)
			details, _ := resp["incomplete_details"].(map[string]any)
			if details["reason"] == "max_output_tokens" {
				response = resp
				response["status"] = "incomplete"
				done = true
				return nil
			}
		}
		if event["error"] != nil || event["type"] == "error" || event["type"] == "response.failed" || event["type"] == "response.incomplete" {
			return invalid("模型流返回错误或未完成")
		}
		if protocol == "responses" {
			if event["type"] == "response.output_text.delta" {
				send(str(event, "delta"))
			}
			if event["type"] == "response.completed" {
				response, _ = event["response"].(map[string]any)
				done = response != nil
			}
			return nil
		}
		if event["usage"] != nil {
			usage = event["usage"]
		}
		for _, choice := range array(event, "choices") {
			c, _ := choice.(map[string]any)
			if c == nil {
				continue
			}
			if index, ok := c["index"].(float64); ok && index != 0 {
				continue
			}
			if f := str(c, "finish_reason"); f != "" {
				finish = f
			}
			delta, _ := c["delta"].(map[string]any)
			reasoningText.WriteString(str(delta, "reasoning_content"))
			part := str(delta, "content")
			text.WriteString(part)
			send(part)
			for _, v := range array(delta, "tool_calls") {
				x, _ := v.(map[string]any)
				index, _ := x["index"].(float64)
				i := int(index)
				if i < 0 || i >= len(calls) {
					return invalid("模型工具请求过多")
				}
				if calls[i] == nil {
					calls[i] = &streamCall{}
					callCount++
				}
				t := calls[i]
				t.id.WriteString(str(x, "id"))
				f, _ := x["function"].(map[string]any)
				t.name.WriteString(str(f, "name"))
				t.arguments.WriteString(str(f, "arguments"))
				// The provider can send arguments before the complete name.
				// Only a prefix of propose_context can still qualify for 64 KiB.
				name := t.name.String()
				if strings.HasPrefix("propose_context", name) {
					name = "propose_context"
				}
				if t.arguments.Len() > toolArgumentLimit(name) {
					return invalid(toolArgumentsTooLarge)
				}
			}
		}
		return nil
	}
	for scanner.Scan() {
		line := scanner.Bytes()
		if chunk, ok := bytes.CutPrefix(line, []byte("data:")); ok {
			data = append(data, bytes.TrimPrefix(chunk, []byte(" "))...)
			data = append(data, '\n')
		}
		if len(line) == 0 && len(data) != 0 {
			if e := process(data); e != nil {
				return nil, e
			}
			data = data[:0]
			if done {
				break
			}
		}
	}
	if !done && len(data) != 0 {
		if e := process(data); e != nil {
			return nil, e
		}
	}
	if err := scanner.Err(); err != nil {
		if netErr, ok := err.(net.Error); ok && netErr.Timeout() {
			return nil, invalid("等待模型回复超时，请重试同一请求")
		}
		return nil, invalid("模型流已中断，请重试同一请求")
	}
	// Some compatible providers close after a terminal stop frame without
	// the optional sentinel. Only accept clean EOF for finished plain text.
	if limited.N == 0 {
		return nil, invalid("模型回复过长")
	}
	// A missing or incomplete name never earns the higher final limit.
	for _, call := range calls {
		if call != nil && call.arguments.Len() > toolArgumentLimit(call.name.String()) {
			return nil, invalid(toolArgumentsTooLarge)
		}
	}
	if finish == "length" {
		done = true
	}
	if !done && !(protocol != "responses" && finish == "stop" && callCount == 0 && text.Len() != 0) {
		return nil, invalid("模型流已中断，请重试同一请求")
	}
	flush()
	if protocol == "responses" {
		if response["status"] == "incomplete" {
			raw, _ := json.Marshal(response)
			return nil, &incompleteStream{raw}
		}
		return json.Marshal(response)
	}

	if finish == "" || finish == "content_filter" {
		return nil, invalid("模型回复未完成")
	}
	items := make([]any, 0, callCount)
	for _, call := range calls {
		if call != nil {
			items = append(items, map[string]any{
				"id": call.id.String(), "type": "function",
				"function": map[string]any{"name": call.name.String(), "arguments": call.arguments.String()},
			})
		}
	}
	message := map[string]any{"role": "assistant", "content": text.String(), "tool_calls": items}
	if reasoningText.Len() != 0 {
		message["reasoning_content"] = reasoningText.String()
	}
	raw, err := json.Marshal(map[string]any{"usage": usage, "choices": []any{map[string]any{"finish_reason": finish, "message": message}}})
	if finish == "length" {
		return nil, &incompleteStream{raw}
	}
	return raw, err
}
