package asr

import (
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"go.uber.org/zap"
)

const azureFastTranscriptionAPIVersion = "2025-10-15"

type azureFastDiarization struct {
	Enabled     bool `json:"enabled"`
	MaxSpeakers int  `json:"maxSpeakers,omitempty"`
}

type azureFastDefinition struct {
	Locales     []string              `json:"locales,omitempty"`
	Channels    []int                 `json:"channels,omitempty"`
	Diarization *azureFastDiarization `json:"diarization,omitempty"`
}

type azureFastCombinedPhrase struct {
	Channel *int   `json:"channel,omitempty"`
	Text    string `json:"text"`
}

type azureFastWord struct {
	Text                 string `json:"text"`
	OffsetMilliseconds   int    `json:"offsetMilliseconds"`
	DurationMilliseconds int    `json:"durationMilliseconds"`
}

type azureFastPhrase struct {
	Channel              *int            `json:"channel,omitempty"`
	Speaker              *int            `json:"speaker,omitempty"`
	OffsetMilliseconds   int             `json:"offsetMilliseconds"`
	DurationMilliseconds int             `json:"durationMilliseconds"`
	Text                 string          `json:"text"`
	Words                []azureFastWord `json:"words,omitempty"`
	Locale               string          `json:"locale,omitempty"`
	Confidence           float64         `json:"confidence,omitempty"`
}

type azureFastResponse struct {
	DurationMilliseconds int                       `json:"durationMilliseconds"`
	CombinedPhrases      []azureFastCombinedPhrase `json:"combinedPhrases"`
	Phrases              []azureFastPhrase         `json:"phrases"`
}

// AzureProvider implements the TranscriptionProvider interface for Azure Speech API.
type AzureProvider struct {
	APIKey string
	Region string
}

// NewAzureProvider creates a new Azure provider instance.
func NewAzureProvider(apiKey, region string) *AzureProvider {
	return &AzureProvider{APIKey: apiKey, Region: region}
}

// Name returns the provider name.
func (ap *AzureProvider) Name() string {
	return "azure"
}

// Transcribe transcribes audio using Azure Fast Transcription API.
func (ap *AzureProvider) Transcribe(audioFilePath string, logger *zap.Logger) (*TranscriptionResult, error) {
	audioFile, err := os.Open(audioFilePath)
	if err != nil {
		logger.Error("error opening audio file for Azure", zap.String("path", audioFilePath), zap.Error(err))
		return nil, err
	}
	defer audioFile.Close()

	fileInfo, err := audioFile.Stat()
	if err != nil {
		logger.Error("error getting file info", zap.Error(err))
		return nil, err
	}

	definition := ap.buildDefinition(audioFilePath, logger)
	definitionJSON, err := json.Marshal(definition)
	if err != nil {
		logger.Error("error marshaling Azure fast transcription definition", zap.Error(err))
		return nil, err
	}

	bodyFile, contentType, contentLength, err := buildMultipartAudioRequestBody(audioFile, filepath.Base(audioFilePath), string(definitionJSON))
	if err != nil {
		logger.Error("error building Azure fast transcription request body", zap.Error(err))
		return nil, err
	}
	defer func() {
		_ = bodyFile.Close()
		_ = os.Remove(bodyFile.Name())
	}()

	url := fmt.Sprintf("https://%s.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=%s", ap.Region, azureFastTranscriptionAPIVersion)
	req, err := http.NewRequest("POST", url, bodyFile)
	if err != nil {
		logger.Error("error creating Azure fast transcription request", zap.Error(err))
		return nil, err
	}

	req.Header.Set("Ocp-Apim-Subscription-Key", ap.APIKey)
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Accept", "application/json")
	req.ContentLength = contentLength

	logger.Info("calling Azure Speech API",
		zap.String("url", url),
		zap.Int64("file_size", fileInfo.Size()),
		zap.String("mode", "fast_transcription"))

	client := &http.Client{Timeout: 30 * time.Minute}
	resp, err := client.Do(req)
	if err != nil {
		logger.Error("error sending request to Azure API", zap.Error(err))
		return nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		logger.Error("error reading Azure response", zap.Error(err))
		return nil, err
	}

	logger.Info("Azure API response", zap.Int("status_code", resp.StatusCode), zap.ByteString("body", body))

	if resp.StatusCode != http.StatusOK {
		logger.Error("Azure API returned error",
			zap.Int("status_code", resp.StatusCode),
			zap.ByteString("response", body))
		return nil, fmt.Errorf("azure API error: %d - %s", resp.StatusCode, string(body))
	}

	var azureResp azureFastResponse
	if err := json.Unmarshal(body, &azureResp); err != nil {
		logger.Error("error parsing Azure fast transcription response", zap.Error(err))
		return nil, err
	}

	result := ap.transformToResult(azureResp)
	result.RawResponse = body
	logger.Info("Azure transcription successful", zap.String("file", audioFilePath))
	return result, nil
}

func (ap *AzureProvider) buildDefinition(audioFilePath string, logger *zap.Logger) azureFastDefinition {
	definition := azureFastDefinition{
		Locales: []string{"en-US"},
	}

	if strings.EqualFold(filepath.Ext(audioFilePath), ".wav") {
		channels, err := getWavChannelCount(audioFilePath)
		if err == nil && channels >= 2 {
			definition.Channels = []int{0, 1}
			return definition
		}
		if err != nil && logger != nil {
			logger.Warn("azure fast transcription: unable to determine wav channel count; defaulting to diarization",
				zap.String("audio", audioFilePath),
				zap.Error(err))
		}
	}

	definition.Diarization = &azureFastDiarization{
		Enabled:     true,
		MaxSpeakers: 2,
	}
	return definition
}

func buildMultipartAudioRequestBody(audioFile *os.File, fileName string, definition string) (*os.File, string, int64, error) {
	tmpFile, err := os.CreateTemp("", "azure-fast-transcription-*.multipart")
	if err != nil {
		return nil, "", 0, err
	}

	writer := multipart.NewWriter(tmpFile)
	if err := writer.WriteField("definition", definition); err != nil {
		tmpFile.Close()
		os.Remove(tmpFile.Name())
		return nil, "", 0, err
	}

	part, err := writer.CreateFormFile("audio", fileName)
	if err != nil {
		tmpFile.Close()
		os.Remove(tmpFile.Name())
		return nil, "", 0, err
	}

	if _, err := io.Copy(part, audioFile); err != nil {
		tmpFile.Close()
		os.Remove(tmpFile.Name())
		return nil, "", 0, err
	}

	if err := writer.Close(); err != nil {
		tmpFile.Close()
		os.Remove(tmpFile.Name())
		return nil, "", 0, err
	}

	if _, err := tmpFile.Seek(0, io.SeekStart); err != nil {
		tmpFile.Close()
		os.Remove(tmpFile.Name())
		return nil, "", 0, err
	}

	info, err := tmpFile.Stat()
	if err != nil {
		tmpFile.Close()
		os.Remove(tmpFile.Name())
		return nil, "", 0, err
	}

	return tmpFile, writer.FormDataContentType(), info.Size(), nil
}

func (ap *AzureProvider) transformToResult(azureResp azureFastResponse) *TranscriptionResult {
	result := &TranscriptionResult{
		Speaker:   []map[string]interface{}{},
		Summary:   "Summary unavailable",
		Keywords:  "Not enough data for keywords",
		Sentiment: "unknown",
	}

	sort.SliceStable(azureResp.Phrases, func(i, j int) bool {
		return azureResp.Phrases[i].OffsetMilliseconds < azureResp.Phrases[j].OffsetMilliseconds
	})

	for _, phrase := range azureResp.Phrases {
		text := strings.TrimSpace(phrase.Text)
		if text == "" {
			continue
		}
		speaker := speakerLabel(phrase.Speaker, phrase.Channel)
		start := formatSeconds(float64(phrase.OffsetMilliseconds) / 1000)
		end := formatSeconds(float64(phrase.OffsetMilliseconds+phrase.DurationMilliseconds) / 1000)

		result.Speaker = append(result.Speaker, map[string]interface{}{
			"speaker":    speaker,
			"start_time": start,
			"end_time":   end,
			"text":       text,
		})
	}

	if len(result.Speaker) == 0 {
		for _, phrase := range azureResp.CombinedPhrases {
			text := strings.TrimSpace(phrase.Text)
			if text == "" {
				continue
			}
			speaker := "0"
			if phrase.Channel != nil {
				speaker = fmt.Sprintf("%d", *phrase.Channel)
			}
			result.Speaker = append(result.Speaker, map[string]interface{}{
				"speaker":    speaker,
				"start_time": "00:00:00.000",
				"end_time":   "00:00:00.000",
				"text":       text,
			})
		}
	}

	speakerWordJSON, _ := json.Marshal(speakerWordPayload(result.Speaker))
	result.SpeakerWord = string(speakerWordJSON)
	return result
}

func speakerLabel(speaker *int, channel *int) string {
	if speaker != nil {
		return fmt.Sprintf("%d", *speaker)
	}
	if channel != nil {
		return fmt.Sprintf("%d", *channel)
	}
	return "0"
}
