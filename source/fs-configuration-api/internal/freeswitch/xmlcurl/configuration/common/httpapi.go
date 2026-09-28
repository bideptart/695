// Package common provides shared HTTP API functionality for FreeSWITCH configuration packages.
// It contains utilities for media URL construction and other HTTP-related operations
// that are used across multiple FreeSWITCH configuration modules like IVR and call center.
package common

import (
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"go.uber.org/zap"
)

const (
	// Where a menu's audio is written so the switch can open it. /etc/freeswitch is
	// the one directory this service and the FreeSWITCH container both see; the
	// previous value, /var/lib/freeswitch/sounds, existed only on the host, so
	// every download succeeded and every playback failed.
	freeSwitchSoundsPath  = "/etc/freeswitch/sounds/ivr"
	freeSwitchMediaSuffix = ".fs.wav"
)

// HTTPAPIConfig holds the configuration for HTTP API operations.
// This struct can be embedded in other packages that need HTTP API functionality.
type HTTPAPIConfig struct {
	HTTPExternalAPIAddr string // External API address for HTTP operations
	HTTPMediaAPIAddr    string // Media API address for media file URLs
}

// MakeMediaURL constructs a complete media URL by combining the HTTP media API address
// with the company UUID and filename. This creates a proper URL path for accessing
// company-specific media files like IVR prompts, call center greetings, and audio files.
// It downloads the media file if it doesn't exist locally and returns the local file path.
// Parameters:
//   - config: HTTPAPIConfig containing the media API address
//   - logger: zap logger for logging operations
//   - parentUuid: the company/parent UUID for namespacing
//   - filename: the media filename to access
//
// Returns the local file path to the media file.

func downloadMediaFile(config HTTPAPIConfig, logger *zap.Logger, companyUuid string, mediaFilename string, soundsBasePath string) (string, error) {
	companyUuid = strings.TrimSpace(companyUuid)
	mediaFilename = strings.TrimSpace(mediaFilename)
	if companyUuid == "" || mediaFilename == "" {
		return "", fmt.Errorf("company uuid and media filename are required")
	}

	// Construct the API URL
	apiURL := fmt.Sprintf("%s/direct/%s/greeting/%s", config.HTTPMediaAPIAddr, companyUuid, mediaFilename)

	// Create directory path: /var/lib/freeswitch/sounds/companyuuid/
	dirPath := filepath.Join(soundsBasePath, companyUuid)
	if err := os.MkdirAll(dirPath, 0755); err != nil {
		logger.Error("failed to create directory", zap.String("path", dirPath), zap.Error(err))
		return "", err
	}

	// Full file path
	filePath := filepath.Join(dirPath, mediaFilename)

	// Check if file already exists
	if _, err := os.Stat(filePath); err == nil {
		logger.Debug("media file already exists", zap.String("path", filePath))
		return filePath, nil
	}

	// Download the file
	// The media API no longer serves greetings to anonymous callers, and it
	// should not. This service is the switch, and the switch already proves who
	// it is elsewhere with the internal secret as a bearer token (the same one
	// upload_recording.lua sends). Send it here too.
	req, err := http.NewRequest(http.MethodGet, apiURL, nil)
	if err != nil {
		logger.Error("failed to build media request", zap.String("url", apiURL), zap.Error(err))
		return "", err
	}
	if secret := strings.TrimSpace(os.Getenv("PRIVATE_CALL_SECRET")); secret != "" {
		req.Header.Set("Authorization", "Bearer "+secret)
	} else {
		logger.Warn("PRIVATE_CALL_SECRET is not set; the media API will refuse this download")
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		logger.Error("failed to download media file", zap.String("url", apiURL), zap.Error(err))
		return "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		logger.Error("bad response from media API", zap.String("url", apiURL), zap.Int("status", resp.StatusCode))
		return "", fmt.Errorf("bad response: %d", resp.StatusCode)
	}

	// Create the file
	tmpPath := filePath + ".download"
	outFile, err := os.Create(tmpPath)
	if err != nil {
		logger.Error("failed to create file", zap.String("path", tmpPath), zap.Error(err))
		return "", err
	}

	// Write the response body to file
	_, err = io.Copy(outFile, resp.Body)
	if err != nil {
		_ = outFile.Close()
		_ = os.Remove(tmpPath)
		logger.Error("failed to write file", zap.String("path", tmpPath), zap.Error(err))
		return "", err
	}
	if err := outFile.Close(); err != nil {
		_ = os.Remove(tmpPath)
		logger.Error("failed to close file", zap.String("path", tmpPath), zap.Error(err))
		return "", err
	}
	if err := os.Rename(tmpPath, filePath); err != nil {
		_ = os.Remove(tmpPath)
		logger.Error("failed to move media file", zap.String("path", filePath), zap.Error(err))
		return "", err
	}

	logger.Info("media file downloaded successfully", zap.String("path", filePath))
	return filePath, nil
}

func ensureFreeSwitchMediaFile(config HTTPAPIConfig, logger *zap.Logger, companyUuid string, mediaFilename string, soundsBasePath string) (string, error) {
	originalPath, err := downloadMediaFile(config, logger, companyUuid, mediaFilename, soundsBasePath)
	if err != nil {
		return "", err
	}

	convertedPath := freeSwitchMediaPath(originalPath)
	if _, err := os.Stat(convertedPath); err == nil {
		logger.Debug("converted media file already exists", zap.String("path", convertedPath))
		return convertedPath, nil
	}

	if err := convertMediaForFreeSwitch(originalPath, convertedPath); err != nil {
		return "", err
	}

	logger.Info("media file converted successfully", zap.String("source", originalPath), zap.String("path", convertedPath))
	return convertedPath, nil
}

func freeSwitchMediaPath(originalPath string) string {
	return originalPath + freeSwitchMediaSuffix
}

func convertMediaForFreeSwitch(inputPath string, outputPath string) error {
	tmpPath := outputPath + ".convert"
	_ = os.Remove(tmpPath)

	ffmpegPath := strings.TrimSpace(os.Getenv("FFMPEG_PATH"))
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}

	cmd := exec.Command(
		ffmpegPath,
		"-y",
		"-hide_banner",
		"-loglevel", "error",
		"-i", inputPath,
		"-vn",
		"-ac", "1",
		"-ar", "8000",
		"-c:a", "pcm_s16le",
		"-f", "wav",
		tmpPath,
	)
	output, err := cmd.CombinedOutput()
	if err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("ffmpeg media conversion failed: %w: %s", err, strings.TrimSpace(string(output)))
	}
	if err := os.Rename(tmpPath, outputPath); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

func MakeMediaURL(config HTTPAPIConfig, logger *zap.Logger, parentUuid string, filename string) string {
	// Download media file if not exists
	mediaPath, err := ensureFreeSwitchMediaFile(config, logger, parentUuid, filename, freeSwitchSoundsPath)
	if err != nil {
		logger.Error("failed to download media greeting", zap.String("company", parentUuid), zap.String("media", filename), zap.Error(err))
		return ""
	}
	return mediaPath
}

// MakeExternalAPIURL constructs a complete external API URL by combining the HTTP external API address
// with the endpoint path. This creates a proper URL for accessing external API endpoints.
// Parameters:
//   - config: HTTPAPIConfig containing the external API address
//   - endpoint: the API endpoint path
//
// Returns the complete URL to the external API endpoint.
func MakeExternalAPIURL(config HTTPAPIConfig, endpoint string) string {
	return fmt.Sprintf("%s%s", config.HTTPExternalAPIAddr, endpoint)
}

// UpdateMediaURLs updates media URLs in a media structure with the company UUID prefix.
// This is a generic helper function that can be used by both IVR and call center packages.
// Parameters:
//   - config: HTTPAPIConfig containing the media API address
//   - logger: zap logger for logging operations
//   - companyUUID: the company UUID for namespacing
//   - mediaURL: pointer to the media URL string to update
func UpdateMediaURL(config HTTPAPIConfig, logger *zap.Logger, companyUUID string, mediaURL *string) {
	if *mediaURL != "" {
		*mediaURL = MakeMediaURL(config, logger, companyUUID, *mediaURL)
	}
}
