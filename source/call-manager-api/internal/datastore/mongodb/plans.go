package mongodb

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.uber.org/zap"
)

type carrierRef struct {
	Label string `bson:"label"`
	Value string `bson:"value"`
}

type planDocument struct {
	UUID             string       `bson:"uuid"`
	CallCarriersUUID []carrierRef `bson:"call_carriers_uuid"`
	OutboundRateCard string       `bson:"outbound_ratecard_uuid"`
}

type countryDocument struct {
	CountryName     string `bson:"country_name" json:"country_name"`
	CountryPrefix   string `bson:"country_prefix" json:"country_prefix"`
	CountryCodeISO2 string `bson:"country_code_iso2" json:"country_code_iso2"`
	CountryCodeISO3 string `bson:"country_code_iso3" json:"country_code_iso3"`
}

type companyDocument struct {
	PlanUUID         interface{}       `bson:"plan_uuid"`
	AllowCountry     []countryDocument `bson:"allow_country"`
	CallDuration     int32             `bson:"call_duration"`
	CallDurationUsed int32             `bson:"call_duration_used"`
	Amount           float64           `bson:"amount"`
	Credit           float64           `bson:"credits"`
}

func countriesJSON(preferred []countryDocument) string {
	selected := preferred

	if len(selected) == 0 {
		return ""
	}

	jsonBytes, err := json.Marshal(selected)
	if err != nil {
		return ""
	}

	return string(jsonBytes)
}

func (d *DS) planLookup(planUuid string, companyUuid string) (datastore.Plan, error) {
	p := datastore.Plan{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	// Convert UUIDs to ObjectID
	companyOid, companyErr := primitive.ObjectIDFromHex(companyUuid)
	planOid, planErr := primitive.ObjectIDFromHex(planUuid)

	if companyErr != nil || planErr != nil {
		d.logger.Error("Failed to convert to ObjectID",
			zap.String("companyUuid", companyUuid),
			zap.String("planUuid", planUuid),
			zap.Error(companyErr),
			zap.Error(planErr))
		return p, fmt.Errorf("invalid ObjectID format")
	}

	// First, get the plan details (like MySQL: SELECT p.uuid, p.call_carriers_uuid, p.outbound_ratecard_uuid FROM plans)
	planCollection := d.db.Collection("plans")
	planFilter := bson.M{"_id": planOid}

	var planDoc planDocument
	err := planCollection.FindOne(ctx, planFilter).Decode(&planDoc)
	if err != nil {
		d.logger.Error("Plan FindOne failed",
			zap.Error(err),
			zap.String("plan_id", planOid.Hex()))
		return p, err
	}

	fmt.Printf("planDoc: %v\n", planDoc)

	companyCollection := d.db.Collection("companies")
	companyFilter := bson.M{
		"_id":        companyOid,
		"plan_uuid":  planOid,
		"deleted_at": nil,
	}
	fmt.Printf("companyFilter: %v\n", companyFilter)
	var companyDoc companyDocument
	err = companyCollection.FindOne(ctx, companyFilter).Decode(&companyDoc)
	if err != nil {
		d.logger.Error("Company FindOne failed",
			zap.Error(err),
			zap.String("_id", companyOid.Hex()),
			zap.String("plan_uuid", planOid.Hex()))
		return p, err
	}
	fmt.Printf("companyDoc: %v\n", companyDoc)
	// Combine data from both collections (like MySQL SELECT result)
	p.Uuid = planDoc.UUID
	p.OutRateCard = planDoc.OutboundRateCard

	// Convert carrier references to Carriers struct
	p.Carriers = make([]datastore.Carriers, len(planDoc.CallCarriersUUID))
	for i, carrier := range planDoc.CallCarriersUUID {
		p.Carriers[i] = datastore.Carriers{
			Uuid: carrier.Value,
		}
	}

	p.AllowedCountries = countriesJSON(companyDoc.AllowCountry)

	p.CallDuration = companyDoc.CallDuration
	p.CallDurationUsed = companyDoc.CallDurationUsed
	p.Amount = companyDoc.Amount
	p.Credit = companyDoc.Credit
	return p, nil
}

func (d *DS) PlanLookup(planUuid string, companyUuid string) (datastore.Plan, bool) {
	p, err := d.planLookup(planUuid, companyUuid)
	if err != nil {
		d.logger.Error("could not select plan", zap.Error(err), zap.String("planUuid", planUuid), zap.String("companyUuid", companyUuid))
		return p, false
	}
	return p, true
}

func (d *DS) planViaCompanyLookup(companyUuid string) (datastore.Plan, error) {
	p := datastore.Plan{}

	ctx, cancel := context.WithTimeout(d.ctx, 5*time.Second)
	defer cancel()

	// Convert companyUuid to ObjectID
	companyOid, companyErr := primitive.ObjectIDFromHex(companyUuid)
	if companyErr != nil {
		d.logger.Error("Failed to convert companyUuid to ObjectID",
			zap.String("companyUuid", companyUuid),
			zap.Error(companyErr))
		return p, fmt.Errorf("invalid ObjectID format")
	}

	// Get the company details to find plan_uuid
	companyCollection := d.db.Collection("companies")
	companyFilter := bson.M{
		"_id":        companyOid,
		"deleted_at": nil,
	}

	var companyDoc companyDocument
	err := companyCollection.FindOne(ctx, companyFilter).Decode(&companyDoc)
	if err != nil {
		d.logger.Error("Company FindOne failed",
			zap.Error(err),
			zap.String("_id", companyOid.Hex()))
		return p, err
	}

	// Extract plan_uuid from company document
	var planOid primitive.ObjectID
	switch v := companyDoc.PlanUUID.(type) {
	case primitive.ObjectID:
		planOid = v
	default:
		d.logger.Error("plan_uuid is not an ObjectID", zap.Any("plan_uuid", companyDoc.PlanUUID))
		return p, fmt.Errorf("invalid plan_uuid type")
	}

	// Get the plan details
	planCollection := d.db.Collection("plans")
	planFilter := bson.M{"_id": planOid}

	var planDoc planDocument
	err = planCollection.FindOne(ctx, planFilter).Decode(&planDoc)
	if err != nil {
		d.logger.Error("Plan FindOne failed",
			zap.Error(err),
			zap.String("plan_id", planOid.Hex()))
		return p, err
	}

	// Combine data from both collections
	p.Uuid = planDoc.UUID
	p.OutRateCard = planDoc.OutboundRateCard

	// Convert carrier references to Carriers struct
	p.Carriers = make([]datastore.Carriers, len(planDoc.CallCarriersUUID))
	for i, carrier := range planDoc.CallCarriersUUID {
		p.Carriers[i] = datastore.Carriers{
			Uuid: carrier.Value,
		}
	}

	p.AllowedCountries = countriesJSON(companyDoc.AllowCountry)

	p.CallDuration = companyDoc.CallDuration
	p.CallDurationUsed = companyDoc.CallDurationUsed
	p.Amount = companyDoc.Amount
	p.Credit = companyDoc.Credit
	return p, nil
}

func (d *DS) PlanViaCompanyLookup(companyUuid string) (datastore.Plan, bool) {
	p, err := d.planViaCompanyLookup(companyUuid)
	if err != nil {
		d.logger.Error("could not select plan via company", zap.Error(err), zap.String("companyUuid", companyUuid))
		return p, false
	}
	return p, true
}
