package badger

import (
	"github.com/dgraph-io/badger/v3"
	"go.uber.org/zap"
)

type DB struct {
	db     *badger.DB
	logger *zap.Logger
}

func New(directory string, logger *zap.Logger) (*DB, error) {
	db, err := badger.Open(badger.DefaultOptions(directory))
	if err != nil {
		logger.Error("Failed to open badger", zap.Error(err))
		return nil, err
	}
	logger.Info("Connected to BadgerDB", zap.String("directory", directory))
	return &DB{db: db, logger: logger}, nil
}

func (b *DB) Close() error {
	return b.db.Close()
}
