package mysql

import (
	"database/sql"
	"time"

	_ "github.com/go-sql-driver/mysql"
	"go.uber.org/zap"
)

type DS struct {
	db     *sql.DB
	logger *zap.Logger
}

func New(dsn string, logger *zap.Logger) (*DS, error) {
	var err error
	d := &DS{
		logger: logger,
	}
	s, err := sql.Open("mysql", dsn)
	if err != nil {
		return d, err
	}
	d.db = s
	d.db.SetConnMaxLifetime(5 * time.Minute)
	return d, nil
}

func (d *DS) Close() {
	d.db.Close()
}
