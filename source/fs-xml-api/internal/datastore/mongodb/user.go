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

// MongoDB user document structure
type userDocument struct {
	UUID           primitive.ObjectID     `bson:"_id"`
	SiteUUID       primitive.ObjectID     `bson:"site_uuid"`
	ClientUUID     primitive.ObjectID     `bson:"client_uuid"`
	Extension      string                 `bson:"extension"`
	CompanyUUID    primitive.ObjectID     `bson:"company_uuid"`
	FirstName      string                 `bson:"first_name"`
	LastName       string                 `bson:"last_name"`
	CallerID       string                 `bson:"caller_id"`
	Status         string                 `bson:"status"`
	Settings       map[string]interface{} `bson:"settings"`
	Greetings      map[string]interface{} `bson:"greetings"`
	CallForwarding map[string]interface{} `bson:"call_forwarding"`
	SocketStatus   string                 `bson:"socket_status"`
	Role           string                 `bson:"role"`
	DeletedAt      *time.Time             `bson:"deleted_at"`
}

type companyDocument struct {
	ID           primitive.ObjectID `bson:"_id"`
	PlanUUID     primitive.ObjectID `bson:"plan_uuid"`
	Amount       float64            `bson:"amount"`
	CallDuration int                `bson:"call_duration"`
	DBName       string             `bson:"db_name"`
}

func (d *DS) userLookup(extension string, domain string) (datastore.UserInfo, error) {
	c := datastore.UserInfo{}
	uniquename := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()
	// First, find the company by db_name
	var company companyDocument
	err := d.database.Collection("companies").FindOne(ctx, bson.M{
		"db_name": uniquename,
	}).Decode(&company)
	if err != nil {
		return c, err
	}

	// Then find the user
	var user userDocument
	userQuery := bson.M{"extension": extension, "company_uuid": company.ID, "deleted_at": nil}
	err = d.database.Collection("users").FindOne(ctx, userQuery).Decode(&user)
	if err != nil {
		return c, err
	}

	// Map MongoDB document to UserInfo
	c.Uuid = objectIDToString(user.UUID)
	siteID := objectIDToString(user.SiteUUID)
	ClientID := objectIDToString(user.ClientUUID)
	c.SiteID = sql.NullString{String: siteID, Valid: siteID != ""}
	c.ClientID = sql.NullString{String: ClientID, Valid: ClientID != ""}
	c.Exten = user.Extension
	companyUUID := objectIDToString(user.CompanyUUID)
	c.CompanyUuid = sql.NullString{String: companyUUID, Valid: companyUUID != ""}
	clientUUID := objectIDToString(user.ClientUUID)
	c.ClientID = sql.NullString{String: clientUUID, Valid: clientUUID != ""}
	siteUUID := objectIDToString(user.SiteUUID)
	c.SiteID = sql.NullString{String: siteUUID, Valid: siteUUID != ""}
	c.Name = user.FirstName + " " + user.LastName
	c.CallerID = sql.NullString{String: user.CallerID, Valid: user.CallerID != ""}
	planUUID := objectIDToString(company.PlanUUID)
	c.PlanUuid = sql.NullString{String: planUUID, Valid: planUUID != ""}
	c.CallCredit = company.Amount
	c.FreeMins = company.CallDuration
	c.Status = user.Status
	c.SocketStatus = sql.NullString{String: user.SocketStatus, Valid: user.SocketStatus != ""}

	// Parse JSON-like fields from maps using JSON marshaling to respect json tags
	if user.Settings != nil {
		if jsonBytes, err := json.Marshal(user.Settings); err != nil {
			d.logger.Error("cannot marshal user settings", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.UserSetting); err != nil {
			d.logger.Error("cannot unmarshal user settings", zap.Error(err))
		}
	}
	if user.Greetings != nil {
		if jsonBytes, err := json.Marshal(user.Greetings); err != nil {
			d.logger.Error("cannot marshal greetings", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.Media); err != nil {
			d.logger.Error("cannot unmarshal greetings", zap.Error(err))
		}
	}
	if user.CallForwarding != nil {
		if jsonBytes, err := json.Marshal(user.CallForwarding); err != nil {
			d.logger.Error("cannot marshal call forwarding", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.CallSetting); err != nil {
			d.logger.Error("cannot unmarshal call forwarding", zap.Error(err))
		}
	}

	return c, nil
}

func (d *DS) userLookupByAccountCode(accountCode string, domain string) (datastore.UserInfo, error) {
	c := datastore.UserInfo{}
	uniquename := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)
	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	// First, find the company
	var company companyDocument
	err := d.database.Collection("companies").FindOne(ctx, bson.M{
		"db_name": uniquename,
	}).Decode(&company)
	if err != nil {
		return c, err
	}

	// Convert accountCode to ObjectID
	userObjectID, err := primitive.ObjectIDFromHex(accountCode)
	if err != nil {
		d.logger.Error("invalid accountCode", zap.String("accountCode", accountCode), zap.Error(err))
		return c, err
	}

	// Find user by _id
	var user userDocument
	err = d.database.Collection("users").FindOne(ctx, bson.M{
		"_id":          userObjectID,
		"company_uuid": company.ID,
		"deleted_at":   nil,
	}).Decode(&user)
	if err != nil {
		return c, err
	}

	// Map to UserInfo (same as above)
	c.Uuid = objectIDToString(user.UUID)
	siteID := objectIDToString(user.SiteUUID)
	c.SiteID = sql.NullString{String: siteID, Valid: siteID != ""}
	c.Exten = user.Extension
	companyUUID := objectIDToString(user.CompanyUUID)
	c.CompanyUuid = sql.NullString{String: companyUUID, Valid: companyUUID != ""}
	clientUUID := objectIDToString(user.ClientUUID)
	c.ClientID = sql.NullString{String: clientUUID, Valid: clientUUID != ""}
	siteUUID := objectIDToString(user.SiteUUID)
	c.SiteID = sql.NullString{String: siteUUID, Valid: siteUUID != ""}
	c.Name = user.FirstName + " " + user.LastName
	c.CallerID = sql.NullString{String: user.CallerID, Valid: user.CallerID != ""}
	planUUID := objectIDToString(company.PlanUUID)
	c.PlanUuid = sql.NullString{String: planUUID, Valid: planUUID != ""}
	c.CallCredit = company.Amount
	c.FreeMins = company.CallDuration
	c.Status = user.Status

	if user.Settings != nil {
		if jsonBytes, err := json.Marshal(user.Settings); err != nil {
			d.logger.Error("cannot marshal user settings", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.UserSetting); err != nil {
			d.logger.Error("cannot unmarshal user settings", zap.Error(err))
		}
	}
	if user.Greetings != nil {
		if jsonBytes, err := json.Marshal(user.Greetings); err != nil {
			d.logger.Error("cannot marshal greetings", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.Media); err != nil {
			d.logger.Error("cannot unmarshal greetings", zap.Error(err))
		}
	}
	if user.CallForwarding != nil {
		if jsonBytes, err := json.Marshal(user.CallForwarding); err != nil {
			d.logger.Error("cannot marshal call forwarding", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.CallSetting); err != nil {
			d.logger.Error("cannot unmarshal call forwarding", zap.Error(err))
		}
	}

	return c, nil
}

func (d *DS) userLookupByCompanyUuid(companyUuid string) (datastore.UserInfo, error) {
	c := datastore.UserInfo{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	// Convert companyUuid string to ObjectID
	companyObjectID, err := primitive.ObjectIDFromHex(companyUuid)
	if err != nil {
		d.logger.Error("invalid companyUuid", zap.String("companyUuid", companyUuid), zap.Error(err))
		return c, err
	}

	// Use aggregation pipeline with $lookup to join users and companies
	pipeline := bson.A{
		bson.M{
			"$match": bson.M{
				"company_uuid": companyObjectID,
				"role":         "ADMIN",
				"deleted_at":   nil,
			},
		},
		bson.M{
			"$lookup": bson.M{
				"from":         "companies",
				"localField":   "company_uuid",
				"foreignField": "_id",
				"as":           "company",
			},
		},
		bson.M{
			"$limit": 1,
		},
	}

	cursor, err := d.database.Collection("users").Aggregate(ctx, pipeline)
	if err != nil {
		return c, err
	}
	defer cursor.Close(ctx)

	type userWithCompany struct {
		User    userDocument      `bson:"inline"`
		Company []companyDocument `bson:"company"`
	}

	var result userWithCompany
	if !cursor.Next(ctx) {
		return c, mongo.ErrNoDocuments
	}

	if err := cursor.Decode(&result); err != nil {
		return c, err
	}

	user := result.User
	var company companyDocument
	if len(result.Company) > 0 {
		company = result.Company[0]
	}

	// Map to UserInfo
	c.Uuid = objectIDToString(user.UUID)
	c.Exten = user.Extension
	companyUUID := objectIDToString(user.CompanyUUID)
	c.CompanyUuid = sql.NullString{String: companyUUID, Valid: companyUUID != ""}
	clientUUID := objectIDToString(user.ClientUUID)
	c.ClientID = sql.NullString{String: clientUUID, Valid: clientUUID != ""}
	siteUUID := objectIDToString(user.SiteUUID)
	c.SiteID = sql.NullString{String: siteUUID, Valid: siteUUID != ""}
	c.Name = user.FirstName + " " + user.LastName
	c.CallerID = sql.NullString{String: user.CallerID, Valid: user.CallerID != ""}
	planUUID := objectIDToString(company.PlanUUID)
	c.PlanUuid = sql.NullString{String: planUUID, Valid: planUUID != ""}
	c.CallCredit = company.Amount
	c.FreeMins = company.CallDuration
	c.Status = user.Status

	if user.Settings != nil {
		if jsonBytes, err := json.Marshal(user.Settings); err != nil {
			d.logger.Error("cannot marshal user settings", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.UserSetting); err != nil {
			d.logger.Error("cannot unmarshal user settings", zap.Error(err))
		}
	}
	if user.Greetings != nil {
		if jsonBytes, err := json.Marshal(user.Greetings); err != nil {
			d.logger.Error("cannot marshal greetings", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.Media); err != nil {
			d.logger.Error("cannot unmarshal greetings", zap.Error(err))
		}
	}
	if user.CallForwarding != nil {
		if jsonBytes, err := json.Marshal(user.CallForwarding); err != nil {
			d.logger.Error("cannot marshal call forwarding", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.CallSetting); err != nil {
			d.logger.Error("cannot unmarshal call forwarding", zap.Error(err))
		}
	}

	return c, nil
}

func (d *DS) UserLookup(user string, domain string) (datastore.UserInfo, bool) {
	c, err := d.userLookup(user, domain)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			d.logger.Debug("user not found", zap.String("user", user), zap.String("domain", domain))
			return c, false
		}
		d.logger.Error("error looking up user", zap.Error(err), zap.String("user", user), zap.String("domain", domain))
		return c, false
	}
	return c, true
}

func (d *DS) UserLookupByAccountCode(accountCode string, domain string) (datastore.UserInfo, bool) {
	c, err := d.userLookupByAccountCode(accountCode, domain)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return c, false
		}
		d.logger.Error("error looking up user by account code", zap.Error(err))
		return c, false
	}
	return c, true
}

func (d *DS) UserLookupByCompanyUuid(companyUuid string) (datastore.UserInfo, bool) {
	c, err := d.userLookupByCompanyUuid(companyUuid)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			return c, false
		}
		d.logger.Error("error looking up user by company uuid", zap.Error(err))
		return c, false
	}
	return c, true
}
