package mongodb

import (
	"context"
	"errors"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.uber.org/zap"
)

type User struct {
	Extension   string `bson:"extension"`
	UUID        string `bson:"uuid"`
	FirstName   string `bson:"first_name"`
	LastName    string `bson:"last_name"`
	CallerID    string `bson:"caller_id"`
	CompanyUUID string `bson:"company_uuid"`
}

type Company struct {
	ID     string `bson:"_id"`
	DBName string `bson:"db_name"`
}

func (d DS) sipUserLookup(user string, domain string, ut string) (datastore.SIPUser, error) {
	s := datastore.SIPUser{}
	uniquename := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)

	d.logger.Debug("MongoDB sipUserLookup",
		zap.String("user", user),
		zap.String("domain", domain),
		zap.String("databasePrefix", d.databasePrefix),
		zap.String("baseDomain", d.baseDomain),
		zap.String("uniquename", uniquename))

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// First, find the company
	companiesCollection := d.db.Collection("companies")
	var company Company
	err := companiesCollection.FindOne(ctx, bson.M{"db_name": uniquename}).Decode(&company)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return s, err
		}
		return s, err
	}

	// Convert company ID string to ObjectID
	companyOID, err := primitive.ObjectIDFromHex(company.ID)
	if err != nil {
		d.logger.Error("failed to convert company ID to ObjectID",
			zap.String("company_id", company.ID),
			zap.Error(err))
		return s, err
	}

	// Convert company ID string to ObjectID
	companyOID, err = primitive.ObjectIDFromHex(company.ID)
	if err != nil {
		d.logger.Error("failed to convert company ID to ObjectID",
			zap.String("company_id", company.ID),
			zap.Error(err))
		return s, err
	}

	// Then, find the user
	usersCollection := d.db.Collection("users")
	pipeline := mongo.Pipeline{
		bson.D{bson.E{Key: "$match", Value: bson.D{
			bson.E{Key: "extension", Value: user},
			bson.E{Key: "company_uuid", Value: companyOID},
		}}},
		bson.D{bson.E{Key: "$limit", Value: 1}},
	}

	cursor, err := usersCollection.Aggregate(ctx, pipeline)
	if err != nil {
		return s, err
	}
	defer cursor.Close(ctx)

	if !cursor.Next(ctx) {
		return s, mongo.ErrNoDocuments
	}

	var userDoc User
	if err := cursor.Decode(&userDoc); err != nil {
		return s, err
	}

	if ut != "" {
		s.Exten = ut + userDoc.Extension
	} else {
		s.Exten = userDoc.Extension
	}

	s.UniqueCode = userDoc.UUID
	s.CallerID = userDoc.CallerID
	s.CallerName = strings.TrimSpace(userDoc.FirstName + " " + userDoc.LastName)
	s.OwnerID = userDoc.CompanyUUID
	s.CallTimeout = DefaultCallTimeout
	return s, nil
}

func (d DS) UserLookup(user string, domain string) (datastore.SIPUser, bool) {
	//  Check for user type and remove suffixes _web, _hw
	ut := ""

	// Remove _web or _hw suffix if exists
	if strings.HasSuffix(user, "_web") {
		user = strings.TrimSuffix(user, "_web")
		ut = "web"
	} else if strings.HasSuffix(user, "_hw") {
		user = strings.TrimSuffix(user, "_hw")
		ut = "hw"
	}

	c, err := d.sipUserLookup(user, domain, ut)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			d.logger.Info("user data not found", zap.String("user", user), zap.String("office id", domain))
			return c, false
		}
		d.logger.Error("could not select data", zap.Error(err))
		return c, false
	}
	d.logger.Debug("checking for WebRTC user", zap.String("user", user), zap.String("office id", domain))
	if ut == "hw" {
		d.logger.Debug("detected hardware Phone for user", zap.String("user", user), zap.String("domain", domain))
		c.WebRTC = false
	} else {
		c.WebRTC = true
	}

	return c, true
}
