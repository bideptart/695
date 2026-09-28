package config

import (
	"github.com/spf13/viper"
)

const (
	httpListenAddrEnvKey         = "HTTP_LISTEN_ADDR"
	datastoreModeEnvKey          = "DATASTORE_MODE" // "mysql" or "mongodb"
	mysqlDSNEnvKey               = "MYSQL_DSN"
	mongoDBURIEnvKey             = "MONGODB_URI"
	mongoDBDatabaseEnvKey        = "MONGODB_DATABASE"
	natsNameEnvKey               = "NATS_NAME"
	natsURLEnvKey                = "NATS_URL"
	natsSIPUserDataSubjectEnvKey = "NATS_SIP_USER_DATA_SUBJECT"
	tenantDatabasePrefixEnvKey   = "DATABASE_PREFIX"
	baseDomainEnvKey             = "BASE_DOMAIN"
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
	NATS struct {
		Name            string
		URL             string
		SIPUserDataSubj string
	}
	TenantDatabasePrefix string
	BaseDomain           string
}

// LoadConfig is exported
func LoadConfig() Config {
	c := Config{}

	viper.SetDefault(httpListenAddrEnvKey, ":8081")
	viper.BindEnv(httpListenAddrEnvKey)
	c.HTTP.ListenAddr = viper.GetString(httpListenAddrEnvKey)

	viper.SetDefault(datastoreModeEnvKey, "mysql")
	viper.BindEnv(datastoreModeEnvKey)
	c.Datastore.Mode = viper.GetString(datastoreModeEnvKey)

	viper.SetDefault(mysqlDSNEnvKey, "")
	viper.BindEnv(mysqlDSNEnvKey)
	c.MySQL.DSN = viper.GetString(mysqlDSNEnvKey)

	viper.SetDefault(mongoDBURIEnvKey, "mongodb://localhost:27017")
	viper.BindEnv(mongoDBURIEnvKey)
	c.MongoDB.URI = viper.GetString(mongoDBURIEnvKey)

	viper.SetDefault(mongoDBDatabaseEnvKey, "")
	viper.BindEnv(mongoDBDatabaseEnvKey)
	c.MongoDB.Database = viper.GetString(mongoDBDatabaseEnvKey)

	viper.SetDefault(natsNameEnvKey, "sip-user-data-api")
	viper.BindEnv(natsNameEnvKey)
	c.NATS.Name = viper.GetString(natsNameEnvKey)

	viper.SetDefault(natsURLEnvKey, "127.0.0.1:4222")
	viper.BindEnv(natsURLEnvKey)
	c.NATS.URL = viper.GetString(natsURLEnvKey)

	viper.SetDefault(natsSIPUserDataSubjectEnvKey, "sipuserdata")
	viper.BindEnv(natsSIPUserDataSubjectEnvKey)
	c.NATS.SIPUserDataSubj = viper.GetString(natsSIPUserDataSubjectEnvKey)

	viper.SetDefault(tenantDatabasePrefixEnvKey, "")
	viper.BindEnv(tenantDatabasePrefixEnvKey)
	c.TenantDatabasePrefix = viper.GetString(tenantDatabasePrefixEnvKey)

	viper.SetDefault(baseDomainEnvKey, "")
	viper.BindEnv(baseDomainEnvKey)
	c.BaseDomain = viper.GetString(baseDomainEnvKey)

	return c
}
