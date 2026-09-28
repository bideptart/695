package serverhttp

import (
	"net/http"
	"strings"
	"text/template"
	"time"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
	"go.uber.org/zap"
)

// directoryForm is the equivalent of a parsed POST form
type directoryForm map[string][]string

// directoryRequest is an HTTP POST request from freeswitch using mod_xml_curl
type directoryRequest struct {
	action      string
	hostname    string
	user        string
	group       string
	domain      string
	call_record string
	form        directoryForm
	timestamp   time.Time
}

// get gets the `key` from the directoryForm in a DirectoryRequest
func (d directoryRequest) get(key string) string {
	if vs := (d).form[key]; len(vs) > 0 {
		return vs[0]
	}
	return ""
}

func newDirectoryRequest(r *http.Request) directoryRequest {
	r.ParseForm()
	d := directoryRequest{}
	f := directoryForm(r.PostForm)
	d.form = f
	d.timestamp = time.Now()
	d.hostname = d.get("hostname")
	d.user = d.get("user")
	d.group = d.get("group_name")
	d.domain = d.get("domain")
	d.action = d.get("action")
	d.call_record = d.get("call_record")
	return d
}

func (h httpHandler) directoryHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	d := newDirectoryRequest(r)
	h.logger.Info("debug values", zap.String("action", d.action), zap.String("group", d.group))

	// ignore requests for directory gateways
	if d.get("purpose") == "gateways" {
		h.logger.Info("ignoring gateway request", zap.String("action", d.action), zap.String("hostname", d.hostname))
		h.notFound(w)
		return
	}

	if strings.HasPrefix(d.group, "user_") {
		d.action = "user_call"
		d.user = strings.TrimPrefix(d.group, "user_")
	}
	// for groups
	if d.action == "group_call" {
		g, ok := h.directory.GroupLookup(ctx, d.group, d.domain)
		if !ok {
			h.logger.Info("group not found", zap.String("action", d.action), zap.String("hostname", d.hostname), zap.String("group_name", d.group), zap.String("domain", d.domain))
			h.notFound(w)
			return
		}
		t, err := template.ParseFiles(h.groupdirectoryTemplateFilePath)
		h.logger.Info("loading group_call template", zap.String("domain", d.domain), zap.String("file path", h.groupdirectoryTemplateFilePath))
		if err != nil {
			h.logger.Error("could not execute not found template", zap.String("template file path", h.groupdirectoryTemplateFilePath), zap.Error(err))
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		t.Execute(w, g)
	} else if d.action == "user_call" {
		g := datastore.Group{}
		g.Domain = d.domain
		g.GroupExten = d.group
		p, ok := h.directory.UserLookup(ctx, d.user, d.domain)
		if !ok {
			h.logger.Info("user not found", zap.String("action", d.action), zap.String("hostname", d.hostname), zap.String("group_name", d.group), zap.String("domain", d.domain))
			h.notFound(w)
			return
		}
		g.Member = p
		t, err := template.ParseFiles(h.groupdirectoryTemplateFilePath)
		h.logger.Info("loading group_call template", zap.String("domain", d.domain), zap.String("file path", h.groupdirectoryTemplateFilePath))
		if err != nil {
			h.logger.Error("could not execute not found template", zap.String("template file path", h.groupdirectoryTemplateFilePath), zap.Error(err))
			w.WriteHeader(http.StatusBadRequest)
			h.notFound(w)
			return
		}
		t.Execute(w, g)
	} else {

	}
}
