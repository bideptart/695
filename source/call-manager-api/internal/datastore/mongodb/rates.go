package mongodb

import (
	"context"
	"strconv"
	"time"

	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo/options"
	"go.uber.org/zap"
)

type rateDocument struct {
	ID               primitive.ObjectID `bson:"_id"`
	DialPrefix       string             `bson:"dialprefix"`
	Destination      string             `bson:"destination"`
	Status           string             `bson:"status"`
	Rate             float64            `bson:"rate"`
	BillingBlock     int                `bson:"billingblock"`
	ProgressiveBlock int                `bson:"progressiveblock"`
	Alpha2Code       string             `bson:"alpha2code"`
	RateCardUUID     primitive.ObjectID `bson:"ratecard_uuid"`
}

func (d *DS) ratesLookup(number string, rateCardUuid string) (datastore.RateCard, error) {
	r := datastore.RateCard{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	collection := d.db.Collection("call_rates")

	// Convert rateCardUuid to ObjectID
	rateCardOid, err := primitive.ObjectIDFromHex(rateCardUuid)
	if err != nil {
		d.logger.Error("Failed to convert rateCardUuid to ObjectID",
			zap.String("rateCardUuid", rateCardUuid),
			zap.Error(err))
		return r, err
	}

	// Strip leading + from number if present
	cleanNumber := number
	if len(number) > 0 && number[0] == '+' {
		cleanNumber = number[1:]
	}

	// Build filter to match prefixes from longest to shortest
	prefixes := []string{}
	if len(cleanNumber) >= 4 {
		prefixes = append(prefixes, cleanNumber[0:4])
	}
	if len(cleanNumber) >= 3 {
		prefixes = append(prefixes, cleanNumber[0:3])
	}
	if len(cleanNumber) >= 2 {
		prefixes = append(prefixes, cleanNumber[0:2])
	}
	if len(cleanNumber) >= 1 {
		prefixes = append(prefixes, cleanNumber[0:1])
	}

	filter := bson.M{
		"dialprefix":    bson.M{"$in": prefixes},
		"ratecard_uuid": rateCardOid,
	}

	// Sort by dialprefix descending (longest match first), then by rate ascending (cheapest first)
	opts := options.FindOne().SetSort(bson.D{
		bson.E{Key: "dialprefix", Value: -1},
		bson.E{Key: "rate", Value: 1},
	})

	var doc rateDocument
	err = collection.FindOne(ctx, filter, opts).Decode(&doc)
	if err != nil {
		d.logger.Error("FindOne failed",
			zap.Error(err),
			zap.Any("filter", filter),
			zap.Strings("prefixes", prefixes))
		return r, err
	}

	r.RateID = doc.ID.Hex()
	r.Prefix = doc.DialPrefix
	r.Destination = doc.Destination
	r.Status = doc.Status
	r.Rate = doc.Rate
	r.BillingBlock = strconv.Itoa(doc.BillingBlock)
	r.ProgressiveBlock = strconv.Itoa(doc.ProgressiveBlock)
	r.Alpha2Code = doc.Alpha2Code
	r.Uuid = doc.RateCardUUID.Hex()

	return r, nil
}

func (d *DS) RatesLookup(number string, rateCardUuid string) (datastore.RateCard, bool) {
	r, err := d.ratesLookup(number, rateCardUuid)
	if err != nil {
		d.logger.Error("could not select rates", zap.Error(err),
			zap.String("number", number),
			zap.String("rateCardUuid", rateCardUuid))
		return r, false
	}
	return r, true
}
