package config

import (
	"github.com/spf13/viper"
)

const (
	httpListenAddrEnvKey      = "HTTP_LISTEN_ADDR"
	dbDataDirectoryEnvKey     = "DB_DATA_DIRECTORY"
	mysqlDSNEnvKey            = "MYSQL_DSN"
	natsNameEnvKey            = "NATS_NAME"
	natsURLEnvKey             = "NATS_URL"
	natsRateDataSubjectEnvKey = "NATS_RATE_DATA_SUBJECT"
	mongoDBURIEnvKey          = "MONGODB_URI"
	mongoDBDatabaseEnvKey     = "MONGODB_DATABASE"
	datastoreModeEnvKey       = "DATASTORE_MODE" // mysql or mongodb
	kamailioDSNEnvKey         = "KAMAILIO_DSN"   // PostgreSQL connection string
)

type Config struct {
	HTTP struct {
		ListenAddr string
	}
	Datastore struct {
		Mode string // "mysql" or "mongodb"
	}
	MySQL struct {
		DSN string
	}
	MongoDB struct {
		URI      string
		Database string
	}
	BadgerDB struct {
		Directory string
	}
	NATS struct {
		Name         string
		URL          string
		RateDataSubj string
	}
	Kamailio struct {
		DSN string // PostgreSQL connection string
	}
}

// LoadConfig is exported
func LoadConfig() Config {
	c := Config{}

	viper.SetDefault(httpListenAddrEnvKey, "")
	viper.BindEnv(httpListenAddrEnvKey)
	c.HTTP.ListenAddr = viper.GetString(httpListenAddrEnvKey)

	viper.SetDefault(datastoreModeEnvKey, "mysql")
	viper.BindEnv(datastoreModeEnvKey)
	c.Datastore.Mode = viper.GetString(datastoreModeEnvKey)

	viper.SetDefault(dbDataDirectoryEnvKey, "./tmp")
	viper.BindEnv(dbDataDirectoryEnvKey)
	c.BadgerDB.Directory = viper.GetString(dbDataDirectoryEnvKey)

	viper.SetDefault(mysqlDSNEnvKey, "")
	viper.BindEnv(mysqlDSNEnvKey)
	c.MySQL.DSN = viper.GetString(mysqlDSNEnvKey)

	viper.SetDefault(mongoDBURIEnvKey, "")
	viper.BindEnv(mongoDBURIEnvKey)
	c.MongoDB.URI = viper.GetString(mongoDBURIEnvKey)

	viper.SetDefault(mongoDBDatabaseEnvKey, "")
	viper.BindEnv(mongoDBDatabaseEnvKey)
	c.MongoDB.Database = viper.GetString(mongoDBDatabaseEnvKey)

	viper.SetDefault(natsNameEnvKey, "call-manager-api")
	viper.BindEnv(natsNameEnvKey)
	c.NATS.Name = viper.GetString(natsNameEnvKey)

	viper.SetDefault(natsURLEnvKey, "")
	viper.BindEnv(natsURLEnvKey)
	c.NATS.URL = viper.GetString(natsURLEnvKey)

	viper.SetDefault(natsRateDataSubjectEnvKey, "rate.lookup")
	viper.BindEnv(natsRateDataSubjectEnvKey)
	c.NATS.RateDataSubj = viper.GetString(natsRateDataSubjectEnvKey)

	viper.SetDefault(kamailioDSNEnvKey, "user=kamailio password=kamailio host=localhost port=5432 dbname=kamailio sslmode=disable")
	viper.BindEnv(kamailioDSNEnvKey)
	c.Kamailio.DSN = viper.GetString(kamailioDSNEnvKey)

	return c
}
