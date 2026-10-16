package mongodb

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.uber.org/zap"
)

// IvrsLookup retrieves IVR configuration from MongoDB
func (d DS) IvrsLookup(ivrID string, domain string) (datastore.IVR, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	i := datastore.IVR{}

	// Get the appropriate database for this domain
	dbName := d.dbPrefix + strings.TrimSuffix(domain, "."+d.baseDomain)
	db := d.client.Database(dbName)
	collection := db.Collection("ivrs")

	// Find the IVR by _id (ObjectId) or uuid field
	var filter bson.M
	if objectID, err := primitive.ObjectIDFromHex(ivrID); err == nil {
		// If uuid is a valid ObjectId, search by _id
		filter = bson.M{"_id": objectID}
	} else {
		// Otherwise search by uuid field
		filter = bson.M{"uuid": ivrID}
	}

	var result bson.M
	err := collection.FindOne(ctx, filter).Decode(&result)
	if err != nil {
		d.logger.Error("could not find IVR", zap.String("uuid", ivrID), zap.String("domain", domain), zap.Error(err))
		return i, false
	}

	// Map MongoDB document to IVR struct
	// Try _id first (ObjectId), then uuid field
	if val, ok := result["_id"].(primitive.ObjectID); ok {
		i.Uuid = val.Hex()
	} else if val, ok := result["uuid"].(string); ok {
		i.Uuid = val
	}
	if val, ok := result["name"].(string); ok {
		i.Name = val
	}
	if val, ok := result["created_by"].(string); ok {
		i.UserUuid = val
	}
	if val, ok := result["direct_extension_call"].(bool); ok {
		i.ExtensionCalling = val
	}

	i.Timeout = "5000" // default to 5 seconds

	// Parse max_timeouts and max_failures
	if val, ok := result["max_timeouts"].(int32); ok {
		i.MaxTimeouts = int16(val)
	}
	if val, ok := result["max_failures"].(int32); ok {
		i.MaxFailures = int16(val)
	}

	// Parse settings JSON
	if settings, ok := result["settings"].(bson.M); ok {
		settingsJSON, err := bson.MarshalExtJSON(settings, false, false)
		if err == nil {
			err = json.Unmarshal(settingsJSON, &i.Setting)
			if err != nil {
				d.logger.Error("cannot unmarshal settings", zap.Error(err))
			}
		}
	} else if settings, ok := result["settings"].(string); ok {
		err = json.Unmarshal([]byte(settings), &i.Setting)
		if err != nil {
			d.logger.Error("cannot unmarshal settings string", zap.Error(err))
		}
	}

	if options, ok := result["ivr_option"].(bson.A); ok {
		d.logger.Debug("ivr_option is bson.A array", zap.Int("count", len(options)))
		// Use json.Marshal instead of bson.MarshalExtJSON for arrays
		optionsJSON, err := json.Marshal(options)
		if err == nil {
			err = json.Unmarshal(optionsJSON, &i.Options)
			if err != nil {
				d.logger.Error("cannot unmarshal options", zap.Error(err))
			} else {
				d.logger.Debug("Successfully unmarshaled options", zap.Int("options_count", len(i.Options)), zap.Any("options", i.Options))
			}
		} else {
			d.logger.Error("cannot marshal ivr_option to JSON", zap.Error(err))
		}
	} else {
		d.logger.Warn("ivr_option field not found or not a bson.A array", zap.Any("type", result["ivr_option"]))
	}

	// Parse generic_keys
	if genericKeys, ok := result["generic_keys"].(bson.M); ok {
		genericKeysJSON, err := bson.MarshalExtJSON(genericKeys, false, false)
		if err == nil {
			err = json.Unmarshal(genericKeysJSON, &i.GenericKeys)
			if err != nil {
				d.logger.Error("cannot unmarshal generic_keys", zap.Error(err))
			}
		}
	} else if genericKeys, ok := result["generic_keys"].(string); ok {
		err = json.Unmarshal([]byte(genericKeys), &i.GenericKeys)
		if err != nil {
			d.logger.Error("cannot unmarshal generic_keys string", zap.Error(err))
		}
	}

	return i, true
}
