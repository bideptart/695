package config

import (
	"github.com/spf13/viper"
)

const (
	mysqlDSNEnvKey                  = "MYSQL_DSN"
	httpListenAddrEnvKey            = "HTTP_LISTEN_ADDR"
	dbDataDirectoryEnvKey           = "DB_DATA_DIRECTORY"
	httpExternalAddrEnvKey          = "HTTP_EXTERNAL_ADDR"
	httpMediaAddrEnvKey             = "HTTP_MEDIA_ADDR"
	templatesDirectoryEnvKey        = "TEMPLATES_DIRECTORY"
	recordingPathEnvKey             = "RECORDING_PATH"
	defaultVoicemailExtensionEnvKey = "DEFAULT_VOICEMAIL_EXTENSION"
	defaultTrunkEnvKey              = "DEFAULT_TRUNK"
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
	BadgerDB struct {
		Directory string
	}
	Datastore struct {
		Mode       string // "mysql" or "mongodb"
		DBPrefix   string // Database prefix for multi-tenant
		BaseDomain string // Base domain to strip from tenant domains
	}
	HTTPListenAddr            string
	HTTPExternalAPIAddr       string
	HTTPMediaAPIAddr          string
	TemplatesDir              string
	RecordingPath             string
	DefaultVoicemailExtension string
	DefaultTrunk              string
}

func LoadConfig() Config {
	c := Config{}

	viper.SetDefault(mysqlDSNEnvKey, "")
	viper.BindEnv(mysqlDSNEnvKey)
	c.MySQL.DSN = viper.GetString(mysqlDSNEnvKey)

	viper.SetDefault(dbDataDirectoryEnvKey, "./tmp")
	viper.BindEnv(dbDataDirectoryEnvKey)
	c.BadgerDB.Directory = viper.GetString(dbDataDirectoryEnvKey)

	viper.SetDefault(httpListenAddrEnvKey, "localhost:9000")
	viper.BindEnv(httpListenAddrEnvKey)
	c.HTTPListenAddr = viper.GetString(httpListenAddrEnvKey)

	viper.SetDefault(httpExternalAddrEnvKey, "")
	viper.BindEnv(httpExternalAddrEnvKey)
	c.HTTPExternalAPIAddr = viper.GetString(httpExternalAddrEnvKey)

	viper.SetDefault(httpMediaAddrEnvKey, "")
	viper.BindEnv(httpMediaAddrEnvKey)
	c.HTTPMediaAPIAddr = viper.GetString(httpMediaAddrEnvKey)

	viper.SetDefault(templatesDirectoryEnvKey, "./templates")
	viper.BindEnv(templatesDirectoryEnvKey)
	c.TemplatesDir = viper.GetString(templatesDirectoryEnvKey)

	viper.SetDefault(recordingPathEnvKey, "/temp/raw")
	viper.BindEnv(recordingPathEnvKey)
	c.RecordingPath = viper.GetString(recordingPathEnvKey)

	viper.SetDefault(defaultVoicemailExtensionEnvKey, "*97")
	viper.BindEnv(defaultVoicemailExtensionEnvKey)
	c.DefaultVoicemailExtension = viper.GetString(defaultVoicemailExtensionEnvKey)

	viper.SetDefault(defaultTrunkEnvKey, "")
	viper.BindEnv(defaultTrunkEnvKey)
	c.DefaultTrunk = viper.GetString(defaultTrunkEnvKey)

	// MongoDB configuration
	viper.SetDefault(mongoDBURIEnvKey, "")
	viper.BindEnv(mongoDBURIEnvKey)
	c.MongoDB.URI = viper.GetString(mongoDBURIEnvKey)

	viper.SetDefault(mongoDBDatabaseEnvKey, "ucaas")
	viper.BindEnv(mongoDBDatabaseEnvKey)
	c.MongoDB.Database = viper.GetString(mongoDBDatabaseEnvKey)

	// Datastore mode configuration
	viper.SetDefault(datastoreModeEnvKey, "mysql")
	viper.BindEnv(datastoreModeEnvKey)
	c.Datastore.Mode = viper.GetString(datastoreModeEnvKey)

	viper.SetDefault(databasePrefixEnvKey, "mcm")
	viper.BindEnv(databasePrefixEnvKey)
	c.Datastore.DBPrefix = viper.GetString(databasePrefixEnvKey)

	viper.SetDefault(baseDomainEnvKey, "mycountrymobile.com")
	viper.BindEnv(baseDomainEnvKey)
	c.Datastore.BaseDomain = viper.GetString(baseDomainEnvKey)

	return c
}
