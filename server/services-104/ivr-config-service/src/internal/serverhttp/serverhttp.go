package serverhttp

import (
	"fmt"
	"net/http"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/freeswitch/xmlcurl/configuration/callcenter"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/freeswitch/xmlcurl/configuration/ivr"
	"go.uber.org/zap"
	"goji.io"
	"goji.io/pat"
)

const (
	requestPath = "/v1/*"
)

type httpHandler struct {
	listenAddr                 string
	callcenterTemplateFilePath string
	ivrTemplateFilePath        string
	notFoundTemplateFile       string
	callcenter                 callcenter.Callcenter
	ivr                        ivr.Ivr
	logger                     *zap.Logger
}

// ListenAndServe sets up a new http server
func ListenAndServe(listenAddr string, templateFilePath string, callcenter callcenter.Callcenter, ivr ivr.Ivr, logger *zap.Logger) error {
	root := goji.NewMux()
	h := httpHandler{
		listenAddr:                 listenAddr,
		callcenterTemplateFilePath: fmt.Sprintf("%s/callcenter.conf.xml", templateFilePath),
		ivrTemplateFilePath:        fmt.Sprintf("%s/ivr.conf.xml", templateFilePath),
		// Never set before, so every "not found" answer was an HTTP 400 because
		// the template path was empty. FreeSWITCH logs a 400 as an error.
		notFoundTemplateFile: fmt.Sprintf("%s/notfound.xml", templateFilePath),
		callcenter:           callcenter,
		ivr:                  ivr,
		logger:               logger,
	}
	h.logger.Info("listening on addr", zap.String("listenAddr", listenAddr))
	h.mux(root)
	err := http.ListenAndServe(listenAddr, root)
	if err != nil {
		return err
	}
	return nil
}

func (h *httpHandler) mux(root *goji.Mux) {
	v := goji.SubMux()
	root.Handle(pat.New(requestPath), v)
	h.logger.Info("registered http handler", zap.String("requestPath", requestPath))
	v.HandleFunc(pat.Post("/configuration"), h.configurationHandler)
}
