package callcenter

import (
	"strings"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/freeswitch/xmlcurl/configuration/common"
	"go.uber.org/zap"
)

type Callcenter struct {
	ds                  datastore.DS
	logger              *zap.Logger
	httpExternalAPIAddr string
	httpMediaAPIAddr    string
	defaultTrunk        string
}

func New(ds datastore.DS, logger *zap.Logger, defaultTrunk string, httpExternalAddr string, httpMediaAPIAddr string) (Callcenter, error) {
	callcenter := Callcenter{
		ds:                  ds,
		logger:              logger,
		httpExternalAPIAddr: httpExternalAddr,
		httpMediaAPIAddr:    httpMediaAPIAddr,
		defaultTrunk:        defaultTrunk,
	}
	return callcenter, nil
}

// Returns the complete URL path to the media file.
func (c Callcenter) makeMediaUrl(parentUuid string, filename string) string {
	config := common.HTTPAPIConfig{
		HTTPExternalAPIAddr: c.httpExternalAPIAddr,
		HTTPMediaAPIAddr:    c.httpMediaAPIAddr,
	}
	return common.MakeMediaURL(config, c.logger, parentUuid, filename)
}

// transformAgentContact converts agent contact from user format to sofia internal format
// From: "user/9527_web@domain.com" To: "sofia/internal/9527@domain.com"
func (c Callcenter) transformAgentContact(contact string, domain string) string {
	// If contact is empty, use domain for construction
	if contact == "" {
		return ""
	}

	// Handle user/ prefix format
	if strings.HasPrefix(contact, "user/") {
		// Remove "user/" prefix
		withoutPrefix := strings.TrimPrefix(contact, "user/")
		// Extract extension (before @)
		parts := strings.Split(withoutPrefix, "@")
		if len(parts) > 0 {
			extension := parts[0]
			// Remove any _web or similar suffixes
			extension = strings.Split(extension, "_")[0]
			// Return sofia/internal format
			return "sofia/internal/" + extension + "@" + domain
		}
	}

	// If already in sofia format, return as is
	if strings.HasPrefix(contact, "sofia/") {
		return contact
	}

	// Fallback: try to extract extension from contact
	parts := strings.Split(contact, "@")
	if len(parts) > 0 {
		extension := parts[0]
		// Remove user/ or similar prefixes
		extension = strings.TrimPrefix(extension, "user/")
		extension = strings.Split(extension, "_")[0]
		return "sofia/internal/" + extension + "@" + domain
	}

	return contact
}

func (c Callcenter) CallCenterLookup(exten string, domain string) (datastore.CallcenterData, bool) {
	c.logger.Debug("Look up for callcenter queues")

	cc, ok := c.ds.CallCenterLookup(exten, domain)
	if !ok {
		c.logger.Info("CallCenter Queues not found")
		return datastore.CallcenterData{}, false
	}
	// convert to media URLs
	if cc.Queue.MohSound != "" {
		cc.Queue.MohSound = c.makeMediaUrl(cc.Queue.CompanyUuID, cc.Queue.MohSound)
	}

	// Transform agent contacts to sofia internal format
	for i := range cc.Agents {
		cc.Agents[i].Contact = c.transformAgentContact(cc.Agents[i].Contact, domain)
	}

	return cc, true
}

func (c Callcenter) CallCenterLookupAll() ([]datastore.CallcenterData, bool) {
	c.logger.Debug("Look up all callcenter queues")

	configs, ok := c.ds.CallCenterLookupAll()
	if !ok {
		c.logger.Info("CallCenter Queues not found")
		return []datastore.CallcenterData{}, false
	}

	// Convert MOH media URLs for all configs and transform agent contacts
	for i := range configs {
		if configs[i].Queue.MohSound != "" {
			configs[i].Queue.MohSound = c.makeMediaUrl(configs[i].Queue.CompanyUuID, configs[i].Queue.MohSound)
		}
		// Transform agent contacts to sofia internal format
		for j := range configs[i].Agents {
			configs[i].Agents[j].Contact = c.transformAgentContact(configs[i].Agents[j].Contact, configs[i].Queue.Domain)
		}
	}

	return configs, true
}
