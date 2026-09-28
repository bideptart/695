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

type numberDocument struct {
	UUID              primitive.ObjectID     `bson:"_id"`
	Number            string                 `bson:"did_number"`
	CompanyUUID       primitive.ObjectID     `bson:"company_uuid"`
	SiteUUID          primitive.ObjectID     `bson:"site_uuid"`
	ClientUUID        primitive.ObjectID     `bson:"client_uuid"`
	UserUUID          primitive.ObjectID     `bson:"user_uuid"`
	ForwardCallAction map[string]interface{} `bson:"forward_call_actions"`
	DeletedAt         *time.Time             `bson:"deleted_at"`
}

type companyNumberDocument struct {
	DBName string `bson:"db_name"`
}

type aiUserDocument struct {
	ID          primitive.ObjectID `bson:"_id"`
	AIUserID    string             `bson:"ai_user_id"`
	APIKey      string             `bson:"api_key"`
	CompanyUUID primitive.ObjectID `bson:"company_uuid"`
}

func (d *DS) numberLookup(number string) (datastore.Number, error) {
	n := datastore.Number{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	// Normalize the number - try with and without + prefix
	normalizedNumber := strings.TrimPrefix(number, "+")

	// Query with explicit $and to combine $or and deleted_at conditions
	numberQuery := bson.M{
		"$and": []bson.M{
			{
				"$or": []bson.M{
					{"did_number": normalizedNumber},
					{"did_number": "+" + normalizedNumber},
				},
			},
			{"deleted_at": nil},
		},
	}
	var numDoc numberDocument
	err := d.database.Collection("did_numbers").FindOne(ctx, numberQuery).Decode(&numDoc)
	if err != nil {
		return n, err
	}

	// Get company db_name by joining with companies collection
	var company companyNumberDocument
	err = d.database.Collection("companies").FindOne(ctx, bson.M{
		"_id": numDoc.CompanyUUID,
	}).Decode(&company)
	if err != nil {
		d.logger.Error("error looking up company for number", zap.Error(err))
		return n, err
	}

	// Map to Number structure
	n.Uuid = objectIDToString(numDoc.UUID)
	n.Number = numDoc.Number
	n.CompanyID = objectIDToString(numDoc.CompanyUUID)
	siteID := objectIDToString(numDoc.SiteUUID)
	clientID := objectIDToString(numDoc.ClientUUID)
	n.Domain = strings.TrimPrefix(company.DBName, d.databasePrefix) + "." + d.baseDomain
	userID := objectIDToString(numDoc.UserUUID)
	n.SiteID = sql.NullString{String: siteID, Valid: siteID != ""}
	n.ClientID = sql.NullString{String: clientID, Valid: clientID != ""}
	n.UserID = sql.NullString{String: userID, Valid: userID != ""}

	// Lookup AI user by company_uuid to get ai_user_id and api_key
	var aiUser aiUserDocument
	err = d.database.Collection("ai_users").FindOne(ctx, bson.M{
		"company_uuid": numDoc.CompanyUUID,
	}).Decode(&aiUser)
	if err == nil {
		// AI user found, populate the fields
		n.AIUserID = sql.NullString{String: aiUser.AIUserID, Valid: aiUser.AIUserID != ""}
		n.APIKey = sql.NullString{String: aiUser.APIKey, Valid: aiUser.APIKey != ""}
	} else if err != mongo.ErrNoDocuments {
		// Log error only if it's not "no documents found"
		d.logger.Error("error looking up ai user", zap.Error(err))
	}
	// If no AI user found, AIUserID and APIKey remain empty (their default state)

	if numDoc.ForwardCallAction != nil {
		// Convert map to JSON bytes then unmarshal to struct
		// This respects the json tags in the struct definitions
		jsonBytes, err := json.Marshal(numDoc.ForwardCallAction)
		if err != nil {
			d.logger.Error("cannot marshal forward call action to JSON", zap.Error(err))
		} else {
			if err := json.Unmarshal(jsonBytes, &n.ForwardCallAction); err != nil {
				d.logger.Error("cannot unmarshal forward call action", zap.Error(err))
			}
		}
	}

	return n, nil
}

func (d *DS) NumberLookup(number string) (datastore.Number, bool) {
	n, err := d.numberLookup(number)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			d.logger.Debug("number not found", zap.String("number", number))
			return n, false
		}
		d.logger.Error("error looking up number", zap.Error(err))
		return n, false
	}
	return n, true
}
