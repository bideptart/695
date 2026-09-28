package serverhttp

import (
	"fmt"
	"net/http"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/freeswitch/xmlcurl/directory"
	"go.uber.org/zap"
	"goji.io"
	"goji.io/pat"
)

const (
	requestPath    = "/v1/*"
	defaultTimeout = 30
)

type httpHandler struct {
	listenAddr                     string
	directoryTemplateFilePath      string
	groupdirectoryTemplateFilePath string
	notFoundTemplateFile           string
	defaultTimeout                 int
	directory                      directory.Directory
	logger                         *zap.Logger
}

// ListenAndServe sets up a new http server
func ListenAndServe(listenAddr string, templateFilePath string, directory directory.Directory, logger *zap.Logger) error {
	root := goji.NewMux()
	h := httpHandler{
		listenAddr:                     listenAddr,
		directoryTemplateFilePath:      fmt.Sprintf("%s/directory.conf.xml", templateFilePath),
		groupdirectoryTemplateFilePath: fmt.Sprintf("%s/group.conf.xml", templateFilePath),
		notFoundTemplateFile:           fmt.Sprintf("%s/notfound.xml", templateFilePath),
		directory:                      directory,
		logger:                         logger,
		defaultTimeout:                 defaultTimeout,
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
	v.HandleFunc(pat.Post("/directory"), h.directoryHandler)
}
