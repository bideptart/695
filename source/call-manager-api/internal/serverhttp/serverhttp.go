package serverhttp

import (
	"net/http"

	"bitbucket.org/mycountrymobile/call-manager-api/internal/rate"
	"go.uber.org/zap"
	"goji.io"
	"goji.io/pat"
)

const (
	requestPath          = "/v1/*"
	NO_ROUTE_DESTINATION = "NO_ROUTE_DESTINATION"
)

type httpHandler struct {
	listenAddr string
	ratedata   rate.API
	logger     *zap.Logger
}

func ListenAndServe(listenAddr string, ratedata rate.API, l *zap.Logger) error {
	return ListenAndServeWithKamailio(listenAddr, ratedata, l)
}

func ListenAndServeWithKamailio(listenAddr string, ratedata rate.API, l *zap.Logger) error {
	root := goji.NewMux()
	h := httpHandler{
		listenAddr: listenAddr,
		ratedata:   ratedata,
		logger:     l,
	}
	h.mux(root)
	return http.ListenAndServe(listenAddr, root)
}

func (h *httpHandler) mux(root *goji.Mux) {
	v := goji.SubMux()
	root.Handle(pat.New(requestPath), v)
	h.logger.Info("registered http handler", zap.String("requestPath", requestPath))
	v.HandleFunc(pat.Post("/rates"), h.ratesHandler)

}
