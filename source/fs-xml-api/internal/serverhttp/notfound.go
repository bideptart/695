package serverhttp

import (
	"net/http"
	"text/template"

	"go.uber.org/zap"
)

func (h httpHandler) notFound(w http.ResponseWriter) {
	t, err := template.ParseFiles(h.notFoundTemplateFile)
	if err != nil {
		h.logger.Error("could not execute not found template", zap.String("template file path", h.notFoundTemplateFile), zap.Error(err))
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	t.Execute(w, nil)
}
