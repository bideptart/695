package config

import (
	"github.com/spf13/viper"
)

const (
	mongoDBURIEnvKey        = "MONGODB_URI"
	mongoDBDatabaseEnvKey   = "MONGODB_DATABASE"
	databasePrefixEnvKey    = "DATABASE_PREFIX"
	baseDomainEnvKey        = "BASE_DOMAIN"
	natsURLEnvKey           = "NATS_URL"
	httpListenAddrEnvKey    = "HTTP_LISTEN_ADDR"
	jwtSecretKeyEnvKey      = "JWT_SECRET_KEY"
	httpExternalAddrEnvKey  = "HTTP_EXTERNAL_ADDR"
	privateCallSecretEnvKey = "PRIVATE_CALL_SECRET"
	contactActivityEnvKey   = "CONTACT_ACTIVITY_ENABLED"
	cdrWebhookEnabledEnvKey = "CDR_WEBHOOK_ENABLED"
	cdrWebhookAddrEnvKey    = "CDR_WEBHOOK_HTTP_EXTERNAL_ADDR"
)

type Config struct {
	HTTPListenAddr    string
	JWTSecretKey      string
	DatabasePrefix    string
	BaseDomain        string
	PrivateCallSecret string

	MongoDB struct {
		URI      string
		Database string
	}

	NATS struct {
		URL string
	}

	ContactActivity struct {
		Enabled          bool
		HTTPExternalAddr string
	}

	CDRWebhook struct {
		Enabled          bool
		HTTPExternalAddr string
	}
}

func LoadConfig() Config {
	cfg := Config{}

	viper.AutomaticEnv()

	viper.SetDefault(httpListenAddrEnvKey, ":8080")
	viper.SetDefault(jwtSecretKeyEnvKey, "your-secret-key")

	viper.SetDefault(mongoDBURIEnvKey, "")
	viper.SetDefault(mongoDBDatabaseEnvKey, "")
	viper.SetDefault(databasePrefixEnvKey, "")
	viper.SetDefault(baseDomainEnvKey, "")

	viper.SetDefault(natsURLEnvKey, "nats://localhost:4222")
	viper.SetDefault(httpExternalAddrEnvKey, "")
	viper.SetDefault(privateCallSecretEnvKey, "")
	viper.SetDefault(contactActivityEnvKey, false)
	viper.SetDefault(cdrWebhookEnabledEnvKey, false)
	viper.SetDefault(cdrWebhookAddrEnvKey, "")

	cfg.HTTPListenAddr = viper.GetString(httpListenAddrEnvKey)
	cfg.JWTSecretKey = viper.GetString(jwtSecretKeyEnvKey)
	cfg.MongoDB.URI = viper.GetString(mongoDBURIEnvKey)
	cfg.MongoDB.Database = viper.GetString(mongoDBDatabaseEnvKey)
	cfg.DatabasePrefix = viper.GetString(databasePrefixEnvKey)
	cfg.BaseDomain = viper.GetString(baseDomainEnvKey)
	cfg.NATS.URL = viper.GetString(natsURLEnvKey)
	cfg.ContactActivity.Enabled = viper.GetBool(contactActivityEnvKey)
	cfg.ContactActivity.HTTPExternalAddr = viper.GetString(httpExternalAddrEnvKey)
	cfg.PrivateCallSecret = viper.GetString(privateCallSecretEnvKey)
	cfg.CDRWebhook.Enabled = viper.GetBool(cdrWebhookEnabledEnvKey)
	cfg.CDRWebhook.HTTPExternalAddr = viper.GetString(cdrWebhookAddrEnvKey)

	return cfg
}
