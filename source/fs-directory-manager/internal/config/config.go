package config

import (
	"github.com/spf13/viper"
)

const (
	mysqlDSNEnvKey                  = "MYSQL_DSN"
	httpListenAddrEnvKey            = "HTTP_LISTEN_ADDR"
	dbDataDirectoryEnvKey           = "DB_DATA_DIRECTORY"
	httpExternalAddrEnvKey          = "HTTP_EXTERNAL_ADDR"
	templatesDirectoryEnvKey        = "TEMPLATES_DIRECTORY"
	recordingPathEnvKey             = "RECORDING_PATH"
	defaultVoicemailExtensionEnvKey = "DEFAULT_VOICEMAIL_EXTENSION"
	defaultCallTimeoutEnvKey        = "DEFAULT_CALL_TIMEOUT"
	mongoDBURIEnvKey                = "MONGODB_URI"
	mongoDBDatabaseEnvKey           = "MONGODB_DATABASE"
	datastoreModeEnvKey             = "DATASTORE_MODE" // mysql or mongodb
	databasePrefixEnvKey            = "DATABASE_PREFIX"
	baseDomainEnvKey                = "BASE_DOMAIN"
)

type Config struct {
	MySQL struct {
		DSN string
	}
	MongoDB struct {
		URI      string
		Database string
	}
	Datastore struct {
		Mode string // "mysql" or "mongodb"
	}
	BadgerDB struct {
		Directory string
	}
	HTTPListenAddr            string
	HTTPExternalAddr          string
	TemplatesDir              string
	RecordingPath             string
	DefaultVoicemailExtension string
	DefaultCallTimeout        int32
	DefaultTrunk              string
	DatabasePrefix            string
	BaseDomain                string
}

func LoadConfig() Config {
	c := Config{}

	viper.SetDefault(datastoreModeEnvKey, "mysql")
	viper.BindEnv(datastoreModeEnvKey)
	c.Datastore.Mode = viper.GetString(datastoreModeEnvKey)

	viper.SetDefault(mysqlDSNEnvKey, "")
	viper.BindEnv(mysqlDSNEnvKey)
	c.MySQL.DSN = viper.GetString(mysqlDSNEnvKey)

	viper.SetDefault(mongoDBURIEnvKey, "mongodb://localhost:27017")
	viper.BindEnv(mongoDBURIEnvKey)
	c.MongoDB.URI = viper.GetString(mongoDBURIEnvKey)

	viper.SetDefault(mongoDBDatabaseEnvKey, "admin")
	viper.BindEnv(mongoDBDatabaseEnvKey)
	c.MongoDB.Database = viper.GetString(mongoDBDatabaseEnvKey)

	viper.SetDefault(dbDataDirectoryEnvKey, "./tmp")
	viper.BindEnv(dbDataDirectoryEnvKey)
	c.BadgerDB.Directory = viper.GetString(dbDataDirectoryEnvKey)

	viper.SetDefault(httpListenAddrEnvKey, "localhost:9001")
	viper.BindEnv(httpListenAddrEnvKey)
	c.HTTPListenAddr = viper.GetString(httpListenAddrEnvKey)

	viper.SetDefault(httpExternalAddrEnvKey, "")
	viper.BindEnv(httpExternalAddrEnvKey)
	c.HTTPExternalAddr = viper.GetString(httpExternalAddrEnvKey)

	viper.SetDefault(templatesDirectoryEnvKey, "./templates")
	viper.BindEnv(templatesDirectoryEnvKey)
	c.TemplatesDir = viper.GetString(templatesDirectoryEnvKey)

	viper.SetDefault(recordingPathEnvKey, "/temp/raw")
	viper.BindEnv(recordingPathEnvKey)
	c.RecordingPath = viper.GetString(recordingPathEnvKey)

	viper.SetDefault(defaultVoicemailExtensionEnvKey, "*97")
	viper.BindEnv(defaultVoicemailExtensionEnvKey)
	c.DefaultVoicemailExtension = viper.GetString(defaultVoicemailExtensionEnvKey)

	viper.SetDefault(defaultCallTimeoutEnvKey, "30")
	viper.BindEnv(defaultCallTimeoutEnvKey)
	c.DefaultCallTimeout = viper.GetInt32(defaultCallTimeoutEnvKey)

	viper.SetDefault(databasePrefixEnvKey, "")
	viper.BindEnv(databasePrefixEnvKey)
	c.DatabasePrefix = viper.GetString(databasePrefixEnvKey)

	viper.SetDefault(baseDomainEnvKey, "")
	viper.BindEnv(baseDomainEnvKey)
	c.BaseDomain = viper.GetString(baseDomainEnvKey)
	return c
}
