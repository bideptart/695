package mongodb

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"bitbucket.org/mycountrymobile/sip-user-data-api/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.uber.org/zap"
)

type user struct {
	UUID      string `bson:"_id"`
	Extension string `bson:"extension"`
	Password  string `bson:"password"`
	Company   struct {
		DBName string `bson:"db_name"`
	} `bson:"company"`
}

func (d DS) sipUserData(username string, domain string) (datastore.SIPUserData, error) {
	c := datastore.SIPUserData{}
	uniquename := d.tenantDatabasePrefix + strings.TrimSuffix(domain, "."+d.baseDomain)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// MongoDB aggregation pipeline to join users and companies
	pipeline := mongo.Pipeline{
		// Match the user by extension first
		{{Key: "$match", Value: bson.D{
			{Key: "extension", Value: username},
			{Key: "deleted_at", Value: nil},
		}}},
		// Lookup company details
		{{Key: "$lookup", Value: bson.D{
			{Key: "from", Value: "companies"},
			{Key: "localField", Value: "company_uuid"},
			{Key: "foreignField", Value: "_id"},
			{Key: "as", Value: "company_details"},
		}}},
		// Unwind company_details with preserveNullAndEmptyArrays
		{{Key: "$unwind", Value: bson.D{
			{Key: "path", Value: "$company_details"},
			{Key: "preserveNullAndEmptyArrays", Value: true},
		}}},
		// Match company db_name
		{{Key: "$match", Value: bson.D{
			{Key: "company_details.db_name", Value: uniquename},
		}}},
		// Project the fields we need
		{{Key: "$project", Value: bson.D{
			{Key: "_id", Value: 1},
			// {Key: "uuid", Value: 1},
			{Key: "extension", Value: 1},
			{Key: "password", Value: 1},
			{Key: "company_details", Value: bson.D{
				{Key: "_id", Value: 1},
				{Key: "db_name", Value: 1},
			}},
		}}},
	}

	// Print the query for debugging

	cursor, err := d.database.Collection("users").Aggregate(ctx, pipeline)
	if err != nil {
		return c, err
	}
	defer cursor.Close(ctx)

	var results []user
	if err = cursor.All(ctx, &results); err != nil {
		return c, err
	}

	if len(results) == 0 {
		return c, mongo.ErrNoDocuments
	}

	r := results[0]
	c.ID = r.UUID
	c.Username = r.Extension
	c.Password = r.Password
	c.Domain = domain

	return c, nil
}

func (d DS) SIPUserData(username string, domain string) (datastore.SIPUserData, bool) {
	if username == "jigasi" {
		r := datastore.SIPUserData{}
		r.ID = "1"
		r.Username = "jigasi"
		r.Password = "ScbeLXPWqpZaJwT2zbwHrL"
		r.Domain = domain
		return r, true
	}

	// Remove _web, _hw, _mobile
	c, err := d.sipUserData(regexp.MustCompile(`[^0-9]+`).ReplaceAllString(username, ""), domain)
	if err != nil {
		if !errors.Is(err, mongo.ErrNoDocuments) {
			d.logger.Error("could not select data", zap.Error(err))
		}
		return c, false
	}
	c.Username = username // reverting back to request
	return c, true
}
