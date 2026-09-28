package asr

import (
	"encoding/json"

	"go.uber.org/zap"
)

// TranscriptionResult holds the output from any provider
type TranscriptionResult struct {
	Speaker     []map[string]interface{} `json:"speaker"`
	SpeakerWord string                   `json:"speaker_word"`
	Summary     string                   `json:"summary"`
	Keywords    string                   `json:"keywords"`
	Sentiment   string                   `json:"sentiment"`
	RawResponse []byte                   `json:"-"`
}

// TranscriptionProvider is the interface all providers must implement
type TranscriptionProvider interface {
	// Transcribe transcribes audio and returns formatted result
	Transcribe(audioFilePath string, logger *zap.Logger) (*TranscriptionResult, error)
	// Name returns the provider name
	Name() string
}

// ProviderFactory creates the appropriate provider based on config
type ProviderFactory struct {
	provider string
	deepgram TranscriptionProvider
	azure    TranscriptionProvider
	logger   *zap.Logger
}

// NewProviderFactory creates a factory with configured providers
func NewProviderFactory(providerName string, deepgramAPIKey string, azureAPIKey string, azureRegion string, logger *zap.Logger) *ProviderFactory {
	return &ProviderFactory{
		provider: providerName,
		deepgram: nil,
		azure:    NewAzureProvider(azureAPIKey, azureRegion),
		logger:   logger,
	}
}

// GetProvider returns the active provider based on config
func (pf *ProviderFactory) GetProvider() TranscriptionProvider {
	switch pf.provider {
	case "azure":
		return pf.azure
	case "deepgram":
		fallthrough
	default:
		return pf.deepgram
	}
}

// SetProvider allows runtime switching of providers
func (pf *ProviderFactory) SetProvider(name string) {
	pf.provider = name
}

// MarshalResult converts a TranscriptionResult to JSON bytes
func MarshalResult(result *TranscriptionResult) ([]byte, error) {
	return json.Marshal(result)
}
