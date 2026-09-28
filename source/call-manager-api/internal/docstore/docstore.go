package docstore

import (
	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
)

type DS interface {
	// SelectByDomain(domain string) []datastore.Plan
	// SelectByPresenceID(presenceID string) (CallState, bool)
	// SelectByCreatedTime(updatedTime time.Time) []CallState
	// SelectByUpdatedTime(updatedTime time.Time) []CallState
	// InsertPlan(p datastore.Plan) error
	// DeletePlan(p datastore.Plan) error
	// InsertRateCard(p datastore.RateCard) error
	// DeleteRateCard(p datastore.RateCard) error
	// InsertCarrier(p datastore.Carriers) error
	// DeleteCarrier(p datastore.Carriers) error
	SetPlanCache(n datastore.Plan, keyval string)
	GetPlanCache(key string) (datastore.Plan, bool)
	Close()
}
