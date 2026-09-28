package docstore

import (
	"bitbucket.org/capanicus/ucaas-directory-manager/internal/datastore"
)

type DS interface {
	SelectByDomain(domain string) []datastore.XML
	SetCache(n datastore.XML, keyval string)
	GetCache(key string) (datastore.XML, bool)
	Insert(p datastore.XML, keyval string) error
	Delete(keyval string) error
	Close()
}
