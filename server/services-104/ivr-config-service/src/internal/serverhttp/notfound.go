package serverhttp

import (
	"net/http"
	"text/template"

	"go.uber.org/zap"
)

// notFoundXML is FreeSWITCH's own "no such thing" answer. mod_xml_curl reads it
// as "use the local file instead", which is exactly what every configuration
// section other than ivr.conf must keep doing.
const notFoundXML = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<document type="freeswitch/xml">
    <section name="result">
        <result status="not found" />
    </section>
</document>
`

func (h httpHandler) notFound(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "text/xml")
	t, err := template.ParseFiles(h.notFoundTemplateFile)
	if err != nil {
		// A missing template must not turn "not found" into an error answer.
		h.logger.Warn("not found template unavailable, answering with the built-in copy", zap.String("template file path", h.notFoundTemplateFile), zap.Error(err))
		_, _ = w.Write([]byte(notFoundXML))
		return
	}
	if err := t.Execute(w, nil); err != nil {
		h.logger.Error("could not execute not found template", zap.Error(err))
	}
}
