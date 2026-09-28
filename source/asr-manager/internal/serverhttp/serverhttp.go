package serverhttp

import (
	"encoding/json"
	"io/ioutil"
	"net/http"
	"path/filepath"
	"strings"

	"go.uber.org/zap"
	"goji.io"
	"goji.io/pat"
)

const (
	requestPath = "/v1/*"
)

type ASRData struct {
	Type                 string `json:"type"`
	UUID                 string `json:"uuid"`
	RecordFile           string `json:"recordFile"`
	TranscriptedFileName string `json:"transcriptedFile"`
	DbName               string `json:"dbName"`
	Accountcode          string `json:"accountcode"`
	Callback             string `json:"callback"`
	// UploadUrl            string `json:"uploadUrl"`
	MediaUrl string `json:"mediaUrl"`
}

type httpHandler struct {
	listenAddr  string
	asrJsonPath string
	logger      *zap.Logger
}

// ListenAndServe sets up a new http server
func ListenAndServe(listenAddr string, asrJsonPath string, logger *zap.Logger) error {
	root := goji.NewMux()
	h := httpHandler{
		listenAddr:  listenAddr,
		asrJsonPath: asrJsonPath,
		logger:      logger,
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
	v.HandleFunc(pat.Post("/transcript"), h.getTranscriptJobDetailsfunc)
}

func (h httpHandler) getTranscriptJobDetailsfunc(w http.ResponseWriter, r *http.Request) {
	var asr ASRData
	err := json.NewDecoder(r.Body).Decode(&asr)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	if asr.UUID != "" {
		j := h.asrJsonPath + strings.TrimSuffix(asr.UUID, filepath.Ext(asr.UUID)) + ".json"
		file, _ := json.MarshalIndent(asr, "", " ")
		_ = ioutil.WriteFile(j, file, 0644)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
	} else {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
	}

}
