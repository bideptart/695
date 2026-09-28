package badger

import (
	"encoding/json"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"github.com/dgraph-io/badger/v3"
	"go.uber.org/zap"
)

type KeyStruct struct {
	key     string `db:"key"`
	version string `db:"version"`
	meta    string `db:"meta"`
}

func (d DS) SelectByExtension(extension string) []datastore.SIPUser {
	d.logger.Info("scanning extension", zap.String("extension", extension))
	p := []datastore.SIPUser{}
	err := d.db.View(func(txn *badger.Txn) error {
		opts := badger.DefaultIteratorOptions
		opts.PrefetchSize = 10
		it := txn.NewIterator(opts)
		defer it.Close()
		for it.Rewind(); it.Valid(); it.Next() {
			err := it.Item().Value(func(v []byte) error {
				s := datastore.SIPUser{}
				err := json.Unmarshal(v, &s)
				if err != nil {
					return err
				}
				item := it.Item()
				if strings.HasPrefix(string(item.Key()), extension) || extension == "" { // select all if domain is empty
					p = append(p, s)
				}
				return nil
			})
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		d.logger.Error("could not scan by extension", zap.String("extension", extension), zap.Error(err))
	}
	return p
}

func (d DS) InsertUser(n datastore.SIPUser, key string) error {
	b, err := json.Marshal(n)
	if err != nil {
		return err
	}
	d.logger.Debug("inserting data", zap.String("key", key))
	return d.db.Update(func(txn *badger.Txn) error {
		return txn.Set([]byte(key), b)
	})
}

func (d DS) DeleteUser(key string) error {
	d.logger.Debug("deleting data", zap.String("key", key))
	return d.db.Update(func(txn *badger.Txn) error {
		return txn.Delete([]byte(key))
	})
}
