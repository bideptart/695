package mysql

import (
	"database/sql"

	_ "github.com/go-sql-driver/mysql"
	"go.uber.org/zap"
)

type DS struct {
	db             *sql.DB
	logger         *zap.Logger
	databasePrefix string
	baseDomain     string
}

func New(dsn string, databasePrefix string, baseDomain string, logger *zap.Logger) (*DS, error) {
	var err error
	d := &DS{
		logger:         logger,
		databasePrefix: databasePrefix,
		baseDomain:     baseDomain,
	}
	s, err := sql.Open("mysql", dsn)
	if err != nil {
		return d, err
	}
	d.db = s
	return d, nil
}

func (d *DS) Close() {
	d.db.Close()
}
