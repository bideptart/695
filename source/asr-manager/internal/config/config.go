package config

import (
	"github.com/spf13/viper"
)

const (
	mysqlDSNEnvKey          = "MYSQL_DSN"
	dbDataDirectoryEnvKey   = "DB_DATA_DIRECTORY"
	asrJsonPathEnvKey       = "ASR_JSON_PATH"
	asrrecordPathEnvKey     = "ASR_RECORD_PATH"
	asrTranscriptPathEnvKey = "ASR_TRANSCRIPT_PATH"
	asrProcessedPathEnvKey  = "ASR_PROCESSED_PATH"
	httpListenAddrEnvKey    = "HTTP_LISTEN_ADDR"
	jwtSecretKey            = "JWT_SECRET_KEY"
	deepgramAPIKeyEnvKey    = "DEEPGRAM_API_KEY"
	asrProviderEnvKey       = "ASR_PROVIDER"
	azureAPIKeyEnvKey       = "AZURE_API_KEY"
	azureRegionEnvKey       = "AZURE_REGION"
	azureLanguageEndpoint   = "AZURE_LANGUAGE_ENDPOINT"
	azureLanguageKey        = "AZURE_LANGUAGE_KEY"
	azureLanguageAPIVersion = "AZURE_LANGUAGE_API_VERSION"
	privatecallsecretEnvKey = "PRIVATE_CALL_SECRET"
)

type Config struct {
	ASRJsonPath               string
	ASRRecordPath             string
	ASRTranscriptpath         string
	ASRProcessedPath          string
	DefaultVoicemailExtension string
	DefaultCallTimeout        int32
	HTTPListenAddr            string
	JWTSecretKey              string
	DeepgramAPIKey            string
	ASRProvider               string
	AzureAPIKey               string
	AzureRegion               string
	AzureLanguageEndpoint     string
	AzureLanguageKey          string
	AzureLanguageAPIVersion   string
	PrivateCallSecret         string
}

func LoadConfig() Config {
	c := Config{}

	viper.SetDefault(httpListenAddrEnvKey, "localhost:9004")
	viper.BindEnv(httpListenAddrEnvKey)
	c.HTTPListenAddr = viper.GetString(httpListenAddrEnvKey)

	viper.SetDefault(asrJsonPathEnvKey, "")
	viper.BindEnv(asrJsonPathEnvKey)
	c.ASRJsonPath = viper.GetString(asrJsonPathEnvKey)

	viper.SetDefault(asrrecordPathEnvKey, "")
	viper.BindEnv(asrrecordPathEnvKey)
	c.ASRRecordPath = viper.GetString(asrrecordPathEnvKey)

	viper.SetDefault(asrTranscriptPathEnvKey, "")
	viper.BindEnv(asrTranscriptPathEnvKey)
	c.ASRTranscriptpath = viper.GetString(asrTranscriptPathEnvKey)

	viper.SetDefault(asrProcessedPathEnvKey, "")
	viper.BindEnv(asrProcessedPathEnvKey)
	c.ASRProcessedPath = viper.GetString(asrProcessedPathEnvKey)

	viper.SetDefault(jwtSecretKey, "")
	viper.BindEnv(jwtSecretKey)
	c.JWTSecretKey = viper.GetString(jwtSecretKey)

	viper.SetDefault(deepgramAPIKeyEnvKey, "")
	viper.BindEnv(deepgramAPIKeyEnvKey)
	c.DeepgramAPIKey = viper.GetString(deepgramAPIKeyEnvKey)

	viper.SetDefault(asrProviderEnvKey, "azure")
	viper.BindEnv(asrProviderEnvKey)
	c.ASRProvider = viper.GetString(asrProviderEnvKey)

	viper.SetDefault(azureAPIKeyEnvKey, "")
	viper.BindEnv(azureAPIKeyEnvKey)
	c.AzureAPIKey = viper.GetString(azureAPIKeyEnvKey)

	viper.SetDefault(azureRegionEnvKey, "eastus2")
	viper.BindEnv(azureRegionEnvKey)
	c.AzureRegion = viper.GetString(azureRegionEnvKey)

	viper.SetDefault(azureLanguageEndpoint, "")
	viper.BindEnv(azureLanguageEndpoint)
	c.AzureLanguageEndpoint = viper.GetString(azureLanguageEndpoint)

	viper.SetDefault(azureLanguageKey, "")
	viper.BindEnv(azureLanguageKey)
	c.AzureLanguageKey = viper.GetString(azureLanguageKey)

	viper.SetDefault(azureLanguageAPIVersion, "2025-01-01-preview")
	viper.BindEnv(azureLanguageAPIVersion)
	c.AzureLanguageAPIVersion = viper.GetString(azureLanguageAPIVersion)

	viper.SetDefault(privatecallsecretEnvKey, "")
	viper.BindEnv(privatecallsecretEnvKey)
	c.PrivateCallSecret = viper.GetString(privatecallsecretEnvKey)
	return c
}
