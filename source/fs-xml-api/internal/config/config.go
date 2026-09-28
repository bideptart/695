package config

import (
	"github.com/spf13/viper"
)

const (
	mysqlDSNEnvKey                  = "MYSQL_DSN"
	httpListenAddrEnvKey            = "HTTP_LISTEN_ADDR"
	httpRatesAddrEnvKey             = "HTTP_RATES_ADDR"
	dbDataDirectoryEnvKey           = "DB_DATA_DIRECTORY"
	httpExternalAddrEnvKey          = "HTTP_EXTERNAL_ADDR"
	httpMediaAddrEnvKey             = "HTTP_MEDIA_ADDR"
	templatesDirectoryEnvKey        = "TEMPLATES_DIRECTORY"
	recordingPathEnvKey             = "RECORDING_PATH"
	defaultVoicemailExtensionEnvKey = "DEFAULT_VOICEMAIL_EXTENSION"
	defaultTrunkEnvKey              = "DEFAULT_TRUNK"
	natsNameEnvKey                  = "NATS_NAME"
	natsURLEnvKey                   = "NATS_URL"
	natsCacheSubjectEnvKey          = "NATS_CACHE_EVENT_SUBJECT"
	mongoDBURIEnvKey                = "MONGODB_URI"
	mongoDBDatabaseEnvKey           = "MONGODB_DATABASE"
	datastoreModeEnvKey             = "DATASTORE_MODE" // mysql or mongodb
	databasePrefixEnvKey            = "DATABASE_PREFIX"
	baseDomainEnvKey                = "BASE_DOMAIN"
	kamailioRPCAddrEnvKey           = "KAMAILIO_RPC_ADDR"
	privatecallsecretEnvKey         = "PRIVATE_CALL_SECRET"
	aiExtensionEnvKey               = "AI_EXTENSION"
	aiUrlEnvKey                     = "AI_URL"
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
	NATS struct {
		Name            string
		URL             string
		SIPUserDataSubj string
	}
	HTTPListenAddr            string
	HTTPRatesAPIAddr          string
	HTTPExternalAPIAddr       string
	HTTPMediaAPIAddr          string
	TemplatesDir              string
	RecordingPath             string
	DefaultVoicemailExtension string
	DefaultTrunk              string
	DatabasePrefix            string
	BaseDomain                string
	KamailioRPCAddr           string
	PrivateCallSecret         string
	AIExtension               string
	AIUrl                     string
}

func LoadConfig() Config {
	c := Config{}

	viper.SetDefault(mysqlDSNEnvKey, "")
	viper.BindEnv(mysqlDSNEnvKey)
	c.MySQL.DSN = viper.GetString(mysqlDSNEnvKey)

	viper.SetDefault(mongoDBURIEnvKey, "")
	viper.BindEnv(mongoDBURIEnvKey)
	c.MongoDB.URI = viper.GetString(mongoDBURIEnvKey)

	viper.SetDefault(mongoDBDatabaseEnvKey, "ucaas")
	viper.BindEnv(mongoDBDatabaseEnvKey)
	c.MongoDB.Database = viper.GetString(mongoDBDatabaseEnvKey)

	viper.SetDefault(datastoreModeEnvKey, "mysql")
	viper.BindEnv(datastoreModeEnvKey)
	c.Datastore.Mode = viper.GetString(datastoreModeEnvKey)

	viper.SetDefault(dbDataDirectoryEnvKey, "./tmp")
	viper.BindEnv(dbDataDirectoryEnvKey)
	c.BadgerDB.Directory = viper.GetString(dbDataDirectoryEnvKey)

	viper.SetDefault(httpListenAddrEnvKey, "localhost:9000")
	viper.BindEnv(httpListenAddrEnvKey)
	c.HTTPListenAddr = viper.GetString(httpListenAddrEnvKey)

	viper.SetDefault(httpRatesAddrEnvKey, "")
	viper.BindEnv(httpRatesAddrEnvKey)
	c.HTTPRatesAPIAddr = viper.GetString(httpRatesAddrEnvKey)

	viper.SetDefault(httpExternalAddrEnvKey, "")
	viper.BindEnv(httpExternalAddrEnvKey)
	c.HTTPExternalAPIAddr = viper.GetString(httpExternalAddrEnvKey)

	viper.SetDefault(httpMediaAddrEnvKey, "")
	viper.BindEnv(httpMediaAddrEnvKey)
	c.HTTPMediaAPIAddr = viper.GetString(httpMediaAddrEnvKey)

	viper.SetDefault(templatesDirectoryEnvKey, "./templates")
	viper.BindEnv(templatesDirectoryEnvKey)
	c.TemplatesDir = viper.GetString(templatesDirectoryEnvKey)

	viper.SetDefault(recordingPathEnvKey, "/opt/call-recordings/tmp")
	viper.BindEnv(recordingPathEnvKey)
	c.RecordingPath = viper.GetString(recordingPathEnvKey)

	viper.SetDefault(defaultVoicemailExtensionEnvKey, "*97")
	viper.BindEnv(defaultVoicemailExtensionEnvKey)
	c.DefaultVoicemailExtension = viper.GetString(defaultVoicemailExtensionEnvKey)

	viper.SetDefault(defaultTrunkEnvKey, "")
	viper.BindEnv(defaultTrunkEnvKey)
	c.DefaultTrunk = viper.GetString(defaultTrunkEnvKey)

	viper.SetDefault(natsNameEnvKey, "fs-xml-api")
	viper.BindEnv(natsNameEnvKey)
	c.NATS.Name = viper.GetString(natsNameEnvKey)

	viper.SetDefault(natsURLEnvKey, "")
	viper.BindEnv(natsURLEnvKey)
	c.NATS.URL = viper.GetString(natsURLEnvKey)

	viper.SetDefault(natsCacheSubjectEnvKey, "cacheevents")
	viper.BindEnv(natsCacheSubjectEnvKey)
	c.NATS.SIPUserDataSubj = viper.GetString(natsCacheSubjectEnvKey)

	viper.SetDefault(databasePrefixEnvKey, "")
	viper.BindEnv(databasePrefixEnvKey)
	c.DatabasePrefix = viper.GetString(databasePrefixEnvKey)

	viper.SetDefault(baseDomainEnvKey, "")
	viper.BindEnv(baseDomainEnvKey)
	c.BaseDomain = viper.GetString(baseDomainEnvKey)

	viper.SetDefault(kamailioRPCAddrEnvKey, "")
	viper.BindEnv(kamailioRPCAddrEnvKey)
	c.KamailioRPCAddr = viper.GetString(kamailioRPCAddrEnvKey)

	viper.SetDefault(privatecallsecretEnvKey, "")
	viper.BindEnv(privatecallsecretEnvKey)
	c.PrivateCallSecret = viper.GetString(privatecallsecretEnvKey)

	viper.SetDefault(aiExtensionEnvKey, "bot-live")
	viper.BindEnv(aiExtensionEnvKey)
	c.AIExtension = viper.GetString(aiExtensionEnvKey)

	viper.SetDefault(aiUrlEnvKey, "bot-live")
	viper.BindEnv(aiUrlEnvKey)
	c.AIUrl = viper.GetString(aiUrlEnvKey)
	return c
}
