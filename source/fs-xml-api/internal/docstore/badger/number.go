package badger

import (
	"encoding/json"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"github.com/dgraph-io/badger/v3"
	"go.uber.org/zap"
)

func (d DS) SelectByNumber(number string) (datastore.XML, bool) {
	n := datastore.XML{}
	numberFound := false
	err := d.db.View(func(txn *badger.Txn) error {
		it := txn.NewIterator(badger.DefaultIteratorOptions)
		defer it.Close()
		prefix := []byte(number)
		for it.Seek(prefix); it.ValidForPrefix(prefix); it.Next() {
			item := it.Item()
			err := item.Value(func(v []byte) error {
				err := json.Unmarshal(v, &n)
				if err != nil {
					return err
				}
				d.logger.Debug("number found", zap.String("number", n.Extension))
				numberFound = true
				return nil
			})
			if err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		d.logger.Error("could scan number id", zap.String("number", n.Extension), zap.Error(err))
		return n, numberFound
	}
	return n, numberFound
}

func (d DS) Insert(n datastore.XML, key string) error {
	b, err := json.Marshal(n)
	if err != nil {
		return err
	}
	d.logger.Debug("inserting data", zap.String("key", key))
	return d.db.Update(func(txn *badger.Txn) error {
		return txn.Set([]byte(key), b)
	})
}

func (d DS) Delete(key string) error {
	d.logger.Debug("deleting data", zap.String("key", key))
	return d.db.Update(func(txn *badger.Txn) error {
		return txn.Delete([]byte(key))
	})
}
