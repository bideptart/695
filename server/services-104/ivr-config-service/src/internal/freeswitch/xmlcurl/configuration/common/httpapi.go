// Package common provides shared HTTP API functionality for FreeSWITCH configuration packages.
// It contains utilities for media URL construction and other HTTP-related operations
// that are used across multiple FreeSWITCH configuration modules like IVR and call center.
package common

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"go.uber.org/zap"
)

const (
	// Where a menu's audio is written so the switch can open it. /etc/freeswitch is
	// the one directory this service and the FreeSWITCH container both see; the
	// previous value, /var/lib/freeswitch/sounds, existed only on the host, so
	// every download succeeded and every playback failed.
	//
	// IVR_SOUNDS_DIR overrides it. The live service leaves it unset; a test copy
	// points it at a scratch folder so a rehearsal never writes into the switch.
	defaultSoundsPath     = "/etc/freeswitch/sounds/ivr"
	freeSwitchMediaSuffix = ".fs.wav"

	// The whole fetch of one prompt (media API, then conversion) happens while
	// FreeSWITCH waits for ivr.conf. The shim in front gives up after 5 s and
	// FreeSWITCH after 10 s, and a menu can have three prompts, so each fetch is
	// held to 1.5 s (a normal one takes 0.1-0.3 s). A prompt that is not in by
	// then is finished in the background and cached for the next call.
	mediaFetchTimeout  = 1500 * time.Millisecond
	mediaConvertTimout = 4 * time.Second

	// The platform's own stock recordings live here in the bucket, not under the
	// tenant. Menus that chose a stock prompt name it by its bare file name.
	stockOwner = "default"
	stockType  = "recording"
)

// A media file name as the platform issues it: <uuid>.<ext> for uploads,
// mcm-default-*.mp3 for stock. Anything else - a slash, "..", a space - is not a
// file this service will fetch or write, because the name becomes part of a URL
// and of a path on the switch.
var (
	safeFileName  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)
	safeOwnerName = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)
	mediaClient   = &http.Client{Timeout: mediaFetchTimeout}

	// A prompt the media API was too slow to hand over inside the call-path
	// budget is finished in the background with a generous timeout, once per
	// file at a time, so the next call finds it cached instead of timing out
	// the same way.
	backgroundClient  = &http.Client{Timeout: 60 * time.Second}
	backgroundFetches sync.Map
)

// SoundsPath is where prompts are cached for the switch.
func SoundsPath() string {
	if p := strings.TrimSpace(os.Getenv("IVR_SOUNDS_DIR")); p != "" {
		return p
	}
	return defaultSoundsPath
}

// SafeMediaName reports whether a stored media name can be fetched and cached.
func SafeMediaName(name string) bool {
	return safeFileName.MatchString(name) && !strings.Contains(name, "..")
}

// HTTPAPIConfig holds the configuration for HTTP API operations.
// This struct can be embedded in other packages that need HTTP API functionality.
type HTTPAPIConfig struct {
	HTTPExternalAPIAddr string // External API address for HTTP operations
	HTTPMediaAPIAddr    string // Media API address for media file URLs
}

// fetchFromMediaAPI downloads owner/type/file from the media API into filePath.
// It returns the HTTP status (0 when the request never got an answer).
func fetchFromMediaAPI(config HTTPAPIConfig, logger *zap.Logger, owner, mediaType, mediaFilename, filePath string) (int, error) {
	return fetchWith(mediaClient, config, logger, owner, mediaType, mediaFilename, filePath)
}

func fetchWith(client *http.Client, config HTTPAPIConfig, logger *zap.Logger, owner, mediaType, mediaFilename, filePath string) (int, error) {
	apiURL := fmt.Sprintf("%s/direct/%s/%s/%s", config.HTTPMediaAPIAddr,
		url.PathEscape(owner), url.PathEscape(mediaType), url.PathEscape(mediaFilename))

	// The media API no longer serves greetings to anonymous callers, and it
	// should not. This service is the switch, and the switch already proves who
	// it is elsewhere with the internal secret as a bearer token (the same one
	// upload_recording.lua sends). Send it here too.
	req, err := http.NewRequest(http.MethodGet, apiURL, nil)
	if err != nil {
		return 0, err
	}
	if secret := strings.TrimSpace(os.Getenv("PRIVATE_CALL_SECRET")); secret != "" {
		req.Header.Set("Authorization", "Bearer "+secret)
	} else {
		logger.Warn("PRIVATE_CALL_SECRET is not set; the media API will refuse this download")
	}
	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		return resp.StatusCode, fmt.Errorf("bad response: %d", resp.StatusCode)
	}

	// A unique temporary name in the same folder, then an atomic rename: two
	// calls fetching the same prompt at once cannot interleave their bytes, and
	// a fetch cut short cannot leave a truncated file that every later call plays.
	tmp, err := os.CreateTemp(filepath.Dir(filePath), "."+filepath.Base(filePath)+".*.download")
	if err != nil {
		return resp.StatusCode, err
	}
	tmpPath := tmp.Name()
	n, err := io.Copy(tmp, resp.Body)
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err == nil && n == 0 {
		err = fmt.Errorf("empty body")
	}
	if err != nil {
		_ = os.Remove(tmpPath)
		return resp.StatusCode, err
	}
	_ = os.Chmod(tmpPath, 0644)
	if err := os.Rename(tmpPath, filePath); err != nil {
		_ = os.Remove(tmpPath)
		return resp.StatusCode, err
	}
	return resp.StatusCode, nil
}

// downloadMediaFile makes sure <sounds>/<company>/<file> exists locally and
// returns its path. A company's own upload is looked for first; when the media
// API has no such file for the company, the platform's stock folder is tried,
// because a menu that chose a stock prompt stores only its bare name.
func downloadMediaFile(config HTTPAPIConfig, logger *zap.Logger, companyUuid string, mediaFilename string, soundsBasePath string) (string, error) {
	companyUuid = strings.TrimSpace(companyUuid)
	mediaFilename = strings.TrimSpace(mediaFilename)
	if companyUuid == "" || mediaFilename == "" {
		return "", fmt.Errorf("company uuid and media filename are required")
	}
	if !safeOwnerName.MatchString(companyUuid) {
		return "", fmt.Errorf("refusing company id with unexpected characters")
	}
	if !SafeMediaName(mediaFilename) {
		return "", fmt.Errorf("refusing media name with unexpected characters")
	}

	dirPath := filepath.Join(soundsBasePath, companyUuid)
	if err := os.MkdirAll(dirPath, 0755); err != nil {
		logger.Error("failed to create directory", zap.String("path", dirPath), zap.Error(err))
		return "", err
	}
	filePath := filepath.Join(dirPath, mediaFilename)

	if st, err := os.Stat(filePath); err == nil && st.Size() > 0 {
		logger.Debug("media file already exists", zap.String("path", filePath))
		return filePath, nil
	}

	status, err := fetchFromMediaAPI(config, logger, companyUuid, "greeting", mediaFilename, filePath)
	if err != nil && (status == http.StatusNotFound || status == http.StatusUnprocessableEntity) {
		status, err = fetchFromMediaAPI(config, logger, stockOwner, stockType, mediaFilename, filePath)
		if err == nil {
			logger.Info("media file taken from the stock recordings", zap.String("company", companyUuid), zap.String("media", mediaFilename))
		}
	}
	if err != nil {
		logger.Error("failed to download media file", zap.String("company", companyUuid), zap.String("media", mediaFilename), zap.Int("status", status), zap.Error(err))
		if status == 0 {
			// No answer in time (or no answer at all): finish it off the call path.
			finishInBackground(config, logger, companyUuid, mediaFilename, filePath)
		}
		return "", err
	}
	logger.Info("media file downloaded successfully", zap.String("path", filePath))
	return filePath, nil
}

func finishInBackground(config HTTPAPIConfig, logger *zap.Logger, companyUuid, mediaFilename, filePath string) {
	if _, busy := backgroundFetches.LoadOrStore(filePath, true); busy {
		return
	}
	go func() {
		defer backgroundFetches.Delete(filePath)
		status, err := fetchWith(backgroundClient, config, logger, companyUuid, "greeting", mediaFilename, filePath)
		if err != nil && (status == http.StatusNotFound || status == http.StatusUnprocessableEntity) {
			status, err = fetchWith(backgroundClient, config, logger, stockOwner, stockType, mediaFilename, filePath)
		}
		if err != nil {
			logger.Warn("background media fetch failed", zap.String("company", companyUuid), zap.String("media", mediaFilename), zap.Int("status", status), zap.Error(err))
			return
		}
		logger.Info("media file downloaded in the background; the next call will play it", zap.String("path", filePath))
		// Convert now as well, so the next call does not pay for it. Without
		// ffmpeg this fails quietly and the original is used, as on the call path.
		_ = convertMediaForFreeSwitch(filePath, freeSwitchMediaPath(filePath))
	}()
}

// playableAsIs reports whether FreeSWITCH can open a file without conversion on
// this switch: mp3 through mod_shout, wav through mod_sndfile. Other uploads
// (m4a, ogg, webm, aac, flac) need ffmpeg.
func playableAsIs(path string) bool {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".mp3", ".wav":
		return true
	}
	return false
}

func ensureFreeSwitchMediaFile(config HTTPAPIConfig, logger *zap.Logger, companyUuid string, mediaFilename string, soundsBasePath string) (string, error) {
	originalPath, err := downloadMediaFile(config, logger, companyUuid, mediaFilename, soundsBasePath)
	if err != nil {
		return "", err
	}

	convertedPath := freeSwitchMediaPath(originalPath)
	if st, err := os.Stat(convertedPath); err == nil && st.Size() > 0 {
		logger.Debug("converted media file already exists", zap.String("path", convertedPath))
		return convertedPath, nil
	}

	if err := convertMediaForFreeSwitch(originalPath, convertedPath); err != nil {
		// Without a conversion the original is still the right answer when the
		// switch can play it. Returning nothing here used to silence the prompt.
		if playableAsIs(originalPath) {
			logger.Warn("media conversion failed, the original file is used as it is",
				zap.String("path", originalPath), zap.Error(err))
			return originalPath, nil
		}
		logger.Error("media conversion failed and the switch cannot play the original",
			zap.String("path", originalPath), zap.Error(err))
		return "", err
	}

	logger.Info("media file converted successfully", zap.String("source", originalPath), zap.String("path", convertedPath))
	return convertedPath, nil
}

func freeSwitchMediaPath(originalPath string) string {
	return originalPath + freeSwitchMediaSuffix
}

func convertMediaForFreeSwitch(inputPath string, outputPath string) error {
	ffmpegPath := strings.TrimSpace(os.Getenv("FFMPEG_PATH"))
	if ffmpegPath == "" {
		ffmpegPath = "ffmpeg"
	}
	if _, err := exec.LookPath(ffmpegPath); err != nil {
		return fmt.Errorf("ffmpeg not available: %w", err)
	}

	tmp, err := os.CreateTemp(filepath.Dir(outputPath), "."+filepath.Base(outputPath)+".*.convert")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	_ = tmp.Close()

	ctx, cancel := context.WithTimeout(context.Background(), mediaConvertTimout)
	defer cancel()
	cmd := exec.CommandContext(ctx,
		ffmpegPath,
		"-y",
		"-nostdin",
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
	if st, err := os.Stat(tmpPath); err != nil || st.Size() <= 44 {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("ffmpeg produced no audio")
	}
	_ = os.Chmod(tmpPath, 0644)
	if err := os.Rename(tmpPath, outputPath); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}

// MakeMediaURL returns a local path the switch can play for a company's media
// file, fetching and converting it once if need be, or "" when it cannot be had.
func MakeMediaURL(config HTTPAPIConfig, logger *zap.Logger, parentUuid string, filename string) string {
	mediaPath, err := ensureFreeSwitchMediaFile(config, logger, parentUuid, filename, SoundsPath())
	if err != nil {
		logger.Error("failed to download media greeting", zap.String("company", parentUuid), zap.String("media", filename), zap.Error(err))
		return ""
	}
	return mediaPath
}

// MakeExternalAPIURL constructs a complete external API URL by combining the HTTP external API address
// with the endpoint path. This creates a proper URL for accessing external API endpoints.
func MakeExternalAPIURL(config HTTPAPIConfig, endpoint string) string {
	return fmt.Sprintf("%s%s", config.HTTPExternalAPIAddr, endpoint)
}

// UpdateMediaURL replaces a stored media name with the local path the switch
// can play, or with "" when the file cannot be had.
func UpdateMediaURL(config HTTPAPIConfig, logger *zap.Logger, companyUUID string, mediaURL *string) {
	if *mediaURL != "" {
		*mediaURL = MakeMediaURL(config, logger, companyUUID, *mediaURL)
	}
}
