package badger

import (
	"context"

	"bitbucket.org/mycountrymobile/call-manager-api/internal/datastore"
)

func (d DS) SetPlanCache(n datastore.Plan, key string) {
	d.cache.Set(key, n)
	// if !ok {
	// 	return false
	// }
	// return ok
}

func (d DS) GetPlanCache(key string) (datastore.Plan, bool) {
	x, ok := d.cache.Get(key)
	if !ok {
		return datastore.Plan{}, false
	}
	return x.(datastore.Plan), ok
}

func (d DS) Count() int {
	count := d.cache.Count()
	return count
}

func (d DS) Purge(ctx context.Context) (int, bool) {
	count := d.cache.Count()
	d.cache.Purge()
	return count, true
}

func (d DS) Remove(key string) bool {
	return true
}
