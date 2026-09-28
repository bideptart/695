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

type memberDocument struct {
	Label     string `bson:"label" json:"label"`
	Extension string `bson:"extension" json:"extension"`
	Email     string `bson:"email" json:"email"`
	Profile   string `bson:"profile" json:"profile"`
	Role      string `bson:"role" json:"role"`
	UserUuid  string `bson:"user_uuid" json:"user_uuid"`
}

type groupDocument struct {
	ID                 primitive.ObjectID     `bson:"_id"`
	Name               string                 `bson:"name"`
	Extension          string                 `bson:"extension"`
	CompanyUuid        primitive.ObjectID     `bson:"company_uuid"`
	CreatedBy          primitive.ObjectID     `bson:"created_by"`
	ForwardCallActions map[string]interface{} `bson:"forward_call_actions"`
	Members            []memberDocument       `bson:"members"`
	Manager            map[string]interface{} `bson:"manager"`
	Description        string                 `bson:"description"`
	DeletedAt          *time.Time             `bson:"deleted_at"`
}

func (d *DS) groupLookup(groupID, domain string) (datastore.Group, error) {
	g := datastore.Group{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	dbName := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)
	db := d.client.Database(dbName)

	objectID, err := primitive.ObjectIDFromHex(groupID)
	if err != nil {
		d.logger.Error("invalid groupID", zap.String("groupID", groupID), zap.Error(err))
		return g, err
	}

	var groupDocument groupDocument
	query := bson.M{"_id": objectID}
	err = db.Collection("ring_groups").FindOne(ctx, query).Decode(&groupDocument)
	if err != nil {
		return g, err
	}

	// Map to Group structure
	g.Uuid = objectIDToString(groupDocument.ID)
	g.Name = groupDocument.Name
	g.Exten = sql.NullString{String: groupDocument.Extension, Valid: groupDocument.Extension != ""}
	g.UserUuid = objectIDToString(groupDocument.CreatedBy)

	// Convert ForwardCallActions using JSON marshaling
	if groupDocument.ForwardCallActions != nil {
		jsonData, err := json.Marshal(groupDocument.ForwardCallActions)
		if err != nil {
			d.logger.Error("cannot marshal forward_call_actions", zap.Error(err))
		} else {
			if err := json.Unmarshal(jsonData, &g.CallAction); err != nil {
				d.logger.Error("cannot unmarshal forward_call_actions", zap.Error(err))
			}
		}
	}
	// Convert members - extract extension values
	if len(groupDocument.Members) > 0 {
		g.Members = make([]datastore.Members, 0, len(groupDocument.Members))
		for _, member := range groupDocument.Members {
			if member.Extension != "" {
				g.Members = append(g.Members, datastore.Members{
					Value: member.Extension,
				})
			}
		}
	}
	return g, nil
}

func (d *DS) GroupLookup(groupID, domain string) (datastore.Group, bool) {
	g, err := d.groupLookup(groupID, domain)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			d.logger.Debug("group not found", zap.String("groupID", groupID), zap.String("domain", domain))
			return g, false
		}
		d.logger.Error("error looking up group", zap.Error(err))
		return g, false
	}
	return g, true
}
