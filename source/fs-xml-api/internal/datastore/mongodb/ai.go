package mongodb

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.uber.org/zap"
)

type aiReceptionistDocument struct {
	ID                primitive.ObjectID     `bson:"_id"`
	UUID              string                 `bson:"uuid"`
	AgentUUID         string                 `bson:"agent_uuid"`
	Status            string                 `bson:"status"`
	CompanyUUID       string                 `bson:"company_uuid"`
	AgentName         string                 `bson:"agentName"`
	AgentType         string                 `bson:"agentType"`
	Language          string                 `bson:"language"`
	AgentVoice        string                 `bson:"agentVoice"`
	SiteUUID          string                 `bson:"site_uuid"`
	ForwardCallAction map[string]interface{} `bson:"forward_call_actions"`
}

type aiAgentDocument struct {
	ID                primitive.ObjectID     `bson:"_id"`
	AgentUUID         string                 `bson:"agent_uuid"`
	Status            string                 `bson:"status"`
	CompanyUUID       string                 `bson:"company_uuid"`
	AgentName         string                 `bson:"agentName"`
	AgentType         string                 `bson:"agentType"`
	Language          string                 `bson:"language"`
	AllowedLanguages  []string               `bson:"allowedLanguages"`
	AgentVoice        string                 `bson:"agentVoice"`
	SiteUUID          interface{}            `bson:"site_uuid"`
	ForwardCallAction map[string]interface{} `bson:"forward_call_actions"`
}

type aiUserCredentialsDocument struct {
	AIUserID string `bson:"ai_user_id"`
	APIKey   string `bson:"api_key"`
}

func buildAIReceptionistFilters(identifier string) []bson.M {
	filters := []bson.M{
		{"agent_uuid": identifier},
		{"uuid": identifier},
	}

	if objectID, err := primitive.ObjectIDFromHex(identifier); err == nil {
		filters = append([]bson.M{{"_id": objectID}}, filters...)
	}

	return filters
}

func (d *DS) findAIReceptionistInDatabase(ctx context.Context, db *mongo.Database, identifier string) (aiReceptionistDocument, error) {
	var aiDoc aiReceptionistDocument

	for _, filter := range buildAIReceptionistFilters(identifier) {
		err := db.Collection("ai_receptionists").FindOne(ctx, filter).Decode(&aiDoc)
		if err == nil {
			return aiDoc, nil
		}
		if err != mongo.ErrNoDocuments {
			return aiDoc, err
		}
	}

	return aiDoc, mongo.ErrNoDocuments
}

func anyUUIDToString(value interface{}) string {
	switch v := value.(type) {
	case primitive.ObjectID:
		return objectIDToString(v)
	case string:
		return v
	default:
		return ""
	}
}

func buildCompanyUUIDFilter(companyUUID string) bson.M {
	if companyUUID == "" {
		return nil
	}

	filterValues := bson.A{companyUUID}
	if objectID, err := primitive.ObjectIDFromHex(companyUUID); err == nil {
		filterValues = append(filterValues, objectID)
	}

	return bson.M{"company_uuid": bson.M{"$in": filterValues}}
}

func normalizeJSONCompatible(value interface{}) interface{} {
	switch v := value.(type) {
	case primitive.D:
		m := make(map[string]interface{}, len(v))
		for _, elem := range v {
			m[elem.Key] = normalizeJSONCompatible(elem.Value)
		}
		return m
	case primitive.M:
		m := make(map[string]interface{}, len(v))
		for key, val := range v {
			m[key] = normalizeJSONCompatible(val)
		}
		return m
	case map[string]interface{}:
		m := make(map[string]interface{}, len(v))
		for key, val := range v {
			m[key] = normalizeJSONCompatible(val)
		}
		return m
	case primitive.A:
		a := make([]interface{}, len(v))
		for i, val := range v {
			a[i] = normalizeJSONCompatible(val)
		}
		return a
	case []interface{}:
		a := make([]interface{}, len(v))
		for i, val := range v {
			a[i] = normalizeJSONCompatible(val)
		}
		return a
	default:
		return value
	}
}

func extractNestedString(root interface{}, keys ...string) string {
	current := root
	for _, key := range keys {
		next, ok := lookupMapKey(current, key)
		if !ok {
			return ""
		}
		current = next
	}

	s, _ := current.(string)
	return s
}

func lookupMapKey(value interface{}, key string) (interface{}, bool) {
	switch v := value.(type) {
	case map[string]interface{}:
		out, ok := v[key]
		return out, ok
	case primitive.M:
		out, ok := v[key]
		return out, ok
	case primitive.D:
		for _, elem := range v {
			if elem.Key == key {
				return elem.Value, true
			}
		}
		return nil, false
	default:
		return nil, false
	}
}

func normalizeAIReceptionistStatus(status string) sql.NullString {
	if strings.TrimSpace(status) == "" {
		status = "active"
	}
	return sql.NullString{String: status, Valid: true}
}

func firstAllowedLanguage(language string, allowed []string) string {
	if strings.TrimSpace(language) != "" {
		return language
	}
	for _, item := range allowed {
		if strings.TrimSpace(item) != "" {
			return item
		}
	}
	return ""
}

func (d *DS) applyForwardCallAction(ai *datastore.AIReceptionist, forwardCallAction map[string]interface{}) {
	if forwardCallAction == nil {
		return
	}

	jsonBytes, err := json.Marshal(forwardCallAction)
	if err != nil {
		d.logger.Error("cannot marshal forward call action to JSON", zap.Error(err))
		return
	}

	if err := json.Unmarshal(jsonBytes, &ai.ForwardCallAction); err != nil {
		d.logger.Error("cannot unmarshal forward call action", zap.Error(err))
	}
}

func (d *DS) populateAIUserCredentials(ctx context.Context, ai *datastore.AIReceptionist, companyUUID string) {
	companyFilter := buildCompanyUUIDFilter(companyUUID)
	if companyFilter == nil {
		return
	}

	var aiUser aiUserCredentialsDocument
	err := d.database.Collection("ai_users").FindOne(ctx, companyFilter).Decode(&aiUser)
	if err == nil {
		ai.AIUserID = sql.NullString{String: aiUser.AIUserID, Valid: aiUser.AIUserID != ""}
		ai.APIKey = sql.NullString{String: aiUser.APIKey, Valid: aiUser.APIKey != ""}
		return
	}

	if err != mongo.ErrNoDocuments {
		d.logger.Error("error looking up ai user for ai receptionist", zap.Error(err), zap.String("company_uuid", companyUUID))
	}
}

func (d *DS) aiReceptionistLookup(uuid string, domain string) (datastore.AIReceptionist, error) {
	ai := datastore.AIReceptionist{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	dbName := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)
	tenantDB := d.client.Database(dbName)
	aiDoc, err := d.findAIReceptionistInDatabase(ctx, tenantDB, uuid)
	if err == mongo.ErrNoDocuments && d.database.Name() != tenantDB.Name() {
		aiDoc, err = d.findAIReceptionistInDatabase(ctx, d.database, uuid)
	}
	if err != nil {
		return ai, err
	}

	ai.AgentUuid = aiDoc.AgentUUID
	ai.CompanyUuid = aiDoc.CompanyUUID
	ai.AgentName = aiDoc.AgentName
	ai.AgentType = aiDoc.AgentType
	ai.Language = firstAllowedLanguage(aiDoc.Language, nil)
	ai.AgentVoice = aiDoc.AgentVoice
	ai.SiteUuid = anyUUIDToString(aiDoc.SiteUUID)
	ai.Status = normalizeAIReceptionistStatus(aiDoc.Status)
	d.applyForwardCallAction(&ai, aiDoc.ForwardCallAction)
	d.populateAIUserCredentials(ctx, &ai, aiDoc.CompanyUUID)

	return ai, nil
}

func (d *DS) aiReceptionistNewLookup(agentUUID string, companyUUID string) (datastore.AIReceptionist, error) {
	ai := datastore.AIReceptionist{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	var aiDoc aiAgentDocument
	filter := bson.M{"agent_uuid": agentUUID}
	if strings.TrimSpace(companyUUID) != "" {
		if companyFilter := buildCompanyUUIDFilter(companyUUID); companyFilter != nil {
			filter = bson.M{
				"$and": []bson.M{
					{"agent_uuid": agentUUID},
					companyFilter,
				},
			}
		}
	}

	err := d.database.Collection("ai_agents").FindOne(ctx, filter).Decode(&aiDoc)
	if err != nil {
		return ai, err
	}

	ai.AgentUuid = aiDoc.AgentUUID
	ai.CompanyUuid = aiDoc.CompanyUUID
	ai.AgentName = aiDoc.AgentName
	ai.AgentType = aiDoc.AgentType
	ai.Language = firstAllowedLanguage(aiDoc.Language, aiDoc.AllowedLanguages)
	ai.AgentVoice = aiDoc.AgentVoice
	ai.SiteUuid = anyUUIDToString(aiDoc.SiteUUID)
	ai.Status = normalizeAIReceptionistStatus(aiDoc.Status)
	d.applyForwardCallAction(&ai, aiDoc.ForwardCallAction)
	d.populateAIUserCredentials(ctx, &ai, aiDoc.CompanyUUID)

	return ai, nil
}

func (d *DS) AIReceptionistLookup(uuid string, domain string) (datastore.AIReceptionist, bool) {
	ai, err := d.aiReceptionistLookup(uuid, domain)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			d.logger.Error("ai receptionist not found", zap.String("uuid", uuid), zap.String("domain", domain))
			return ai, false
		}
		d.logger.Error("error looking up ai receptionist", zap.Error(err), zap.String("uuid", uuid), zap.String("domain", domain))
		return ai, false
	}

	return ai, true
}

func (d *DS) AIReceptionistNewLookup(agentUUID string, companyUUID string) (datastore.AIReceptionist, bool) {
	ai, err := d.aiReceptionistNewLookup(agentUUID, companyUUID)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			d.logger.Error("ai agent not found", zap.String("agent_uuid", agentUUID), zap.String("company_uuid", companyUUID))
			return ai, false
		}
		d.logger.Error("error looking up ai agent", zap.Error(err), zap.String("agent_uuid", agentUUID), zap.String("company_uuid", companyUUID))
		return ai, false
	}

	return ai, true
}
