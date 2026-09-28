package asr

import (
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/radovskyb/watcher"
	"go.uber.org/zap"
)

type ASR struct {
	logger            *zap.Logger
	asrJsonPath       string
	asrrecordPath     string
	asrTranscriptPath string
	asrProcessedPath  string
	jwtSecretKey      []byte
	deepgramAPIKey    string
	azureLangEndpoint string
	azureLangKey      string
	azureLangAPIVer   string
	PrivateCallSecret string
	provider          TranscriptionProvider
}

func New(jwtSecretKey []byte, asrJsonPath string, asrrecordPath string, asrTranscriptPath string, asrProcessedPath string, azureLangEndpoint string, azureLangKey string, azureLangAPIVer string, provider TranscriptionProvider, PrivateCallSecret string, logger *zap.Logger) error {
	asr := &ASR{
		jwtSecretKey:      jwtSecretKey,
		asrJsonPath:       asrJsonPath,
		asrrecordPath:     asrrecordPath,
		asrTranscriptPath: asrTranscriptPath,
		asrProcessedPath:  asrProcessedPath,
		azureLangEndpoint: azureLangEndpoint,
		azureLangKey:      azureLangKey,
		azureLangAPIVer:   azureLangAPIVer,
		provider:          provider,
		PrivateCallSecret: PrivateCallSecret,
		logger:            logger,
	}
	w := watcher.New()
	// If SetMaxEvents is not set, the default is to send all events.
	// w.SetMaxEvents(10)

	// Only notify rename and move events.
	w.FilterOps(watcher.Write, watcher.Create, watcher.Move)

	go func() {
		for {
			select {
			case event := <-w.Event:
				if event.Name() != "" && strings.HasSuffix(event.Name(), ".json") && !strings.HasSuffix(event.Name(), "wav.json") {
					fmt.Printf("event.Path: %v\n", event.Path)
					if strings.Contains(event.Path, "/json/") {
						ok := asr.transcript(event.Path, logger)
						if !ok {
							err := os.Rename(event.Path, strings.Replace(event.Path, "json", "failed", 1))
							logger.Error("transcript error:"+event.Name(), zap.Error(err))
						}
					} else if strings.Contains(event.Path, "/transcript/") {
						ok := asr.uploadTranscript(event.Path, logger)
						if !ok {
							err := os.Rename(event.Path, strings.Replace(event.Path, "transcript", "failed", 1))
							logger.Error("upload transcript event error:"+event.Name(), zap.Error(err))
						}
					}
				}
			case err := <-w.Error:
				logger.Fatal("add watcher err:", zap.Error(err))
			case <-w.Closed:
				return
			}
		}
	}()

	if err := w.Add(asrJsonPath); err != nil {
		logger.Fatal("add watcher failed:", zap.Error(err))
	}
	if err := w.Add(asrTranscriptPath); err != nil {
		logger.Fatal("add watcher failed:", zap.Error(err))
	}

	// Print a list of all of the files and folders currently
	// being watched and their paths.
	for path := range w.WatchedFiles() {
		if path != "" && strings.HasSuffix(path, ".json") && !strings.HasSuffix(path, "wav.json") {
			fmt.Printf("Path: %v\n", path)
			if strings.Contains(path, "/json/") {
				ok := asr.transcript(path, logger)
				if !ok {
					err := os.Rename(path, strings.Replace(path, "json", "failed", 1))
					logger.Error("transcript error:"+path, zap.Error(err))
				}
			} else if strings.Contains(path, "/transcript/") {
				ok := asr.uploadTranscript(path, logger)
				if !ok {
					err := os.Rename(path, strings.Replace(path, "transcript", "failed", 1))
					logger.Error("upload transcript error:"+path, zap.Error(err))
				}
			}
		}
	}

	// Trigger 2 events after watcher started.
	go func() {
		w.Wait()
		w.TriggerEvent(watcher.Create, nil)
		w.TriggerEvent(watcher.Write, nil)
		w.TriggerEvent(watcher.Move, nil)
	}()

	// Start the watching process - it'll check for changes every 10 seconds.
	go func() {
		if err := w.Start(time.Millisecond * 10000); err != nil {
			logger.Fatal("Start failed:", zap.Error(err))
		}
	}()
	return nil
}
