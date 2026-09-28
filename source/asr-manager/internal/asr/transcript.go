package asr

import (
	"archive/zip"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/cavaliergopher/grab/v3"
	"go.uber.org/zap"
)

func (c ASR) transcript(logPath string, logger *zap.Logger) bool {
	// 1) Load ASRData from JSON
	asrData, err := loadASRData(logPath)
	if err != nil {
		logger.Error("transcript: load ASR data failed", zap.String("log_path", logPath), zap.Error(err))
		return false
	}

	// 2) Choose processing path
	if asrData.Accountcode != "CallCenter" {
		if !c.processStandardRecording(asrData, logger) {
			return false
		}
		// 3) Finally mark the original log as processed
		if err := os.Rename(logPath, strings.Replace(logPath, "json", "transcript", 1)); err != nil {
			logger.Error("transcript: moving file to transcript folder failed", zap.String("log_path", logPath), zap.Error(err))
		}
	} else {
		if !c.processCallCenterRecording(asrData, logger) {
			return false
		}
		c.removeCompletedASRPath(logPath, false, logger)
	}

	return true
}

// loadASRData reads and unmarshals ASRData from the given logPath.
func loadASRData(logPath string) (ASRData, error) {
	var data ASRData
	b, err := os.ReadFile(logPath)
	if err != nil {
		return data, err
	}
	if err := json.Unmarshal(b, &data); err != nil {
		return data, err
	}
	return data, nil
}

// processStandardRecording handles the "normal" path (non-CallCenter accounts).
func (c ASR) processStandardRecording(asrData ASRData, logger *zap.Logger) bool {
	ext := filepath.Ext(asrData.RecordFile)
	baseName := strings.TrimSuffix(asrData.RecordFile, ext)
	zipName := baseName + ".zip"
	localZip := filepath.Join(c.asrrecordPath, zipName)
	extractDir := filepath.Join(c.asrrecordPath, baseName)
	zipURL := fmt.Sprintf("%s/%s/recording/%s", asrData.MediaUrl, asrData.Accountcode, zipName)
	finalPath := filepath.Join(c.asrTranscriptPath, asrData.RecordFile+".json")

	// Primary flow: ZIP + speaker json + Azure per channel file.
	var zipFlowErr error
	if _, err := grab.Get(localZip, zipURL); err == nil {
		if err := unzip(localZip, extractDir); err == nil {
			jsonName := baseName + ".json"
			if err := c.runProviderTranscribe(extractDir, jsonName, logger); err == nil {
				diarized := filepath.Join(extractDir, baseName+"_diarized.json")
				if err := os.Rename(diarized, finalPath); err == nil {
					return true
				}
				zipFlowErr = fmt.Errorf("move diarized failed: %w", err)
			} else {
				zipFlowErr = fmt.Errorf("azure transcribe from extracted json failed: %w", err)
			}
		} else {
			zipFlowErr = fmt.Errorf("unzip failed: %w", err)
		}
	} else {
		zipFlowErr = fmt.Errorf("zip download failed: %w", err)
	}

	logger.Warn("transcript: zip flow failed, trying direct audio Azure fallback",
		zap.String("record_file", asrData.RecordFile),
		zap.String("zip_url", zipURL),
		zap.Error(zipFlowErr))

	// Fallback flow: download recordFile directly and transcribe once.
	audioURL := fmt.Sprintf("%s/%s/recording/%s", asrData.MediaUrl, asrData.Accountcode, asrData.RecordFile)
	localAudio := filepath.Join(c.asrrecordPath, asrData.RecordFile)
	if _, err := grab.Get(localAudio, audioURL); err != nil {
		logger.Error("transcript: direct audio download failed", zap.String("url", audioURL), zap.Error(err))
		return false
	}

	result, err := c.buildFallbackTranscriptResult(localAudio, logger)
	if err != nil {
		logger.Error("transcript: direct audio azure transcription failed", zap.String("audio_path", localAudio), zap.Error(err))
		return false
	}

	out, err := json.Marshal(result)
	if err != nil {
		logger.Error("transcript: marshal fallback azure result failed", zap.Error(err))
		return false
	}
	if err := os.WriteFile(finalPath, out, 0644); err != nil {
		logger.Error("transcript: write fallback azure result failed", zap.String("final_path", finalPath), zap.Error(err))
		return false
	}
	return true
}

type azureInputRecording struct {
	Speaker string `json:"speaker"`
	File    string `json:"file"`
}

func (c ASR) runProviderTranscribe(dir, jsonFile string, logger *zap.Logger) error {
	jsonPath := filepath.Join(dir, jsonFile)
	raw, err := os.ReadFile(jsonPath)
	if err != nil {
		logger.Error("transcript: read non-callcenter speaker json failed", zap.String("path", jsonPath), zap.Error(err))
		return err
	}

	var recordings []azureInputRecording
	if err := json.Unmarshal(raw, &recordings); err != nil {
		logger.Error("transcript: parse non-callcenter speaker json failed", zap.String("path", jsonPath), zap.Error(err))
		return err
	}
	if len(recordings) == 0 {
		return errors.New("speaker json has no recordings")
	}

	// If manifest has only one file entry but source WAV is stereo, use provider channel timing.
	if len(recordings) == 1 {
		audioPath := recordings[0].File
		if !filepath.IsAbs(audioPath) {
			audioPath = filepath.Join(dir, audioPath)
		}
		if strings.EqualFold(filepath.Ext(audioPath), ".wav") {
			channels, err := getWavChannelCount(audioPath)
			if err == nil && channels >= 2 {
				logger.Info("transcript: single-entry manifest with stereo wav detected, using channel-timed transcription",
					zap.String("audio", audioPath), zap.Int("channels", channels))
				result, err := c.transcribeStereoWavWithProviderTiming(audioPath, logger)
				if err != nil {
					logger.Warn("transcript: channel-timed stereo transcription failed, falling back to split-channel transcript",
						zap.String("audio", audioPath), zap.Error(err))
					conversation, wordCounts, splitErr := c.transcribeStereoWav(audioPath, logger)
					if splitErr != nil {
						return splitErr
					}
					durationSec, _ := getWavDurationSeconds(audioPath)
					result = c.buildAzureResult(conversation, wordCounts, durationSec)
				}
				baseName := strings.TrimSuffix(jsonFile, ".json")
				diarizedPath := filepath.Join(dir, baseName+"_diarized.json")
				out, err := json.Marshal(result)
				if err != nil {
					return err
				}
				if err := os.WriteFile(diarizedPath, out, 0644); err != nil {
					logger.Error("transcript: write stereo-forced diarized output failed", zap.String("path", diarizedPath), zap.Error(err))
					return err
				}
				return nil
			}
		}
	}

	conversation := make([]map[string]interface{}, 0, len(recordings))
	wordCounts := make([]int, 0, len(recordings))
	fullTranscript := make([]string, 0, len(recordings))

	for _, recording := range recordings {
		audioPath := recording.File
		if !filepath.IsAbs(audioPath) {
			audioPath = filepath.Join(dir, audioPath)
		}

		text, err := c.transcribeWithProvider(audioPath, logger)
		if err != nil {
			logger.Error("transcript: azure transcription failed", zap.String("audio", audioPath), zap.Error(err))
			return err
		}

		if strings.TrimSpace(text) == "" {
			wordCounts = append(wordCounts, 0)
			continue
		}

		conversation = append(conversation, map[string]interface{}{
			"speaker":    recording.Speaker,
			"start_time": "00:00:00.000",
			"end_time":   "00:00:00.000",
			"text":       text,
		})
		wordCounts = append(wordCounts, len(strings.Fields(text)))
		fullTranscript = append(fullTranscript, text)
	}

	durationSec := estimateDurationFromRecordings(dir, recordings)
	result := c.buildAzureResult(conversation, wordCounts, durationSec)

	baseName := strings.TrimSuffix(jsonFile, ".json")
	diarizedPath := filepath.Join(dir, baseName+"_diarized.json")
	out, err := json.Marshal(result)
	if err != nil {
		return err
	}

	if err := os.WriteFile(diarizedPath, out, 0644); err != nil {
		logger.Error("transcript: write azure diarized output failed", zap.String("path", diarizedPath), zap.Error(err))
		return err
	}

	return nil
}

func (c ASR) buildFallbackTranscriptResult(localAudio string, logger *zap.Logger) (map[string]interface{}, error) {
	if strings.EqualFold(filepath.Ext(localAudio), ".wav") {
		channels, err := getWavChannelCount(localAudio)
		if err != nil {
			logger.Warn("transcript: could not determine wav channel count, falling back to single-channel provider transcription",
				zap.String("audio_path", localAudio), zap.Error(err))
		} else if channels >= 2 {
			logger.Info("transcript: stereo wav detected, using channel-timed transcription fallback",
				zap.String("audio_path", localAudio), zap.Int("channels", channels))
			result, err := c.transcribeStereoWavWithProviderTiming(localAudio, logger)
			if err == nil {
				return result, nil
			}
			logger.Warn("transcript: channel-timed stereo transcription failed, falling back to split-channel transcript",
				zap.String("audio_path", localAudio), zap.Error(err))
			conversation, wordCounts, err := c.transcribeStereoWav(localAudio, logger)
			if err != nil {
				return nil, err
			}
			if len(conversation) == 1 {
				logger.Warn("transcript: stereo wav fallback produced transcript for only one channel",
					zap.String("audio_path", localAudio))
			}
			durationSec, _ := getWavDurationSeconds(localAudio)
			return c.buildAzureResult(conversation, wordCounts, durationSec), nil
		}
	}

	text, err := c.transcribeWithProvider(localAudio, logger)
	if err != nil {
		return nil, err
	}

	durationSec := 0.0
	if strings.EqualFold(filepath.Ext(localAudio), ".wav") {
		durationSec, _ = getWavDurationSeconds(localAudio)
	}

	return c.buildAzureResult([]map[string]interface{}{
		{
			"speaker":    "0",
			"start_time": "00:00:00.000",
			"end_time":   "00:00:00.000",
			"text":       strings.TrimSpace(text),
		},
	}, []int{len(strings.Fields(text))}, durationSec), nil
}

func (c ASR) transcribeStereoWavWithProviderTiming(localAudio string, logger *zap.Logger) (map[string]interface{}, error) {
	if c.provider == nil {
		return nil, fmt.Errorf("transcription provider is not initialized")
	}

	result, err := c.provider.Transcribe(localAudio, logger)
	if err != nil {
		return nil, err
	}
	if result == nil || len(result.Speaker) == 0 {
		return nil, fmt.Errorf("provider returned no speaker segments")
	}

	return c.buildAzureResult(result.Speaker, nil, 0), nil
}

func (c ASR) transcribeStereoWav(localAudio string, logger *zap.Logger) ([]map[string]interface{}, []int, error) {
	base := strings.TrimSuffix(filepath.Base(localAudio), filepath.Ext(localAudio))
	dir := filepath.Dir(localAudio)
	leftPath := filepath.Join(dir, base+"_left.wav")
	rightPath := filepath.Join(dir, base+"_right.wav")
	defer os.Remove(leftPath)
	defer os.Remove(rightPath)

	leftCmd := exec.Command("ffmpeg", "-y", "-i", localAudio, "-vn", "-af", "pan=mono|c0=c0", "-c:a", "pcm_s16le", leftPath)
	if out, err := leftCmd.CombinedOutput(); err != nil {
		return nil, nil, fmt.Errorf("ffmpeg left-channel split failed: %w, output: %s", err, strings.TrimSpace(string(out)))
	}

	rightCmd := exec.Command("ffmpeg", "-y", "-i", localAudio, "-vn", "-af", "pan=mono|c0=c1", "-c:a", "pcm_s16le", rightPath)
	if out, err := rightCmd.CombinedOutput(); err != nil {
		return nil, nil, fmt.Errorf("ffmpeg right-channel split failed: %w, output: %s", err, strings.TrimSpace(string(out)))
	}

	leftText, err := c.transcribeWithProvider(leftPath, logger)
	if err != nil {
		return nil, nil, fmt.Errorf("left-channel transcription failed: %w", err)
	}
	rightText, err := c.transcribeWithProvider(rightPath, logger)
	if err != nil {
		return nil, nil, fmt.Errorf("right-channel transcription failed: %w", err)
	}

	leftText = strings.TrimSpace(leftText)
	rightText = strings.TrimSpace(rightText)

	conversation := make([]map[string]interface{}, 0, 2)
	wordCounts := make([]int, 0, 2)

	if leftText != "" {
		conversation = append(conversation, map[string]interface{}{
			"speaker":    "0",
			"start_time": "00:00:00.000",
			"end_time":   "00:00:00.000",
			"text":       leftText,
		})
		wordCounts = append(wordCounts, len(strings.Fields(leftText)))
	}
	if rightText != "" {
		conversation = append(conversation, map[string]interface{}{
			"speaker":    "1",
			"start_time": "00:00:00.000",
			"end_time":   "00:00:00.000",
			"text":       rightText,
		})
		wordCounts = append(wordCounts, len(strings.Fields(rightText)))
	}

	if len(conversation) == 0 {
		return nil, nil, fmt.Errorf("stereo wav diarization fallback produced empty transcript on both channels")
	}

	return conversation, wordCounts, nil
}

func getWavChannelCount(path string) (int, error) {
	channels, _, err := getWavInfo(path)
	return channels, err
}

func getWavDurationSeconds(path string) (float64, error) {
	_, durationSec, err := getWavInfo(path)
	return durationSec, err
}

func getWavInfo(path string) (int, float64, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, 0, err
	}
	defer f.Close()

	header := make([]byte, 12)
	if _, err := io.ReadFull(f, header); err != nil {
		return 0, 0, err
	}
	if string(header[0:4]) != "RIFF" || string(header[8:12]) != "WAVE" {
		return 0, 0, fmt.Errorf("file is not a RIFF/WAVE stream")
	}

	channels := 0
	byteRate := uint32(0)
	dataSize := uint32(0)

	for {
		chunkHeader := make([]byte, 8)
		if _, err := io.ReadFull(f, chunkHeader); err != nil {
			return 0, 0, err
		}
		chunkID := string(chunkHeader[0:4])
		chunkSize := binary.LittleEndian.Uint32(chunkHeader[4:8])

		if chunkID == "fmt " {
			if chunkSize < 12 {
				return 0, 0, fmt.Errorf("invalid fmt chunk size: %d", chunkSize)
			}
			fmtData := make([]byte, chunkSize)
			if _, err := io.ReadFull(f, fmtData); err != nil {
				return 0, 0, err
			}
			channels = int(binary.LittleEndian.Uint16(fmtData[2:4]))
			byteRate = binary.LittleEndian.Uint32(fmtData[8:12])
		} else if chunkID == "data" {
			dataSize = chunkSize
			skip := int64(chunkSize)
			if chunkSize%2 == 1 {
				skip++
			}
			if _, err := f.Seek(skip, io.SeekCurrent); err != nil {
				return 0, 0, err
			}
		} else {
			skip := int64(chunkSize)
			if chunkSize%2 == 1 {
				skip++
			}
			if _, err := f.Seek(skip, io.SeekCurrent); err != nil {
				return 0, 0, err
			}
		}

		if channels > 0 && byteRate > 0 && dataSize > 0 {
			durationSec := float64(dataSize) / float64(byteRate)
			return channels, durationSec, nil
		}
	}
}

func (c ASR) transcribeWithProvider(audioPath string, logger *zap.Logger) (string, error) {
	if c.provider == nil {
		return "", fmt.Errorf("transcription provider is not initialized")
	}
	result, err := c.provider.Transcribe(audioPath, logger)
	if err != nil {
		return "", err
	}
	if result == nil {
		return "", fmt.Errorf("empty transcription result from provider")
	}
	if len(result.Speaker) > 0 {
		var parts []string
		for _, segment := range result.Speaker {
			if t, ok := segment["text"].(string); ok && strings.TrimSpace(t) != "" {
				parts = append(parts, t)
			}
		}
		if len(parts) > 0 {
			return strings.TrimSpace(strings.Join(parts, " ")), nil
		}
	}
	return "", nil
}

func (c ASR) buildAzureResult(conversation []map[string]interface{}, wordCounts []int, durationSec float64) map[string]interface{} {
	chatConversation := conversation
	if !hasConversationTimeline(chatConversation) {
		chatConversation = toChatConversation(conversation)
	}
	if durationSec > 0 && !hasConversationTimeline(chatConversation) {
		chatConversation = applyEstimatedTimeline(chatConversation, durationSec)
	}
	speakerWordJSON, _ := json.Marshal(speakerWordPayload(chatConversation))
	result := map[string]interface{}{
		"speaker":         chatConversation,
		"speaker_word":    string(speakerWordJSON),
		"summary":         "Summary unavailable",
		"keywords":        "Not enough data for keywords",
		"sentiment":       "unknown",
		"sentiment_score": 0.0,
		"sentiment_scores": map[string]float64{
			"positive": 0,
			"neutral":  0,
			"negative": 0,
		},
	}

	textParts := make([]string, 0, len(chatConversation))
	for _, c := range chatConversation {
		if t, ok := c["text"].(string); ok && strings.TrimSpace(t) != "" {
			textParts = append(textParts, t)
		}
	}
	combined := strings.TrimSpace(strings.Join(textParts, " "))
	if combined != "" {
		if domainKeywords := extractDomainKeywords(combined); domainKeywords != "" {
			result["keywords"] = domainKeywords
		}

		wordCount := len(strings.Fields(combined))
		if wordCount > 100 {
			sentiment, sentimentScore, sentimentScores, err := c.getSentimentFromAzure(combined)
			if err != nil {
				if c.logger != nil {
					c.logger.Warn("sentiment: azure language analysis failed; using fallback defaults", zap.Error(err))
				}
			} else {
				result["sentiment"] = sentiment
				result["sentiment_score"] = sentimentScore
				result["sentiment_scores"] = sentimentScores
			}

			summary, err := c.getSummaryFromAzureConversational(chatConversation)
			if err != nil {
				if c.logger != nil {
					if strings.Contains(err.Error(), "azure conversation summary empty") {
						c.logger.Debug("summary: azure conversational summarization returned empty result; trying text fallback")
					} else {
						c.logger.Warn("summary: azure conversational summarization failed; trying text fallback", zap.Error(err))
					}
				}
				summary, err = c.getSummaryFromAzureAbstractive(combined)
				if err != nil {
					if c.logger != nil {
						if strings.Contains(err.Error(), "azure summary empty") {
							c.logger.Debug("summary: azure abstractive summarization returned empty result; trying extractive fallback")
						} else {
							c.logger.Warn("summary: azure abstractive summarization failed; trying extractive fallback", zap.Error(err))
						}
					}
					summary, err = c.getSummaryFromAzureExtractive(combined)
					if err != nil {
						if c.logger != nil {
							c.logger.Warn("summary: azure extractive summarization failed; using fallback default", zap.Error(err))
						}
					} else if strings.TrimSpace(summary) != "" {
						result["summary"] = strings.TrimSpace(summary)
					}
				} else if strings.TrimSpace(summary) != "" {
					result["summary"] = strings.TrimSpace(summary)
				}
			} else if strings.TrimSpace(summary) != "" {
				result["summary"] = strings.TrimSpace(summary)
			}
		} else {
			result["summary"] = "Not enough data!"
			result["sentiment"] = "Not enough data!"
		}
	}
	return result
}

func speakerWordPayload(conversation []map[string]interface{}) map[string]map[string]int {
	return map[string]map[string]int{"speaker_word": speakerWordCountsBySpeaker(conversation)}
}

func speakerWordCountsBySpeaker(conversation []map[string]interface{}) map[string]int {
	counts := make(map[string]int)
	for _, segment := range conversation {
		speaker, _ := segment["speaker"].(string)
		speaker = strings.TrimSpace(speaker)
		if speaker == "" {
			speaker = "unknown"
		}
		text, _ := segment["text"].(string)
		counts[speaker] += len(strings.Fields(strings.TrimSpace(text)))
	}
	return counts
}

func hasConversationTimeline(conversation []map[string]interface{}) bool {
	for _, segment := range conversation {
		start, _ := segment["start_time"].(string)
		end, _ := segment["end_time"].(string)
		if isNonZeroTimestamp(start) || isNonZeroTimestamp(end) {
			return true
		}
	}
	return false
}

func isNonZeroTimestamp(value string) bool {
	value = strings.TrimSpace(value)
	return value != "" && value != "00:00:00.000" && value != "00:00:00"
}

func extractDomainKeywords(transcript string) string {
	t := strings.ToLower(transcript)
	domains := []struct {
		label    string
		triggers []string
	}{
		{label: "support", triggers: []string{"support", "help", "issue", "problem", "ticket", "assist", "assistance", "resolve", "resolved"}},
		{label: "healthcare", triggers: []string{"healthcare", "medical", "doctor", "patient", "hospital", "clinic", "medicine", "prescription", "insurance claim"}},
		{label: "billing", triggers: []string{"billing", "bill", "invoice", "payment", "charge", "charged", "refund", "due amount"}},
		{label: "account", triggers: []string{"account", "login", "password", "username", "otp", "verification", "verified", "profile", "register"}},
		{label: "finance", triggers: []string{"finance", "financial", "loan", "credit", "debit", "bank", "balance", "statement", "emi"}},
	}

	var found []string
	for _, d := range domains {
		for _, kw := range d.triggers {
			if strings.Contains(t, kw) {
				found = append(found, d.label)
				break
			}
		}
	}

	if len(found) == 0 {
		return ""
	}
	return strings.Join(found, ", ")
}

func estimateDurationFromRecordings(dir string, recordings []azureInputRecording) float64 {
	maxDuration := 0.0
	for _, r := range recordings {
		audioPath := r.File
		if !filepath.IsAbs(audioPath) {
			audioPath = filepath.Join(dir, audioPath)
		}
		if !strings.EqualFold(filepath.Ext(audioPath), ".wav") {
			continue
		}
		d, err := getWavDurationSeconds(audioPath)
		if err == nil && d > maxDuration {
			maxDuration = d
		}
	}
	return maxDuration
}

func applyEstimatedTimeline(conversation []map[string]interface{}, durationSec float64) []map[string]interface{} {
	if len(conversation) == 0 || durationSec <= 0 {
		return conversation
	}

	weights := make([]float64, len(conversation))
	totalWeight := 0.0
	for i, seg := range conversation {
		text, _ := seg["text"].(string)
		w := float64(len(strings.Fields(strings.TrimSpace(text))))
		if w <= 0 {
			w = 1
		}
		weights[i] = w
		totalWeight += w
	}
	if totalWeight <= 0 {
		return conversation
	}

	elapsed := 0.0
	out := make([]map[string]interface{}, 0, len(conversation))
	for i, seg := range conversation {
		start := elapsed
		segDuration := durationSec * (weights[i] / totalWeight)
		end := start + segDuration
		if i == len(conversation)-1 {
			end = durationSec
		}
		elapsed = end

		out = append(out, map[string]interface{}{
			"speaker":    seg["speaker"],
			"start_time": formatSeconds(start),
			"end_time":   formatSeconds(end),
			"text":       seg["text"],
		})
	}
	return out
}

func formatSeconds(seconds float64) string {
	if seconds < 0 {
		seconds = 0
	}
	totalMs := int(seconds*1000 + 0.5)
	h := totalMs / 3600000
	totalMs -= h * 3600000
	m := totalMs / 60000
	totalMs -= m * 60000
	s := totalMs / 1000
	ms := totalMs - s*1000
	return fmt.Sprintf("%02d:%02d:%02d.%03d", h, m, s, ms)
}

func toChatConversation(conversation []map[string]interface{}) []map[string]interface{} {
	if len(conversation) != 2 {
		return conversation
	}

	s0, ok0 := conversation[0]["speaker"].(string)
	s1, ok1 := conversation[1]["speaker"].(string)
	t0, tok0 := conversation[0]["text"].(string)
	t1, tok1 := conversation[1]["text"].(string)
	if !ok0 || !ok1 || !tok0 || !tok1 {
		return conversation
	}

	u0 := splitIntoUtterances(t0)
	u1 := splitIntoUtterances(t1)
	if len(u0) == 0 || len(u1) == 0 {
		return conversation
	}

	firstSpeaker := 0
	if looksLikeConversationStart(u1[0]) && !looksLikeConversationStart(u0[0]) {
		firstSpeaker = 1
	}

	turns := make([]map[string]interface{}, 0, len(u0)+len(u1))
	maxLen := len(u0)
	if len(u1) > maxLen {
		maxLen = len(u1)
	}

	appendTurn := func(speaker, text string) {
		turns = append(turns, map[string]interface{}{
			"speaker":    speaker,
			"start_time": "00:00:00.000",
			"end_time":   "00:00:00.000",
			"text":       text,
		})
	}

	for i := 0; i < maxLen; i++ {
		if firstSpeaker == 0 {
			if i < len(u0) {
				appendTurn(s0, u0[i])
			}
			if i < len(u1) {
				appendTurn(s1, u1[i])
			}
		} else {
			if i < len(u1) {
				appendTurn(s1, u1[i])
			}
			if i < len(u0) {
				appendTurn(s0, u0[i])
			}
		}
	}

	return turns
}

func splitIntoUtterances(text string) []string {
	var out []string
	var cur strings.Builder

	flush := func(force bool) {
		s := strings.TrimSpace(cur.String())
		if force && s != "" {
			out = append(out, s)
		}
		cur.Reset()
	}

	for _, r := range text {
		cur.WriteRune(r)
		switch r {
		case '.', '?', '!', '\n':
			flush(true)
		}
	}
	flush(true)

	if len(out) == 0 {
		compact := strings.TrimSpace(text)
		if compact != "" {
			out = append(out, compact)
		}
	}
	return out
}

func looksLikeConversationStart(s string) bool {
	startTokens := []string{
		"hello", "hi", "hey", "begin", "start", "good morning", "good afternoon", "good evening",
	}
	x := strings.ToLower(strings.TrimSpace(s))
	for _, t := range startTokens {
		if strings.HasPrefix(x, t) {
			return true
		}
	}
	return false
}

// runTranscribe runs the external Python transcription and captures output.
func runTranscribecallcenter(dir, jsonFile string, logger *zap.Logger) (string, error) {
	cmd := exec.Command("python3", "/opt/asr-manager/python/transcallcenter.py", "-j", jsonFile)
	fmt.Printf("cmd: %v\n", cmd)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		logger.Debug("transcript: transcallcenter.py failed", zap.String("output", string(out)), zap.Error(err))
		return "", err
	}

	// Read the diarized output file to get keywords
	baseName := strings.TrimSuffix(jsonFile, ".json")
	diarizedPath := filepath.Join(dir, baseName+"_diarized.json")

	diarizedData, err := os.ReadFile(diarizedPath)
	if err != nil {
		logger.Debug("transcript: read diarized output failed", zap.Error(err))
		return "", nil // Return empty keywords but don't fail the process
	}

	// Parse the JSON to extract keywords
	var result map[string]interface{}
	if err := json.Unmarshal(diarizedData, &result); err != nil {
		logger.Debug("transcript: parse diarized JSON failed", zap.Error(err))
		return "", nil
	}

	// Extract keywords if they exist
	keywords, exists := result["keywords"].(string)
	if !exists {
		logger.Debug("transcript: no keywords found in diarized output")
		return "", nil
	}

	return keywords, nil
}

// processCallCenterRecording handles the CallCenter account path.
func (c ASR) processCallCenterRecording(asrData ASRData, logger *zap.Logger) bool {
	tmpDir := "/opt/call-recordings/tmp/"
	baseName := strings.TrimSuffix(asrData.RecordFile, ".wav")
	jsonName := baseName + ".json"

	keywords, err := runTranscribecallcenter(tmpDir, jsonName, logger)
	if err != nil {
		return false
	}
	fmt.Printf("keywords: %v\n", keywords)
	// Prepare payload with transcript filename and keywords
	asrData.TranscriptedFile = baseName + "_diarized.json"
	asrData.Keywords = keywords
	b, err := json.Marshal(asrData)
	if err != nil {
		logger.Debug("transcript: marshal ASRData failed", zap.Error(err))
		return false
	}
	if _, ok := c.httpPostapi(asrData.Callback, b); !ok {
		logger.Debug("transcript: httpPostapi callback failed")
		return false
	}
	c.cleanupCompletedCallCenterASR(tmpDir, asrData.RecordFile, logger)
	return true
}

func (c ASR) cleanupCompletedCallCenterASR(tmpDir string, recordFile string, logger *zap.Logger) {
	baseName := strings.TrimSuffix(recordFile, filepath.Ext(recordFile))
	for _, path := range []string{
		filepath.Join(tmpDir, recordFile),
		filepath.Join(tmpDir, baseName+".json"),
		filepath.Join(tmpDir, baseName+"_diarized.json"),
	} {
		c.removeCompletedPath(path, false, logger, tmpDir)
	}
}

// runTranscribe runs the external Python transcription and captures output.
func runTranscribe(dir, jsonFile string, logger *zap.Logger) error {
	cmd := exec.Command("python3", "/opt/asr-manager/python/transcribe.py", "-j", jsonFile)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		logger.Debug("transcript: transcribe.py failed", zap.String("output", string(out)), zap.Error(err))
	}
	return err
}

// unzip extracts a zip archive at zipPath into destDir.
func unzip(src string, dest string) error {
	r, err := zip.OpenReader(src)
	if err != nil {
		return err
	}
	defer r.Close()

	for _, f := range r.File {
		fpath := filepath.Join(dest, f.Name)

		if f.FileInfo().IsDir() {
			os.MkdirAll(fpath, os.ModePerm)
			continue
		}

		if err := os.MkdirAll(filepath.Dir(fpath), os.ModePerm); err != nil {
			return err
		}

		outFile, err := os.OpenFile(fpath, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, f.Mode())
		if err != nil {
			return err
		}

		rc, err := f.Open()
		if err != nil {
			return err
		}

		_, err = io.Copy(outFile, rc)

		outFile.Close()
		rc.Close()

		if err != nil {
			return err
		}
	}
	return nil
}
