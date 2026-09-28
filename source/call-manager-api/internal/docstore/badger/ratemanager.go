package badger

// func (d DS) SelectByDomain(domain string) []docstore.CallState {
// 	d.logger.Debug("scanning domain", zap.String("domain", domain))
// 	p := []docstore.CallState{}
// 	err := d.db.View(func(txn *badger.Txn) error {
// 		opts := badger.DefaultIteratorOptions
// 		opts.PrefetchSize = 10
// 		it := txn.NewIterator(opts)
// 		defer it.Close()
// 		for it.Rewind(); it.Valid(); it.Next() {
// 			err := it.Item().Value(func(v []byte) error {
// 				c := docstore.CallState{}
// 				err := json.Unmarshal(v, &c)
// 				if err != nil {
// 					return err
// 				}
// 				if c.FromRealm == domain || domain == "" { // select all if domain is empty
// 					p = append(p, c)
// 				}
// 				return nil
// 			})
// 			if err != nil {
// 				return err
// 			}
// 		}
// 		return nil
// 	})
// 	if err != nil {
// 		d.logger.Error("could not scan by domain", zap.String("domain", domain), zap.Error(err))
// 	}
// 	return p
// }

// func (d DS) SelectByPresenceID(presenceID string) (docstore.CallState, bool) {
// 	p := docstore.CallState{}
// 	presenceFound := false
// 	err := d.db.View(func(txn *badger.Txn) error {
// 		it := txn.NewIterator(badger.DefaultIteratorOptions)
// 		defer it.Close()
// 		prefix := []byte(presenceID)
// 		for it.Seek(prefix); it.ValidForPrefix(prefix); it.Next() {
// 			item := it.Item()
// 			err := item.Value(func(v []byte) error {
// 				err := json.Unmarshal(v, &p)
// 				if err != nil {
// 					return err
// 				}
// 				d.logger.Debug("presence found", zap.String("id", p.ID), zap.String("presenceID", p.PresenceID))
// 				presenceFound = true
// 				return nil
// 			})
// 			if err != nil {
// 				return err
// 			}
// 		}
// 		return nil
// 	})
// 	if err != nil {
// 		d.logger.Error("could scan presence id", zap.String("presenceID", p.PresenceID), zap.Error(err))
// 		return p, presenceFound
// 	}
// 	return p, presenceFound
// }

// func (d DS) SelectByCreatedTime(r time.Time) []docstore.CallState {
// 	d.logger.Debug("running SelectByCreatedTime")
// 	p := []docstore.CallState{}
// 	err := d.db.View(func(txn *badger.Txn) error {
// 		opts := badger.DefaultIteratorOptions
// 		opts.PrefetchSize = 10
// 		it := txn.NewIterator(opts)
// 		defer it.Close()
// 		for it.Rewind(); it.Valid(); it.Next() {
// 			err := it.Item().Value(func(v []byte) error {
// 				c := docstore.CallState{}
// 				err := json.Unmarshal(v, &c)
// 				if err != nil {
// 					return err
// 				}
// 				if c.CreatedTime.Before(r) {
// 					p = append(p, c)
// 				}
// 				return nil
// 			})
// 			if err != nil {
// 				return err
// 			}
// 		}
// 		return nil
// 	})
// 	if err != nil {
// 		d.logger.Error("could not scan by created time", zap.Error(err))
// 	}
// 	return p
// }

// func (d DS) SelectByUpdatedTime(r time.Time) []docstore.CallState {
// 	d.logger.Debug("running SelectByUpdatedTime")
// 	p := []docstore.CallState{}
// 	err := d.db.View(func(txn *badger.Txn) error {
// 		opts := badger.DefaultIteratorOptions
// 		opts.PrefetchSize = 10
// 		it := txn.NewIterator(opts)
// 		defer it.Close()
// 		for it.Rewind(); it.Valid(); it.Next() {
// 			err := it.Item().Value(func(v []byte) error {
// 				c := docstore.CallState{}
// 				err := json.Unmarshal(v, &c)
// 				if err != nil {
// 					return err
// 				}
// 				if c.UpdatedTime.Before(r) {
// 					p = append(p, c)
// 				}
// 				return nil
// 			})
// 			if err != nil {
// 				return err
// 			}
// 		}
// 		return nil
// 	})
// 	if err != nil {
// 		d.logger.Error("could not scan by updated time", zap.Error(err))
// 	}
// 	return p
// }

// func (d DS) InsertPlan(p datastore.Plan) error {
// 	b, err := json.Marshal(p)
// 	if err != nil {
// 		return err
// 	}
// 	key := fmt.Sprintf("%s:%s", p.PresenceID, p.ID)
// 	d.logger.Debug("inserting data", zap.String("key", key))
// 	return d.db.Update(func(txn *badger.Txn) error {
// 		return txn.Set([]byte(key), b)
// 	})
// }

// func (d DS) DeletePlan(p datastore.Plan) error {
// 	key := fmt.Sprintf("%s:%s", p.PresenceID, p.ID)
// 	d.logger.Debug("deleting data", zap.String("key", key))
// 	return d.db.Update(func(txn *badger.Txn) error {
// 		return txn.Delete([]byte(key))
// 	})
// }
