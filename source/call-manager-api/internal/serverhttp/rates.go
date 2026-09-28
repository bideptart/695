package serverhttp

import (
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"time"

	"go.uber.org/zap"
)

type ratesForm map[string][]string

type ratesRequest struct {
	companyUuid string
	planUuid    string
	number      string
	didNumber   string
	domain      string
	context     string
	form        ratesForm
	timestamp   time.Time
}

func (d ratesRequest) get(key string) string {
	if vs := (d).form[key]; len(vs) > 0 {
		return vs[0]
	}
	return ""
}

func newratesRequest(r *http.Request) ratesRequest {
	r.ParseForm()
	rate := ratesRequest{}
	f := ratesForm(r.PostForm)
	rate.form = f
	rate.timestamp = time.Now()
	rate.companyUuid = rate.get("companyUuid")
	rate.planUuid = rate.get("planUuid")
	rate.number = rate.get("number")
	rate.didNumber = rate.get("didNumber")
	rate.domain = rate.get("domain")
	rate.context = rate.get("context")
	return rate
}

func (h httpHandler) ratesHandler(w http.ResponseWriter, r *http.Request) {
	// ctx := r.Context()

	rate := newratesRequest(r)
	rate.number = regexp.MustCompile(`[^0-9]`).ReplaceAllString(rate.number, "")
	h.logger.Info("number lookup", zap.String("", rate.number))
	p, ok := h.ratedata.CallRouteAndRate(rate.context, rate.number, rate.planUuid, rate.companyUuid)
	fmt.Printf("p: %v\n", p)
	b, err := json.Marshal(p)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		return
	}
	if !ok {
		w.WriteHeader(http.StatusNotAcceptable)
	}
	w.Write(b)
}
