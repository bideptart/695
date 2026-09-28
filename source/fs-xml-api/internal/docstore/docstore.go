package docstore

import (
	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

type DS interface {
	// SelectByDomain(domain string) []datastore.XML
	SelectByNumber(number string) (datastore.XML, bool)
	SelectByExtension(extension string) []datastore.SIPUser
	// SelectByCreatedTime(updatedTime time.Time) []datastore.Number
	// SelectByUpdatedTime(updatedTime time.Time) []datastore.Number
	SetCache(n datastore.XML, keyval string)
	GetCache(key string) (datastore.XML, bool)
	SetDbCache(n datastore.DomainInfo, keyval string)
	GetDbCache(key string) (datastore.DomainInfo, bool)
	SetUserCache(n datastore.SIPUser, keyval string)
	GetUserCache(key string) (datastore.SIPUser, bool)
	// ExpireCallbackCache(k string, n datastore.Number)
	Insert(p datastore.XML, keyval string) error
	InsertUser(n datastore.SIPUser, key string) error
	Delete(keyval string) error
	DeleteUser(key string) error
	Close()
}
