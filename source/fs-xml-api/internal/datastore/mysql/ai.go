package mysql

import (
	"database/sql"
	"encoding/json"
	"errors"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) aiReceptionistLookup(uuid string, domain string) (datastore.AIReceptionist, error) {
	ai := datastore.AIReceptionist{}
	dbName := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)

	query := "SELECT `agent_uuid`, `company_uuid`, `agentName`, `agentType`, `language`, `agentVoice`, `site_uuid`, `forward_call_actions`, `status` FROM `" + dbName + "`.ai_receptionists WHERE agent_uuid = ? LIMIT 1"

	row := d.db.QueryRow(query, uuid)

	var forwardCallActions []byte
	if err := row.Scan(
		&ai.AgentUuid,
		&ai.CompanyUuid,
		&ai.AgentName,
		&ai.AgentType,
		&ai.Language,
		&ai.AgentVoice,
		&ai.SiteUuid,
		&forwardCallActions,
		&ai.Status,
	); err != nil {
		return ai, err
	}

	aiUserQuery := "SELECT `ai_user_id`, `api_key` FROM ai_users WHERE company_uuid = ? LIMIT 1"
	aiUserRow := d.db.QueryRow(aiUserQuery, ai.CompanyUuid)
	if err := aiUserRow.Scan(&ai.AIUserID, &ai.APIKey); err != nil {
		if !errors.Is(err, sql.ErrNoRows) {
			return ai, err
		}
	}

	if len(forwardCallActions) > 0 {
		if err := json.Unmarshal(forwardCallActions, &ai.ForwardCallAction); err != nil {
			d.logger.Error("cannot unmarshal ai receptionist forward_call_actions", zap.Error(err), zap.String("uuid", uuid))
		}
	}

	return ai, nil
}

func (d DS) AIReceptionistLookup(uuid string, domain string) (datastore.AIReceptionist, bool) {
	ai, err := d.aiReceptionistLookup(uuid, domain)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			d.logger.Error("ai receptionist not found", zap.String("uuid", uuid), zap.String("domain", domain))
			return ai, false
		}
		d.logger.Error("could not select ai receptionist", zap.Error(err), zap.String("uuid", uuid), zap.String("domain", domain))
		return ai, false
	}

	return ai, true
}
