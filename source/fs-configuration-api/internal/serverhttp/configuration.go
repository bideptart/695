package serverhttp

import (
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

	if c.application == "ivr" {
		x, ok := h.ivr.IvrDialplanXML(ctx, c.context, c.domain, c.menu_name, c.companyuuid)
		if !ok {
			h.logger.Debug("ignoring number dialplan request", zap.String("menu_name", c.menu_name))
			h.notFound(w)
			return
		}
		t, err := template.ParseFiles(h.ivrTemplateFilePath)
		if err != nil {
			h.logger.Error("could not execute ivr template", zap.Error(err))
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		t.Execute(w, x)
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
	} else if c.name == "callcenter.conf" {
		h.notFound(w)
		return

		// Handle callcenter.conf configuration request from mod_xml_curl
		h.logger.Info("processing callcenter.conf configuration request",
			zap.String("section", c.section),
			zap.String("tag_name", c.tag_name),
			zap.String("context", c.context),
			zap.String("domain", c.domain),
		)

		// Log all form data for debugging to understand FreeSWITCH parameters
		h.logger.Debug("callcenter.conf form data", zap.Any("form", c.form))

		// Try to extract queue information from context
		// Context may be in format "queue_name@domain"
		if c.context != "" && strings.Contains(c.context, "@") {
			parts := strings.Split(c.context, "@")
			if len(parts) == 2 {
				exten := parts[0]
				domain := parts[1]

				cc, ok := h.callcenter.CallCenterLookup(exten, domain)
				if ok {
					h.logger.Debug("queue found from context", zap.String("exten", exten), zap.String("domain", domain))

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
					return
				}
			}
		}

		// If we couldn't determine a specific queue, fetch all queues
		h.logger.Info("fetching all callcenter queues for callcenter.conf")
		allConfigs, ok := h.callcenter.CallCenterLookupAll()
		if !ok || len(allConfigs) == 0 {
			h.logger.Warn("no callcenter queues found")
			w.Header().Set("Content-Type", "application/xml")
			w.WriteHeader(http.StatusOK)
			emptyConfig := `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<document type="freeswitch/xml">
<section name="configuration">
    <configuration name="callcenter.conf" description="CallCenter">
        <queues/>
        <agents/>
        <tiers/>
    </configuration>
</section>
</document>`
			w.Write([]byte(emptyConfig))
			return
		}

		// Build template data by flattening all queues, agents, and tiers
		templateData := datastore.TemplateData{
			Queue: []datastore.CallcenterQueue{},
			Agent: []datastore.Agent{},
			Tier:  []datastore.Tier{},
		}

		for _, config := range allConfigs {
			// Add queue
			templateData.Queue = append(templateData.Queue, config.Queue)

			// Add agents with extension and domain information
			for i := range config.Agents {
				config.Agents[i].Exten = config.Agents[i].UserDetail.Extension
				config.Agents[i].Domain = config.Queue.Domain
				config.Agents[i].AgentQueueStatus = config.Agents[i].Status
				templateData.Agent = append(templateData.Agent, config.Agents[i])
			}

			// Add tiers with extension and domain information
			for i := range config.Tiers {
				// Extract agent extension from agent field (format: "ext@domain")
				tierParts := strings.Split(config.Tiers[i].Agent, "@")
				if len(tierParts) > 0 {
					config.Tiers[i].Exten = tierParts[0]
					config.Tiers[i].Domain = tierParts[1]
				}
				// Queue extension and domain
				queueParts := strings.Split(config.Tiers[i].Queue, "@")
				if len(queueParts) > 0 {
					config.Tiers[i].QueueExten = queueParts[0]
					config.Tiers[i].QueueLevel = config.Tiers[i].Level
					config.Tiers[i].QueuePosition = config.Tiers[i].Position
				}
				templateData.Tier = append(templateData.Tier, config.Tiers[i])
			}
		}

		// Render template with all queues data
		t, err := template.ParseFiles(h.callcenterTemplateFilePath)
		if err != nil {
			h.logger.Error("could not load callcenter template", zap.String("template file path", h.callcenterTemplateFilePath), zap.Error(err))
			w.WriteHeader(http.StatusBadRequest)
			return
		}

		t.Execute(w, templateData)
	}
}
