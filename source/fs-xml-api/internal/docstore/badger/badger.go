package badger

import (
	"errors"
	"time"

	"github.com/ReneKroon/ttlcache"
	"github.com/dgraph-io/badger/v3"
	"go.uber.org/zap"
)

// DS implements the interface
type DS struct {
	db     *badger.DB
	logger *zap.Logger
	cache  *ttlcache.Cache
	// update time.Duration
	// expire time.Duration
}

// runGC runs GC for badger
func (d *DS) runGC() error {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			d.logger.Debug("running badger gc")
			err := d.db.RunValueLogGC(0.7)
			if err != nil && !errors.Is(err, badger.ErrNoRewrite) {
				d.logger.Error("could not run badger gc", zap.Error(err))
			}
		}
	}
}

// New sets up a new badger db
func New(dir string, logger *zap.Logger) (*DS, error) {
	var err error
	cache := ttlcache.NewCache()
	d := &DS{
		logger: logger,
		cache:  cache,
	}
	opts := badger.DefaultOptions(dir)
	d.db, err = badger.Open(opts)
	if err != nil {
		return d, err
	}
	go d.runGC()
	logger.Info("initialized badger in directory", zap.String("dir", dir))
	return d, nil
}

// Close terminates the db connnection
func (d *DS) Close() {
	d.db.Close()
}
