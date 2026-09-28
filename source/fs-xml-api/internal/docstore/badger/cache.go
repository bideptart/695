package badger

import (
	"context"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d DS) SetCache(n datastore.XML, key string) {
	d.cache.Set(key, n)
}

func (d DS) SetUserCache(n datastore.SIPUser, key string) {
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

func (d DS) SetDbCache(n datastore.DomainInfo, key string) {
	d.cache.Set(key, n)
}

func (d DS) GetDbCache(key string) (datastore.DomainInfo, bool) {
	x, ok := d.cache.Get(key)
	if !ok {
		return datastore.DomainInfo{}, false
	}
	return x.(datastore.DomainInfo), ok
}

func (d DS) GetUserCache(key string) (datastore.SIPUser, bool) {
	x, ok := d.cache.Get(key)
	if !ok {
		return datastore.SIPUser{}, false
	}
	return x.(datastore.SIPUser), ok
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
