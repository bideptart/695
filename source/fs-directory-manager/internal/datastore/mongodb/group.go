package mongodb

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.uber.org/zap"
)

func requestedUserVariants(user string) (string, []string) {
	switch {
	case strings.HasSuffix(user, "_web"):
		return strings.TrimSuffix(user, "_web"), []string{"_web"}
	case strings.HasSuffix(user, "_hw"):
		return strings.TrimSuffix(user, "_hw"), []string{"_hw"}
	default:
		return user, []string{"", "_web", "_hw"}
	}
}

func (d DS) usergroupLookup(user string, domain string, variants []string) ([]datastore.SIPUser, error) {
	p := []datastore.SIPUser{}
	uniquename := d.databasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)

	d.logger.Debug("MongoDB usergroupLookup",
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
			return p, err
		}
		return p, err
	}

	fmt.Printf("company: %v\n", company)

	// Convert company ID string to ObjectID
	companyOID, err := primitive.ObjectIDFromHex(company.ID)
	if err != nil {
		d.logger.Error("failed to convert company ID to ObjectID",
			zap.String("company_id", company.ID),
			zap.Error(err))
		return p, err
	}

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
		return p, err
	}
	defer cursor.Close(ctx)

	if !cursor.Next(ctx) {
		return p, mongo.ErrNoDocuments
	}

	var userDoc User
	if err := cursor.Decode(&userDoc); err != nil {
		return p, err
	}

	s := datastore.SIPUser{}
	for _, ut := range variants {
		if ut == "" {
			s.Exten = userDoc.Extension
		} else {
			s.Exten = userDoc.Extension + ut
		}

		s.UniqueCode = userDoc.UUID
		s.CallerName = strings.TrimSpace(userDoc.FirstName + " " + userDoc.LastName)
		s.OwnerID = userDoc.CompanyUUID
		s.CallTimeout = DefaultCallTimeout
		s.Domain = domain
		p = append(p, s)
	}

	return p, nil
}

func (d DS) UserGroupLookup(user string, domain string) ([]datastore.SIPUser, bool) {
	var err error
	d.logger.Info("User Group Lookup", zap.String("domain", domain), zap.String("User", user))

	baseUser, variants := requestedUserVariants(user)

	p, err := d.usergroupLookup(baseUser, domain, variants)
	if err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			d.logger.Info("user data not found", zap.String("user", baseUser), zap.String("domain", domain))
			return p, false
		}
		d.logger.Error("could not select user data", zap.Error(err))
		return p, false
	}
	return p, true
}
