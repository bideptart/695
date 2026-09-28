package mongodb

import (
	"context"
	"encoding/json"
	"time"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo"
	"go.uber.org/zap"
)

type clientDocument struct {
	UUID            primitive.ObjectID     `bson:"_id"`
	Name            string                 `bson:"name"`
	Extension       string                 `bson:"extension"`
	Domain          string                 `bson:"domain"`
	CompanyUUID     interface{}            `bson:"company_uuid"`
	RoutingStrategy string                 `bson:"routing_strategy"`
	Skills          []string               `bson:"skills"`
	Settings        map[string]interface{} `bson:"settings"`
	DeletedAt       *time.Time             `bson:"deleted_at"`
}

func (d *DS) clientLookup(client, domain string) (datastore.ClientInfoData, error) {
	c := datastore.ClientInfoData{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	var clientDoc clientDocument
	filter := bson.M{
		"domain":     domain,
		"deleted_at": nil,
	}

	orConditions := bson.A{
		bson.M{"extension": client},
	}

	if clientObjectID, err := primitive.ObjectIDFromHex(client); err == nil {
		orConditions = append(orConditions, bson.M{"_id": clientObjectID})
	}

	filter["$or"] = orConditions

	err := d.database.Collection("clients").FindOne(ctx, filter).Decode(&clientDoc)

	if err != nil {
		return c, err
	}

	// Map to ClientInfoData structure
	c.Uuid = objectIDToString(clientDoc.UUID)
	c.Name = clientDoc.Name
	c.Exten = clientDoc.Extension
	c.Domain = clientDoc.Domain
	// Handle company_uuid as both ObjectID and string formats
	switch v := clientDoc.CompanyUUID.(type) {
	case primitive.ObjectID:
		c.CompanyUuid = objectIDToString(v)
	case string:
		c.CompanyUuid = v
	default:
		c.CompanyUuid = ""
	}
	if clientDoc.Settings != nil {
		if jsonBytes, err := json.Marshal(clientDoc.Settings); err != nil {
			d.logger.Error("cannot marshal client settings", zap.Error(err))
		} else if err := json.Unmarshal(jsonBytes, &c.ClientSettings); err != nil {
			d.logger.Error("cannot unmarshal client settings", zap.Error(err))
		}
	}

	// Production data may store routing_strategy/skills at the queue root instead of under settings.
	if c.ClientSettings.RoutingStrategy == "" && clientDoc.RoutingStrategy != "" {
		c.ClientSettings.RoutingStrategy = clientDoc.RoutingStrategy
	}
	if len(c.ClientSettings.Skills) == 0 && len(clientDoc.Skills) > 0 {
		c.ClientSettings.Skills = clientDoc.Skills
	}

	return c, nil
}

func (d *DS) ClientLookup(client, domain string) (datastore.ClientInfoData, bool) {
	c, err := d.clientLookup(client, domain)
	if err != nil {
		if err == mongo.ErrNoDocuments {
			d.logger.Debug("client not found", zap.String("client", client), zap.String("domain", domain))
			return c, false
		}
		d.logger.Error("error looking up client", zap.Error(err))
		return c, false
	}
	return c, true
}
