package badger

import (
	"context"

	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
)

// func (d DS) ExpireCallbackCache(k string, n datastore.Number) bool {
// 	if n.CreatedTime.Before(time.Now().Add(-d.expire)) {
// 		// put some condition to check expiration
// 		d.logger.Info("HTTP Response expireCallbackCache")

//			return true
//		}
//		return false
//	}
func (d DS) SetCache(n datastore.XML, key string) {
	d.cache.Set(key, n)
	// if !ok {
	// 	return datastore.XML{}, false
	// }
	// return x.(datastore.XML), ok
}

func (d DS) GetCache(key string) (datastore.XML, bool) {
	x, ok := d.cache.Get(key)
	if !ok {
		return datastore.XML{}, false
	}
	return x.(datastore.XML), ok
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
