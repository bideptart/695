package dialplan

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
	freeSwitchSoundsPath  = "/var/lib/freeswitch/sounds"
	freeSwitchMediaSuffix = ".fs.wav"
)

func (d Dialplan) httpapi(req string) ([]byte, bool) {
	var client http.Client
	var b []byte
	resp, err := client.Get(req)
	if err != nil {
		d.logger.Error("error connecting", zap.String("api", req), zap.Error(err))
		return b, false
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusOK {
		b, err = io.ReadAll(resp.Body)
		if err != nil {
			d.logger.Error("error reading response", zap.String("api", req), zap.Error(err))
			return b, false
		}
	} else {
		d.logger.Debug("bad/no http response", zap.String("api", req))
		return b, false
	}
	return b, true
}

func (d Dialplan) makeMediaUrl(parentUuid string, filename string) string {
	switch strings.ToLower(filename) {
	case "hold_music_all.mp3", "voicemail.mp3", "welcome_message_default.mp3", "no_agent_default.wav":
		return fmt.Sprintf("%s/direct/default/greeting/%s", d.httpMediaAPIAddr, filename)
	default:
		return fmt.Sprintf("%s/direct/%s/greeting/%s", d.httpMediaAPIAddr, parentUuid, filename)
	}
}

// getLocalMediaPath downloads media file if needed and returns local file path
func (d Dialplan) getLocalMediaPath(companyUuid string, mediaFilename string) string {
	mediaPath, err := d.ensureFreeSwitchMediaFile(companyUuid, mediaFilename, freeSwitchSoundsPath)
	if err != nil {
		d.logger.Error("failed to download media file", zap.String("company", companyUuid), zap.String("media", mediaFilename), zap.Error(err))
		return ""
	}
	return mediaPath
}

func (d Dialplan) ensureFreeSwitchMediaFile(companyUuid string, mediaFilename string, soundsBasePath string) (string, error) {
	originalPath, err := d.downloadMediaFile(companyUuid, mediaFilename, soundsBasePath)
	if err != nil {
		return "", err
	}

	convertedPath := freeSwitchMediaPath(originalPath)
	if _, err := os.Stat(convertedPath); err == nil {
		d.logger.Debug("converted media file already exists", zap.String("path", convertedPath))
		return convertedPath, nil
	}

	if err := convertMediaForFreeSwitch(originalPath, convertedPath); err != nil {
		return "", err
	}

	d.logger.Info("media file converted successfully", zap.String("source", originalPath), zap.String("path", convertedPath))
	return convertedPath, nil
}

// downloadMediaFile downloads media file from API and saves it to FreeSWITCH sounds directory
func (d Dialplan) downloadMediaFile(companyUuid string, mediaFilename string, soundsBasePath string) (string, error) {
	companyUuid = strings.TrimSpace(companyUuid)
	mediaFilename = strings.TrimSpace(mediaFilename)
	if companyUuid == "" || mediaFilename == "" {
		return "", fmt.Errorf("company uuid and media filename are required")
	}

	// Construct the API URL
	apiURL := d.makeMediaUrl(companyUuid, mediaFilename)
	dirPath := filepath.Join(soundsBasePath, companyUuid)
	if err := os.MkdirAll(dirPath, 0755); err != nil {
		d.logger.Error("failed to create directory", zap.String("path", dirPath), zap.Error(err))
		return "", err
	}

	// Full file path
	filePath := filepath.Join(dirPath, mediaFilename)

	// Check if file already exists
	if _, err := os.Stat(filePath); err == nil {
		d.logger.Debug("media file already exists", zap.String("path", filePath))
		return filePath, nil
	}

	// Download the file
	resp, err := http.Get(apiURL)
	if err != nil {
		d.logger.Error("failed to download media file", zap.String("url", apiURL), zap.Error(err))
		return "", err
	}

	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		d.logger.Error("bad response from media API", zap.String("url", apiURL), zap.Int("status", resp.StatusCode))
		return "", fmt.Errorf("bad response: %d", resp.StatusCode)
	}

	// Create the file
	tmpPath := filePath + ".download"
	outFile, err := os.Create(tmpPath)
	if err != nil {
		d.logger.Error("failed to create file", zap.String("path", tmpPath), zap.Error(err))
		return "", err
	}

	// Write the response body to file
	_, err = io.Copy(outFile, resp.Body)
	if err != nil {
		_ = outFile.Close()
		_ = os.Remove(tmpPath)
		d.logger.Error("failed to write file", zap.String("path", tmpPath), zap.Error(err))
		return "", err
	}
	if err := outFile.Close(); err != nil {
		_ = os.Remove(tmpPath)
		d.logger.Error("failed to close file", zap.String("path", tmpPath), zap.Error(err))
		return "", err
	}
	if err := os.Rename(tmpPath, filePath); err != nil {
		_ = os.Remove(tmpPath)
		d.logger.Error("failed to move media file", zap.String("path", filePath), zap.Error(err))
		return "", err
	}

	d.logger.Info("media file downloaded successfully", zap.String("path", filePath))
	return filePath, nil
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
