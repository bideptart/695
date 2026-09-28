package mongodb

import (
	"context"
	"time"

	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.uber.org/zap"
)

type carrierDocument struct {
	ID           primitive.ObjectID `bson:"_id"`
	Name         string             `bson:"name"`
	SellRateCard primitive.ObjectID `bson:"ratecard_uuid"`
	Codecs       string             `bson:"allow_codecs"`
	IP           string             `bson:"host_ip_outbound"`
	AddPrefix    string             `bson:"add_prefix"`
	RemovePrefix interface{}        `bson:"remove_prefix"` // can be null
	Status       string             `bson:"status"`
}

func (d *DS) carrierLookup(carrierUuid string) (datastore.Carriers, error) {
	c := datastore.Carriers{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	collection := d.db.Collection("providers")

	// Try to find by _id if it's a valid ObjectID, otherwise search by name or other string field
	var filter bson.M
	if oid, err := primitive.ObjectIDFromHex(carrierUuid); err == nil {
		filter = bson.M{"_id": oid}
	} else {
		// Assume carrierUuid is stored in name or another field
		// Since the document doesn't have uuid field, we'll try name
		filter = bson.M{"name": carrierUuid}
	}

	var doc carrierDocument
	err := collection.FindOne(ctx, filter).Decode(&doc)
	if err != nil {
		d.logger.Error("FindOne failed",
			zap.Error(err),
			zap.Any("filter", filter),
			zap.String("carrierUuid", carrierUuid))
		return c, err
	}

	c.Uuid = carrierUuid
	c.SellRateCard = doc.SellRateCard.Hex()
	c.Codecs = doc.Codecs
	c.IP = doc.IP
	c.CallLimit = "" // Not in MongoDB schema
	c.AddPrefix = doc.AddPrefix

	// Handle nullable remove_prefix
	if doc.RemovePrefix != nil {
		if str, ok := doc.RemovePrefix.(string); ok {
			c.RemovePrefix = str
		}
	}

	return c, nil
}

func (d *DS) CarrierLookup(carrierUuid string) (datastore.Carriers, bool) {
	c, err := d.carrierLookup(carrierUuid)
	if err != nil {
		d.logger.Error("could not select carrier", zap.Error(err), zap.String("carrierUuid", carrierUuid))
		return c, false
	}
	return c, true
}
