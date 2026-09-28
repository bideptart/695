package serverhttp

import (
	"fmt"
	"net/http"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/freeswitch/xmlcurl/dialplan"
	"go.uber.org/zap"
	"goji.io"
	"goji.io/pat"
)

const (
	requestPath = "/v1/*"
)

type httpHandler struct {
	listenAddr                       string
	directoryTemplateFilePath        string
	dialplanInternalTemplateFilePath string
	groupdirectoryTemplateFilePath   string
	dialplanTemplateFilePath         string
	notFoundTemplateFile             string
	dialplan                         dialplan.Dialplan
	logger                           *zap.Logger
}

// ListenAndServe sets up a new http server
func ListenAndServe(listenAddr string, templateFilePath string, dialplan dialplan.Dialplan, logger *zap.Logger) error {
	root := goji.NewMux()
	h := httpHandler{
		listenAddr:                       listenAddr,
		directoryTemplateFilePath:        fmt.Sprintf("%s/directory.conf.xml", templateFilePath),
		groupdirectoryTemplateFilePath:   fmt.Sprintf("%s/group.conf.xml", templateFilePath),
		dialplanTemplateFilePath:         fmt.Sprintf("%s/public.conf.xml", templateFilePath),
		dialplanInternalTemplateFilePath: fmt.Sprintf("%s/internal.conf.xml", templateFilePath),
		notFoundTemplateFile:             fmt.Sprintf("%s/notfound.xml", templateFilePath),
		dialplan:                         dialplan,
		logger:                           logger,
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
	v.HandleFunc(pat.Post("/dialplan"), h.dialplanHandler)
	// v.HandleFunc(pat.Post("/rates"), h.ratesHandler)
}
