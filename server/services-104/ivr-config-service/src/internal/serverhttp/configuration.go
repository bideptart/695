package serverhttp

import (
	"bytes"
	"encoding/xml"
	"fmt"
	"net/http"
	"strings"
	"text/template"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"go.uber.org/zap"
)

// configurationForm is the equivalent of a parsed POST form
type configurationForm map[string][]string

// configurationRequest is an HTTP POST request from freeswitch using mod_xml_curl
type configurationRequest struct {
	uuid        string
	context     string
	domain      string
	name        string
	section     string
	tag_name    string
	menu_name   string
	application string
	companyuuid string
	queue_name  string
	form        configurationForm
}

// get gets the `key` from the configurationForm in a configurationRequest
func (c configurationRequest) get(key string) string {
	if vs := (c).form[key]; len(vs) > 0 {
		return vs[0]
	}
	return ""
}

func newConfigurationRequest(r *http.Request) configurationRequest {
	r.ParseForm()
	c := configurationRequest{}
	f := configurationForm(r.PostForm)
	c.form = f
	c.uuid = c.get("Unique-ID")
	c.context = c.get("Caller-Context")
	c.domain = c.get("variable_sip_h_X-Domain")
	c.companyuuid = c.get("variable_company_uuid")
	c.name = c.get("key_value")
	c.section = c.get("section")
	c.tag_name = c.get("tag_name")
	c.menu_name = c.get("Menu-Name")
	c.application = c.get("variable_current_application")
	c.queue_name = c.get("CC-Queue")
	return c
}

func (h httpHandler) configurationHandler(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	c := newConfigurationRequest(r)

	h.logger.Debug("configuration request received",
		zap.String("name", c.name),
		zap.String("section", c.section),
		zap.String("tag_name", c.tag_name),
		zap.String("application", c.application),
		zap.String("queue_name", c.queue_name),
		zap.String("context", c.context),
		zap.String("domain", c.domain),
	)

	// FreeSWITCH asks this binding for EVERY configuration file it loads -
	// sofia.conf, conference.conf, switch.conf and the rest - and falls back to
	// its own file only when told "not found". This service owns ivr.conf (and
	// per-queue callcenter.conf, which the shim in front answers itself today).
	// Anything else used to get an empty 200, which FreeSWITCH logs as a parse
	// error; it now gets an explicit "not found", so the switch keeps using its
	// local files exactly as it does while this service is down.
	if c.name != "ivr.conf" && c.name != "callcenter.conf" {
		h.notFound(w)
		return
	}

	if c.name == "ivr.conf" {
		if c.menu_name == "" {
			h.notFound(w)
			return
		}
		x, ok := h.ivr.IvrDialplanXML(ctx, c.context, c.domain, c.menu_name, c.companyuuid)
		if !ok {
			h.logger.Info("ivr menu not found", zap.String("menu_name", c.menu_name), zap.String("domain", c.domain))
			h.notFound(w)
			return
		}
		t, err := template.New("ivr.conf.xml").Funcs(templateFuncs).ParseFiles(h.ivrTemplateFilePath)
		if err != nil {
			h.logger.Error("could not load ivr template", zap.Error(err))
			h.notFound(w)
			return
		}
		// Rendered into a buffer first: a template error half way through must
		// not hand FreeSWITCH half a document.
		var buf bytes.Buffer
		if err := t.Execute(&buf, x); err != nil {
			h.logger.Error("could not execute ivr template", zap.Error(err))
			h.notFound(w)
			return
		}
		h.logger.Info("served ivr.conf",
			zap.String("menu_name", c.menu_name),
			zap.String("domain", c.domain),
			zap.Int("entries", len(x.IVRMenuOptions)),
			zap.Bool("greeting", x.GreetLong != ""),
		)
		w.Header().Set("Content-Type", "text/xml")
		_, _ = w.Write(buf.Bytes())
	} else if c.queue_name != "" {
		h.logger.Info("getting callcenter queue config", zap.String("uuid", c.uuid), zap.String("context", c.context), zap.String("domain", c.domain), zap.String("queue_name", c.queue_name))
		res := strings.Split(c.queue_name, "@")
		exten := res[0]
		domain := res[1]
		cc, ok := h.callcenter.CallCenterLookup(exten, domain)
		if !ok {
			h.logger.Info("ignoring configuration request!")
			h.notFound(w)
			return
		}

		// Build template data from single queue
		templateData := datastore.TemplateData{
			Queue: []datastore.CallcenterQueue{cc.Queue},
			Agent: []datastore.Agent{},
			Tier:  []datastore.Tier{},
		}

		// Add agents with extension and domain information
		for i := range cc.Agents {
			cc.Agents[i].Exten = cc.Agents[i].UserDetail.Extension
			cc.Agents[i].Domain = cc.Queue.Domain
			cc.Agents[i].AgentQueueStatus = cc.Agents[i].Status
			templateData.Agent = append(templateData.Agent, cc.Agents[i])
		}

		// Add tiers with extension and domain information
		for i := range cc.Tiers {
			// Extract agent extension from agent field (format: "ext@domain")
			tierParts := strings.Split(cc.Tiers[i].Agent, "@")
			if len(tierParts) > 0 {
				cc.Tiers[i].Exten = tierParts[0]
				if len(tierParts) > 1 {
					cc.Tiers[i].Domain = tierParts[1]
				}
			}
			// Queue extension and domain
			queueParts := strings.Split(cc.Tiers[i].Queue, "@")
			if len(queueParts) > 0 {
				cc.Tiers[i].QueueExten = queueParts[0]
				if len(queueParts) > 1 {
					cc.Tiers[i].Domain = queueParts[1]
				}
				cc.Tiers[i].QueueLevel = cc.Tiers[i].Level
				cc.Tiers[i].QueuePosition = cc.Tiers[i].Position
			}
			templateData.Tier = append(templateData.Tier, cc.Tiers[i])
		}

		t, err := template.ParseFiles(h.callcenterTemplateFilePath)
		if err != nil {
			h.logger.Error("could not load callcenter template", zap.String("template file path", h.callcenterTemplateFilePath), zap.Error(err))
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		t.Execute(w, templateData)
	} else {
		// callcenter.conf without a queue name: the whole-file load at module
		// start. The shim in front answers that one itself (an empty queue list
		// lets mod_callcenter load); a fuller version that rendered every queue
		// was left here behind an early return and never ran, and is removed.
		h.notFound(w)
	}
}

// templateFuncs lets templates escape values for an XML attribute. Menu labels
// are typed by people ("Sales & Support", "Bob's line") and end up inside
// attributes; unescaped, one ampersand made the whole ivr.conf unreadable.
var templateFuncs = template.FuncMap{
	"xmlattr": func(v interface{}) string {
		var b strings.Builder
		_ = xml.EscapeText(&b, []byte(toString(v)))
		return b.String()
	},
}

func toString(v interface{}) string {
	if v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	return fmt.Sprint(v)
}
