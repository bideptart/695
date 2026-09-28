package mongodb

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.uber.org/zap"
)

type ivrDocument struct {
	ID           primitive.ObjectID     `bson:"_id"`
	Name         string                 `bson:"name"`
	Extension    string                 `bson:"extension"`
	CompanyUuid  primitive.ObjectID     `bson:"company_uuid"`
	CreatedBy    primitive.ObjectID     `bson:"created_by"`
	Settings     map[string]interface{} `bson:"settings"`
	IvrOption    []interface{}          `bson:"ivr_option"`
	GenericKeys  map[string]interface{} `bson:"generic_keys"`
	MaxFailures  int                    `bson:"max_failures"`
	MaxTimeouts  int                    `bson:"max_timeouts"`
	TimeoutLimit int                    `bson:"timeout_limit"`
	Language     string                 `bson:"language"`
	DeletedAt    *time.Time             `bson:"deleted_at"`
}

func (d *DS) ivrLookup(ivrID, domain string) (datastore.IVR, error) {
	ivr := datastore.IVR{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	dbName := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)
	db := d.client.Database(dbName)

	objectID, err := primitive.ObjectIDFromHex(ivrID)
	if err != nil {
		d.logger.Error("invalid ivrID", zap.String("ivrID", ivrID), zap.Error(err))
		return ivr, err
	}

	var ivrDoc ivrDocument
	err = db.Collection("ivrs").FindOne(ctx, bson.M{
		"_id": objectID,
	}).Decode(&ivrDoc)
	if err != nil {
		return ivr, err
	}

	// Map to IVR structure
	ivr.Uuid = objectIDToString(ivrDoc.ID)
	ivr.Name = ivrDoc.Name
	ivr.Exten = ivrDoc.Extension
	ivr.Domain = domain

	// Convert Settings using JSON marshaling
	if ivrDoc.Settings != nil {
		jsonData, err := json.Marshal(ivrDoc.Settings)
		if err != nil {
			d.logger.Error("cannot marshal ivr settings", zap.Error(err))
		} else {
			if err := json.Unmarshal(jsonData, &ivr.Setting); err != nil {
				d.logger.Error("cannot unmarshal ivr settings", zap.Error(err))
			}
		}
	}

	return ivr, nil
}

func (d *DS) IvrsLookup(ivrID, domain string) (datastore.IVR, bool) {
	ivr, err := d.ivrLookup(ivrID, domain)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			d.logger.Debug("ivr not found", zap.String("ivrID", ivrID), zap.String("domain", domain))
			return ivr, false
		}
		d.logger.Error("error looking up ivr", zap.Error(err))
		return ivr, false
	}
	return ivr, true
}
