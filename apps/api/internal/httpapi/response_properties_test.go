package httpapi

import (
	"coflow/api/internal/identity"
	"coflow/api/internal/store"
	"fmt"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

// Compare the shared response path against the old terminal branches, including
// partial results returned alongside errors. Error bodies must never include them.
func TestResponseMatchesTerminalBranches(t *testing.T) {
	for _, status := range []int{200, 201, 202} {
		for _, body := range []any{nil, []string{}, gin.H{"items": []string{"synthetic-result"}}, store.Report{Title: "synthetic-result"}} {
			for _, err := range []error{nil, store.ErrReportConflict, store.ErrForbidden, store.ErrNotFound, fmt.Errorf("wrapped: %w", &identity.Error{Status: 422, Message: "validation"})} {
				want, got := httptest.NewRecorder(), httptest.NewRecorder()
				legacy, _ := gin.CreateTestContext(want)
				current, _ := gin.CreateTestContext(got)
				if err != nil {
					fail(legacy, err)
				} else {
					legacy.JSON(status, body)
				}
				respond(current, status, body, err)
				if want.Code != got.Code || want.Body.String() != got.Body.String() || want.Header().Get("Content-Type") != got.Header().Get("Content-Type") {
					t.Fatalf("status=%d error=%v body=%T", status, err, body)
				}
			}
		}
	}
}
