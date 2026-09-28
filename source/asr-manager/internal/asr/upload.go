package asr

import (
	"encoding/json"
	"io/ioutil"
	"os"
	"path/filepath"
	"strings"

	"go.uber.org/zap"
)

func (c ASR) uploadTranscript(logPath string, logger *zap.Logger) bool {
	asrData := ASRData{}
	asrjson, err := os.Open(logPath)
	if err != nil {
		logger.Fatal("error reading file", zap.Error(err))
		return false
	}
	defer asrjson.Close()

	byte, _ := ioutil.ReadAll(asrjson)
	json.Unmarshal(byte, &asrData)
	asrData.Sentiment = "unknown"
	asrData.SentimentScore = 0
	var getUrlResponse GetUrlResponse
	ok := c.getUploadUrl("recording", "application/json", &getUrlResponse, asrData.RecordFile+".json", "0", asrData.Accountcode, asrData.MediaUrl)
	if !ok {
		return false
	}
	asrData.TranscriptedFile = getUrlResponse.Data.GetUrlResponseData.Filename
	ok = c.httpPutapi(c.asrTranscriptPath, getUrlResponse.Data.GetUrlResponseData.Filename, getUrlResponse.Data.GetUrlResponseData.MediaUrl)
	if !ok {
		return false
	}

	// Enrich callback payload fields from generated transcript JSON.
	transcriptPath := filepath.Join(c.asrTranscriptPath, asrData.TranscriptedFile)
	if transcriptRaw, err := os.ReadFile(transcriptPath); err == nil {
		var transcriptObj map[string]interface{}
		if err := json.Unmarshal(transcriptRaw, &transcriptObj); err == nil {
			if kw, ok := transcriptObj["keywords"].(string); ok && kw != "" {
				asrData.Keywords = kw
			}
			if s, ok := transcriptObj["sentiment"].(string); ok && s != "" {
				asrData.Sentiment = s
			}
			if ss, ok := transcriptObj["sentiment_score"].(float64); ok {
				asrData.SentimentScore = ss
			}
		}
	}

	b, err := json.Marshal(asrData)
	if err != nil {
		return false
	}
	if _, ok := c.httpPostapi(asrData.Callback, b); !ok {
		return false
	}

	c.cleanupCompletedStandardASR(asrData, transcriptPath, logPath, logger)
	return true
}

func (c ASR) cleanupCompletedStandardASR(asrData ASRData, transcriptPath string, logPath string, logger *zap.Logger) {
	for _, path := range []string{
		transcriptPath,
		logPath,
		filepath.Join(c.asrrecordPath, asrData.RecordFile),
		filepath.Join(c.asrrecordPath, strings.TrimSuffix(asrData.RecordFile, filepath.Ext(asrData.RecordFile))+".zip"),
	} {
		c.removeCompletedASRPath(path, false, logger)
	}

	baseName := strings.TrimSuffix(asrData.RecordFile, filepath.Ext(asrData.RecordFile))
	if strings.TrimSpace(baseName) != "" {
		c.removeCompletedASRPath(filepath.Join(c.asrrecordPath, baseName), true, logger)
	}
}

func (c ASR) removeCompletedASRPath(path string, allowDirectory bool, logger *zap.Logger) {
	c.removeCompletedPath(path, allowDirectory, logger, c.asrrecordPath, c.asrTranscriptPath, c.asrProcessedPath)
}

func (c ASR) removeCompletedPath(path string, allowDirectory bool, logger *zap.Logger, roots ...string) {
	if strings.TrimSpace(path) == "" {
		return
	}

	cleanPath := filepath.Clean(path)
	var root string
	for _, candidate := range roots {
		if isPathInsideRoot(cleanPath, candidate) {
			root = candidate
			break
		}
	}
	if root == "" {
		if logger != nil {
			logger.Warn("asr cleanup skipped path outside managed directories", zap.String("path", cleanPath))
		}
		return
	}

	info, err := os.Stat(cleanPath)
	if err != nil {
		if err != nil && !os.IsNotExist(err) && logger != nil {
			logger.Warn("asr cleanup stat failed", zap.String("path", cleanPath), zap.Error(err))
		}
		return
	}
	if info.IsDir() && !allowDirectory {
		if logger != nil {
			logger.Warn("asr cleanup skipped directory for file cleanup", zap.String("path", cleanPath), zap.String("root", root))
		}
		return
	}

	if info.IsDir() {
		err = os.RemoveAll(cleanPath)
	} else {
		err = os.Remove(cleanPath)
	}
	if err != nil && !os.IsNotExist(err) && logger != nil {
		logger.Warn("asr cleanup failed", zap.String("path", cleanPath), zap.Error(err))
		return
	}
	if logger != nil {
		logger.Info("asr cleanup removed completed local artifact", zap.String("path", cleanPath), zap.String("root", root))
	}
}

func isPathInsideRoot(path string, root string) bool {
	if strings.TrimSpace(root) == "" {
		return false
	}
	cleanRoot := filepath.Clean(root)
	rel, err := filepath.Rel(cleanRoot, path)
	if err != nil {
		return false
	}
	return rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator)))
}
