package main

import (
	"bitbucket.org/capanicus/monorepo/shared/log"
	"bitbucket.org/capanicus/monorepo/shared/probes"
	"bitbucket.org/mycountrymobile-voice/asr-manager/internal/asr"
	"bitbucket.org/mycountrymobile-voice/asr-manager/internal/config"
	"bitbucket.org/mycountrymobile-voice/asr-manager/internal/serverhttp"
	"go.uber.org/zap"
)

func main() {
	c := config.LoadConfig()
	logger := log.New()
	logger.Debug("debug enabled")

	err := probes.New()
	if err != nil {
		logger.Fatal("could not setup error probes", zap.Error(err))
	}
	providerFactory := asr.NewProviderFactory(c.ASRProvider, c.DeepgramAPIKey, c.AzureAPIKey, c.AzureRegion, logger)
	provider := providerFactory.GetProvider()
	logger.Info("Initialized transcription provider", zap.String("provider", provider.Name()))

	if err := asr.New(
		[]byte(c.JWTSecretKey),
		c.ASRJsonPath,
		c.ASRRecordPath,
		c.ASRTranscriptpath,
		c.ASRProcessedPath,
		c.AzureLanguageEndpoint,
		c.AzureLanguageKey,
		c.AzureLanguageAPIVersion,
		provider,
		c.PrivateCallSecret,
		logger,
	); err != nil {
		logger.Fatal("could not setup asr watcher", zap.Error(err))
	}

	err = serverhttp.ListenAndServe(c.HTTPListenAddr, c.ASRJsonPath, logger)
	if err != nil {
		logger.Fatal("could not setup http server", zap.Error(err))
	}
}
