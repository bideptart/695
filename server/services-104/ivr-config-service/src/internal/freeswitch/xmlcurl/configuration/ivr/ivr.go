// Package ivr provides FreeSWITCH IVR (Interactive Voice Response) configuration management.
// It handles the generation of XML configuration for FreeSWITCH IVR menus, including
// media URLs, call routing, and menu option processing.
package ivr

import (
	"context"
	"errors"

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

// Stock prompts, by absolute path so FreeSWITCH never has to guess a sound
// prefix or a sample-rate folder. Both files ship with the switch.
const (
	StockInvalidSound = "/etc/freeswitch/sounds/en/us/callie/ivr/8000/ivr-that_was_an_invalid_entry.wav"
	StockExitSound    = "/etc/freeswitch/sounds/en/us/callie/voicemail/8000/vm-goodbye.wav"
	// The name older menus store for "use the stock invalid prompt".
	legacyStockInvalid = "ivr/ivr-that_was_an_invalid_entry.wav"
	// Played in place of a menu prompt that cannot be fetched. mod_ivr leaves a
	// menu at once when it has nothing to play (goodbye, hang up), so an empty
	// prompt turned a missing recording into a dead number. A short silence
	// keeps the menu listening for keys instead.
	NoPromptGreeting = "silence_stream://1500"
)

// updateMediaUrls resolves every prompt slot of the menu to a file the switch
// can play, and fills the four fields the ivr.conf template renders.
//
//	welcome  played once, before the menu prompt, on the first pass only
//	menu     the menu prompt; on its own on every repeat
//	invalid  after a key that matches nothing; the stock prompt when unset
//	exit     when the menu gives up; the stock goodbye when unset
//
// The welcome slot was saved by the portal but never rendered, so ten menus'
// welcome recordings were never heard.
func (ivr Ivr) updateMediaUrls(ivrResponse *datastore.IVR, companyUuID string) {
	config := common.HTTPAPIConfig{
		HTTPExternalAPIAddr: ivr.httpExternalAPIAddr,
		HTTPMediaAPIAddr:    ivr.httpMediaAPIAddr,
	}
	media := &ivrResponse.Setting.Media

	// The menu prompt is always on in the portal, so its value is used even
	// when an old record left the flag unset.
	menu := ""
	if media.Menu.Value != "" {
		menu = common.MakeMediaURL(config, ivr.logger, companyUuID, media.Menu.Value)
	}
	welcome := ""
	if media.Welcome.Enabled && media.Welcome.Value != "" {
		welcome = common.MakeMediaURL(config, ivr.logger, companyUuID, media.Welcome.Value)
	}
	switch {
	case welcome != "" && menu != "":
		ivrResponse.GreetLong = "file_string://" + welcome + "!" + menu
	case menu != "":
		ivrResponse.GreetLong = menu
	case welcome != "":
		ivrResponse.GreetLong = welcome
	default:
		ivrResponse.GreetLong = NoPromptGreeting
	}
	ivrResponse.GreetShort = menu
	if ivrResponse.GreetShort == "" {
		ivrResponse.GreetShort = NoPromptGreeting
	}

	ivrResponse.InvalidSound = StockInvalidSound
	if media.Invalid.Enabled && media.Invalid.Value != "" && media.Invalid.Value != legacyStockInvalid {
		if p := common.MakeMediaURL(config, ivr.logger, companyUuID, media.Invalid.Value); p != "" {
			ivrResponse.InvalidSound = p
		}
	}

	ivrResponse.ExitSound = StockExitSound
	if media.Exit.Enabled && media.Exit.Value != "" {
		if p := common.MakeMediaURL(config, ivr.logger, companyUuID, media.Exit.Value); p != "" {
			ivrResponse.ExitSound = p
		}
	}

	// Kept for anything that still reads the slots directly.
	media.Menu.Value = menu
	media.Invalid.Value = ivrResponse.InvalidSound

	if menu == "" {
		ivr.logger.Warn("menu prompt could not be fetched; the menu plays a short silence and still answers keys",
			zap.String("company", companyUuID), zap.String("menu", ivrResponse.Uuid))
	}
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
