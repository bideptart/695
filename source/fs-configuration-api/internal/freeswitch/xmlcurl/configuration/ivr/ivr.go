// Package ivr provides FreeSWITCH IVR (Interactive Voice Response) configuration management.
// It handles the generation of XML configuration for FreeSWITCH IVR menus, including
// media URLs, call routing, and menu option processing.
package ivr

import (
	"context"
	"errors"
	"fmt"

	"strconv"
	"strings"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/freeswitch/xmlcurl/configuration/common"
	"go.uber.org/zap"
)

// Default configuration values for IVR operations
const (
	DefaultTimeZone          = "America/New_York"
	DefaultCallTimeout       = 20
	DefaultCallOutTimeout    = 30
	DefaultPrefix            = ""
	DefaultMaxExecTimeout    = "10000" // Default timeout for max failure/timeout execution in ms
	DefaultCallTypeTimeout   = "45"    // Default timeout for call type operations in seconds
	DefaultDigitLen          = "4"     // Default maximum digits allowed for input
	DefaultInterDigitTimeout = "3000"  // Default timeout between digit inputs in ms
)

// Ivr represents an IVR configuration manager that handles FreeSWITCH IVR menu generation.
// It manages database operations, logging, and media URL construction for IVR systems.
type Ivr struct {
	ds                  datastore.DS // Database interface for IVR data retrieval
	logger              *zap.Logger  // Structured logger for operation tracking
	httpExternalAPIAddr string       // External API address for HTTP operations
	httpMediaAPIAddr    string       // Media API address for media file URLs
	defaultTrunk        string       // Default trunk configuration for calls
}

// New creates a new Ivr instance with the provided dependencies.
// It validates that required parameters (datastore and logger) are not nil.
// Returns an error if validation fails.
func New(ds datastore.DS, logger *zap.Logger, defaultTrunk string, httpExternalAddr string, httpMediaAPIAddr string) (Ivr, error) {
	if ds == nil {
		return Ivr{}, errors.New("datastore cannot be nil")
	}
	if logger == nil {
		return Ivr{}, errors.New("logger cannot be nil")
	}

	ivr := Ivr{
		ds:                  ds,
		logger:              logger,
		httpExternalAPIAddr: httpExternalAddr,
		httpMediaAPIAddr:    httpMediaAPIAddr,
		defaultTrunk:        defaultTrunk,
	}
	return ivr, nil
}

// updateMediaUrls updates all media URLs in the IVR response with the company UUID prefix.
// This ensures that media files are properly referenced with the company-specific path.
func (ivr Ivr) updateMediaUrls(ivrResponse *datastore.IVR, companyUuID string) {
	config := common.HTTPAPIConfig{
		HTTPExternalAPIAddr: ivr.httpExternalAPIAddr,
		HTTPMediaAPIAddr:    ivr.httpMediaAPIAddr,
	}

	// Update all IVR media URLs using the common function
	common.UpdateMediaURL(config, ivr.logger, companyUuID, &ivrResponse.Setting.Media.Menu.Value)
	fmt.Printf("ivrResponse.Setting.Media.Invalid.Value: %v\n", ivrResponse.Setting.Media.Invalid.Value)
	if ivrResponse.Setting.Media.Invalid.Value == "" || ivrResponse.Setting.Media.Invalid.Value == "ivr/ivr-that_was_an_invalid_entry.wav" {
		ivrResponse.Setting.Media.Invalid.Value = "ivr/ivr-that_was_an_invalid_entry.wav"
	} else {
		common.UpdateMediaURL(config, ivr.logger, companyUuID, &ivrResponse.Setting.Media.Invalid.Value)
	}
	// common.UpdateMediaURL(config, ivr.logger, companyUuID, &ivrResponse.Setting.Media.Exit.Value)

}

// IvrDialplanXML generates IVR dialplan XML configuration for FreeSWITCH.
// It takes context information, domain, IVR UUID, and company UUID to build
// the complete IVR configuration with media URLs and call routing options.
// Returns the IVR configuration and a boolean indicating success.
func (ivr Ivr) IvrDialplanXML(ctx context.Context, context string, domain string, ivrUuid string, companyUuID string) (datastore.IVR, bool) {
	i, ok := ivr.ivrXML(ctx, domain, ivrUuid, companyUuID)
	if !ok {
		ivr.logger.Debug("Error in IvrDialplanXML")
		return datastore.IVR{}, false
	}
	return i, true
}

// ivrXML is the internal implementation for generating IVR XML configuration.
// It handles data retrieval, validation, media URL processing, and menu option generation.
// This function performs the core business logic for IVR configuration building.
// isAnnouncement reports whether a key just plays a recording. Both spellings
// are stored: the screen writes MESSAGE, older menus carry GREETING.
func isAnnouncement(forwardType string) bool {
	switch strings.ToUpper(forwardType) {
	case "MESSAGE", "GREETING":
		return true
	}
	return false
}

func (ivr Ivr) ivrXML(ctx context.Context, domain string, ivrUuid string, companyUuID string) (datastore.IVR, bool) {
	if domain == "" || ivrUuid == "" {
		return datastore.IVR{}, false
	}

	ivrResponse, ok := ivr.ds.IvrsLookup(ivrUuid, domain)
	if !ok {
		return datastore.IVR{}, false
	}

	// Update media URLs with company UUID prefix
	ivr.updateMediaUrls(&ivrResponse, companyUuID)

	if ivrResponse.GenericKeys.FailureAction.Type != "" {
		ivrResponse.MaxFailureExec = ivr.callType(ivrResponse.GenericKeys.FailureAction.Type, ivrResponse.GenericKeys.FailureAction.Value, domain, DefaultCallTypeTimeout, "F", ivrResponse.GenericKeys.FailureAction.Name)
	}

	if ivrResponse.GenericKeys.TimeoutAction.Type != "" {
		ivrResponse.MaxTimeoutExec = ivr.callType(ivrResponse.GenericKeys.TimeoutAction.Type, ivrResponse.GenericKeys.TimeoutAction.Value, domain, DefaultCallTypeTimeout, "T", ivrResponse.GenericKeys.TimeoutAction.Name)
	}

	// Ensure timeout has a valid value
	if ivrResponse.Timeout == "" {
		ivrResponse.Timeout = "5000" // Default timeout in milliseconds
	}

	ivrMenu := []datastore.IVRMenuOptions{}
	mediaConfig := common.HTTPAPIConfig{
		HTTPExternalAPIAddr: ivr.httpExternalAPIAddr,
		HTTPMediaAPIAddr:    ivr.httpMediaAPIAddr,
	}
	for _, ut := range ivrResponse.Options {
		if ut.Type == "" {
			ut.Type = "HANGUP"
		}
		// An announcement key set to bring the caller back uses mod_ivr's own
		// play-and-return action. Every other key - and every announcement key
		// that has not opted in - still transfers, which ends the call once the
		// recording has played. That was the only behaviour until now, so an
		// unset flag changes nothing.
		if ut.ReturnToMenu && isAnnouncement(ut.Type) {
			if soundPath := common.MakeMediaURL(mediaConfig, ivr.logger, companyUuID, ut.Value); soundPath != "" {
				ivrMenu = append(ivrMenu, datastore.IVRMenuOptions{
					Action: "menu-play-sound",
					Digits: ut.Key,
					Param:  soundPath,
				})
				continue
			}
			// The recording could not be fetched. Fall through to the transfer
			// rather than emit a menu entry that plays nothing.
			ivr.logger.Warn("announcement key cannot return to the menu, its recording could not be fetched",
				zap.String("company", companyUuID), zap.String("media", ut.Value), zap.Int("key", ut.Key))
		}
		ivrMenu = append(ivrMenu, datastore.IVRMenuOptions{
			Action: "menu-exec-app",
			Digits: ut.Key,
			Param:  ivr.callType(ut.Type, ut.Value, domain, DefaultCallTypeTimeout, strconv.Itoa(ut.Key), ut.Name),
		})
	}
	ivrResponse.IVRMenuOptions = ivrMenu
	ivrResponse.DigitLen = DefaultDigitLen // allowing 4 digits to be sent
	ivrResponse.InterDigitTimeout = DefaultInterDigitTimeout
	return ivrResponse, true
}
