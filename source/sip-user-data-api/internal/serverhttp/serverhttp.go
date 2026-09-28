package serverhttp

import (
	"encoding/json"
	"net/http"

	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/sipuserdata"
	"go.uber.org/zap"
	"goji.io"
	"goji.io/pat"
)

const (
	requestPath = "/v1/*"
)

type httpHandler struct {
	listenAddr           string
	tenantDatabasePrefix string
	sipuserdata          sipuserdata.API
	logger               *zap.Logger
}

func (h *httpHandler) mux(root *goji.Mux) {
	v := goji.SubMux()
	root.Handle(pat.New(requestPath), v)
	h.logger.Info("registered http handler", zap.String("requestPath", requestPath))
	v.HandleFunc(pat.Get("/user/lookup"), h.userLookup)
}

func ListenAndServe(listenAddr string, tenantDatabasePrefix string, sipuserdata sipuserdata.API, l *zap.Logger) error {
	root := goji.NewMux()
	h := httpHandler{
		listenAddr:           listenAddr,
		sipuserdata:          sipuserdata,
		logger:               l,
		tenantDatabasePrefix: tenantDatabasePrefix,
	}
	h.mux(root)
	return http.ListenAndServe(listenAddr, root)
}

func (h httpHandler) userLookup(w http.ResponseWriter, r *http.Request) {
	sipCallID := r.FormValue("sip_call_id")
	username := r.FormValue("username")
	domain := r.FormValue("domain")
	if username == "" || domain == "" {
		h.logger.Info("invalid request", zap.String("sip call id", sipCallID), zap.String("username", username), zap.String("domain", domain))
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	n, ok := h.sipuserdata.SIPUserLookup(username, domain)
	if !ok {
		w.WriteHeader(http.StatusNotFound)
		return
	}
	h.logger.Debug("user found", zap.String("username", n.Username), zap.String("domain", n.Domain))
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(n)
}
