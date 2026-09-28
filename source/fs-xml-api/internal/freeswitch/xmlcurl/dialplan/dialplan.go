package dialplan

import (
	"context"
	"fmt"
	"regexp"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"bitbucket.org/capanicus/ucaas-xml-api/internal/docstore"
	"go.uber.org/zap"
)

const (
	DefaultTimeZone       = "America/Los_Angeles"
	DefaultCallTimeout    = 45
	DefaultCallOutTimeout = 45
	DefaultPrefix         = ""
	InternationalTrunk    = ""
	CustomIVRPath         = "/usr/share/freeswitch/sounds/custom/en/ivr/"
)

type Dialplan struct {
	ds                        datastore.DS
	queueStore                datastore.QueueStore
	aiStore                   datastore.AIStore
	dcs                       docstore.DS
	defaultVoicemailExtension string
	defaultTrunk              string
	defaultAreaCode           string
	recordingPath             string
	outboundRegex             *regexp.Regexp
	allowedRegex              *regexp.Regexp
	numberRegex               *regexp.Regexp
	logger                    *zap.Logger
	httpExternalAPIAddr       string
	httpMediaAPIAddr          string
	httpRatesAddr             string
	kamailioRPCAddr           string
	PrivateCallSecret         string
	aiExtension               string
	aiUrl                     string
	databasePrefix            string
	baseDomain                string
}

func New(ds datastore.DS, queueStore datastore.QueueStore, aiStore datastore.AIStore, defaultVoicemailExtension string, defaultTrunk string, recordingPath string, httpExternalAddr string, httpMediaAddr string, httpRatesAddr string, kamailioRPCAddr string, PrivateCallSecret string, aiExtension string, aiUrl string, dcs docstore.DS, databasePrefix string, baseDomain string, logger *zap.Logger) (Dialplan, error) {
	d := Dialplan{
		ds:                        ds,
		queueStore:                queueStore,
		aiStore:                   aiStore,
		dcs:                       dcs,
		defaultVoicemailExtension: defaultVoicemailExtension,
		defaultTrunk:              defaultTrunk,
		aiExtension:               aiExtension,
		aiUrl:                     aiUrl,
		defaultAreaCode:           "",
		recordingPath:             recordingPath,
		httpExternalAPIAddr:       httpExternalAddr,
		httpMediaAPIAddr:          httpMediaAddr,
		httpRatesAddr:             httpRatesAddr,
		kamailioRPCAddr:           kamailioRPCAddr,
		PrivateCallSecret:         PrivateCallSecret,
		outboundRegex:             regexp.MustCompile(`^(\*67)?\+?(\d+)$`),
		allowedRegex:              regexp.MustCompile(`^\+?1(\d+)$`),
		numberRegex:               regexp.MustCompile(`[^0-9]`),
		baseDomain:                baseDomain,
		databasePrefix:            databasePrefix,
		logger:                    logger,
	}

	// err := d.loadData()
	// if err != nil {
	// 	return d, err
	// }
	return d, nil
}

func (d Dialplan) NumberDialplanXML(ctx context.Context, context string, cidName string, cidNumber string, channelID string, callDestination string, sipCallId string) (datastore.XML, bool) {
	callDestination = d.numberRegex.ReplaceAllString(callDestination, "") // remove + from number
	var numberResponse datastore.Number
	numberResponse, ok := d.ds.NumberLookup(callDestination)
	if !ok {
		d.logger.Debug("error in numberResponse")
		return datastore.XML{}, false
	}
	x, ok := d.inboundDialplanXML(ctx, context, numberResponse, channelID, callDestination, cidNumber, sipCallId)
	if !ok {
		d.logger.Debug("Error in inboundDialplanXML")
		return datastore.XML{}, false
	}
	return x, true
}

func (d Dialplan) ExtensionXML(dp datastore.DialplanParams) (datastore.XML, bool) {
	x := datastore.XML{}
	x.Context = dp.Context
	x.Extension = dp.DestinationNumber
	x.Domain = dp.Domain
	callCallerInfo, ok := d.ds.UserLookup(dp.DestinationNumber, dp.Domain)
	if !ok {
		d.logger.Info("callerinfo not found for extensionxml", zap.String("user", dp.User))
		return x, false
	}

	if len(dp.EffectiveCallerIDNumber) <= 6 { // check if internal calls
		x.Actions = append(x.Actions,
			d.addSetAction("export", fmt.Sprintf("contact_name=%s", strings.TrimSpace(callCallerInfo.Name))),
			d.addSetAction("export", fmt.Sprintf("contact_uuid=%s", dp.DestinationNumber)),
		)
	} else {
		x.Actions = append(x.Actions,
			d.addSetAction("export", fmt.Sprintf("agent_name=%s", strings.TrimSpace(callCallerInfo.Name))),
			d.addSetAction("export", fmt.Sprintf("agent_extension=%s", dp.DestinationNumber)),
		)
	}
	x.Actions = append(x.Actions, d.extenXML(dp, callCallerInfo)...)
	return x, true
}

func (d Dialplan) GroupDialplanXML(dp datastore.DialplanParams) (datastore.XML, bool) {
	x := datastore.XML{}
	x.Context = dp.Context
	x.Extension = dp.DestinationNumber
	x.Domain = dp.Domain
	// sanitize group name
	dp.DestinationNumber = strings.TrimPrefix(dp.DestinationNumber, "")

	groupResponse, ok := d.ds.GroupLookup(dp.DestinationNumber, dp.Domain)
	if !ok {
		return datastore.XML{}, false
	}
	x.Actions = append(x.Actions, d.groupXML(groupResponse, dp)...)
	if !ok {
		d.logger.Debug("Error in GroupDialplanXML")
		return datastore.XML{}, false
	}
	return x, true
}

func (d Dialplan) VoicemailGroupDialplanXML(dp datastore.DialplanParams) (datastore.XML, bool) {
	x := datastore.XML{}
	x.Context = dp.Context
	x.Extension = dp.DestinationNumber
	x.Domain = dp.Domain
	x.Actions = append(x.Actions, d.addSetAction("set", "forward_type=VOICEMAILGROUP"))
	x.Actions = append(x.Actions, datastore.ActionXML{
		Application: "set",
		Data:        fmt.Sprintf("group_members=%s", dp.DestinationNumber),
	})
	mu := "DEFAULT"
	if dp.VoicemailGreeting != "" && dp.VoicemailGreeting != "DEFAULT" {
		mu = d.getLocalMediaPath(dp.CompanyUuid, dp.VoicemailGreeting)
	}
	x.Actions = append(x.Actions, d.saveVoicemailXML(true, mu)...)

	return x, true
}

func (d Dialplan) VoicemailDialplanXML(dp datastore.DialplanParams) (datastore.XML, bool) {
	x := datastore.XML{
		Context:   dp.Context,
		Extension: dp.DestinationNumber,
		Domain:    dp.Domain,
	}

	// Trim any accidental prefix, then build the basic forward set
	dp.DestinationNumber = strings.TrimPrefix(dp.DestinationNumber, "")
	x.Actions = append(x.Actions,
		d.addSetAction("set", "forward_type=VOICEMAIL"),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", dp.DestinationNumber)))

	// Pick greeting: DEFAULT or custom URL
	mu := "DEFAULT"
	if dp.VoicemailGreeting != "" && dp.VoicemailGreeting != "DEFAULT" {
		mu = d.getLocalMediaPath(dp.CompanyUuid, dp.VoicemailGreeting)
	} else {
		// Lookup the user behind that mailbox
		callerInfo, ok := d.ds.UserLookup(dp.DestinationNumber, dp.Domain)
		if !ok {
			// On failure, still return an XML that says “UNKNOWN_ERR”
			x.Actions = append(x.Actions,
				d.addSetAction("set", "DIALSTATUS=UNKNOWN_ERR"),
			)
			d.logger.Info("callerinfo not found for voicemailxml", zap.String("user", dp.DestinationNumber))
			return x, true
		}

		// If we found a valid user, add their name & accountcode
		x.Actions = append(x.Actions,
			d.addSetAction("set", fmt.Sprintf("forward_name=%s", callerInfo.Name)),
			d.addSetAction("set", fmt.Sprintf("accountcode=%s", callerInfo.CompanyUuid.String)),
		)
		if callerInfo.Media.Voicemail.Enabled && callerInfo.Media.Voicemail.Value != "DEFAULT" {
			mu = d.getLocalMediaPath(callerInfo.CompanyUuid.String, callerInfo.Media.Voicemail.Value)
		}
	}
	x.Actions = append(x.Actions, d.saveVoicemailXML(true, mu)...)
	return x, true
}

// func (d Dialplan) VoicemailGroupDialplanXML(dp datastore.DialplanParams) (datastore.XML, bool) {
// 	x := datastore.XML{}
// 	x.Context = dp.Context
// 	x.Extension = dp.DestinationNumber
// 	x.Domain = dp.Domain
// 	dbName := "mcm_" + strings.TrimSuffix(dp.Domain, ".mycountrymobile.com")
// 	groupResponse, ok := d.ds.GroupLookup(dp.DestinationNumber, dp.Domain, dbName)
// 	if !ok {
// 		x.Actions = append(x.Actions, datastore.ActionXML{
// 			Application: "export",
// 			Data:        "DIALSTATUS=UNKNOWN_ERR",
// 		})
// 		d.logger.Info("voicemail group info not!!!", zap.String("vmgroup", dp.DestinationNumber))
// 		return datastore.XML{}, false
// 	}
// 	x.Actions = append(x.Actions, datastore.ActionXML{
// 		Application: "set",
// 		Data:        "forward_type=VOICEMAILGROUP",
// 	})
// 	x.Actions = append(x.Actions, datastore.ActionXML{
// 		Application: "set",
// 		Data:        fmt.Sprintf("forward_name=%s", groupResponse.Name),
// 	})
// 	x.Actions = append(x.Actions, datastore.ActionXML{
// 		Application: "set",
// 		Data:        fmt.Sprintf("forward_value=%s", dp.DestinationNumber),
// 	})
// 	mem := ""
// 	for _, ut := range groupResponse.Members {
// 		if mem == "" {
// 			mem = ut.Value
// 		} else {
// 			mem = mem + "," + ut.Value
// 		}
// 	}
// 	x.Actions = append(x.Actions, datastore.ActionXML{
// 		Application: "set",
// 		Data:        fmt.Sprintf("group_members=%s", mem),
// 	})
// 	mu := "DEFAULT"
// 	if groupResponse.VoicemailSetting.Greeting != "" && groupResponse.VoicemailSetting.Greeting != "DEFAULT" {
// 		mu = d.makeMediaUrl(dp.Accountcode, groupResponse.VoicemailSetting.Greeting)
// 	}
// 	x.Actions = append(x.Actions, d.saveVoicemailXML(true, mu)...)

// 	return x, true
// }

// func (d Dialplan) VoicemailDialplanXML(ctx context.Context, context string, domain string, vm string, user string, uuid string) (datastore.XML, bool) {
// 	vm = strings.TrimPrefix(vm, "")
// 	x := datastore.XML{}
// 	x.Context = context
// 	x.Extension = vm
// 	x.Domain = domain

// 	// stop any existing recording
// 	x.Actions = append(x.Actions, datastore.ActionXML{
// 		Application: "stop_record_session",
// 		Data:        fmt.Sprintf("data=%s/%s.wav", d.recordingPath, uuid),
// 	})
// 	x.Actions = append(x.Actions, datastore.ActionXML{
// 		Application: "unset",
// 		Data:        "sip_h_X-Record",
// 	})
// 	x.Actions = append(x.Actions, datastore.ActionXML{
// 		Application: "set",
// 		Data:        "record_seconds=0",
// 	})
// 	if vm == "default" {
// 		x.Actions = append(x.Actions, d.saveVoicemailXML(true, "")...)
// 	} else {
// 		mu := d.makeMediaUrl(user, vm)
// 		x.Actions = append(x.Actions, d.saveVoicemailXML(true, mu)...)
// 	}
// 	return x, true
// }

func (d Dialplan) QueueDialplanXML(ctx context.Context, dp datastore.DialplanParams) (datastore.XML, bool) {
	x := datastore.XML{
		Context:   dp.Context,
		Extension: dp.DestinationNumber,
		Domain:    dp.Domain,
	}
	if d.queueStore == nil {
		d.logger.Error("queue store is not configured")
		return datastore.XML{}, false
	}
	var queueInfo datastore.QueueInfoData
	queueInfo, ok := d.queueStore.QueueLookup(dp.DestinationNumber, dp.Domain)
	if !ok {
		d.logger.Debug("Error in QueueDialplanXML")
		return datastore.XML{}, false
	}
	x.Actions = append(x.Actions, d.queueXML(queueInfo, dp)...)
	return x, true
}

func (d Dialplan) ClientDialplanXML(ctx context.Context, dp datastore.DialplanParams) (datastore.XML, bool) {
	x := datastore.XML{
		Context:   dp.Context,
		Extension: dp.DestinationNumber,
		Domain:    dp.Domain,
	}
	if d.queueStore == nil {
		d.logger.Error("queue store is not configured")
		return datastore.XML{}, false
	}
	var clientInfo datastore.ClientInfoData
	clientInfo, ok := d.queueStore.ClientLookup(dp.DestinationNumber, dp.Domain)
	if !ok {
		d.logger.Debug("Error in ClientDialplanXML")
		return datastore.XML{}, false
	}
	x.Actions = append(x.Actions, d.clientXML(clientInfo, dp)...)
	return x, true
}

func (d Dialplan) IVRDialplanXML(ctx context.Context, dp datastore.DialplanParams) (datastore.XML, bool) {
	x := datastore.XML{
		Context:   dp.Context,
		Extension: dp.DestinationNumber,
		Domain:    dp.Domain,
	}
	// ivrResponse, ok := d.dcs.GetIVRCache(fmt.Sprintf("ivr:%s@%s", destinationNumber, domain))
	// if !ok {
	// di, ok := d.ds.GetDbInfo(domain)
	// if !ok {
	// 	return datastore.XML{}, false
	// }
	ivrResponse, ok := d.ds.IvrsLookup(dp.DestinationNumber, dp.Domain)
	if !ok {
		return datastore.XML{}, false
	}
	// 	d.dcs.SetIVRCache(ivrResponse, fmt.Sprintf("ivr:%s@%s", destinationNumber, domain))
	// }
	x.Actions = append(x.Actions, d.ivrXML(ivrResponse, dp)...)
	return x, true
}

func (d Dialplan) AIDialplanXML(ctx context.Context, dp datastore.DialplanParams) (datastore.XML, bool) {
	x := datastore.XML{
		Context:   dp.Context,
		Extension: dp.DestinationNumber,
		Domain:    dp.Domain,
	}
	aiResponse := datastore.AIReceptionist{}
	ok := false
	if strings.Contains(dp.Domain, "mycountrymobile.com") {
		if d.aiStore == nil {
			return datastore.XML{}, false
		}
		aiResponse, ok = d.aiStore.AIReceptionistNewLookup(dp.DestinationNumber, dp.CompanyUuid)
		if !ok {
			return datastore.XML{}, false
		}
	} else {
		aiResponse, ok = d.ds.AIReceptionistLookup(dp.DestinationNumber, dp.Domain)
		if !ok {
			return datastore.XML{}, false
		}
	}
	x.Actions = append(x.Actions, d.aiXML(aiResponse, dp)...)
	return x, true
}

func (d Dialplan) AttXferXML(ctx context.Context, context string, xferUser string, channelID string, destinationNumber string, xferDomain string) (datastore.XML, bool) {
	d.logger.Info("Getting Logs for ", zap.String("xferDomain", xferUser), zap.String("xferUser", xferDomain))
	x, ok := d.attXferXML(ctx, context, destinationNumber, xferUser, xferDomain)
	if !ok {
		d.logger.Debug("Error in AttXferXML")
		return datastore.XML{}, false
	}
	return x, true
}

// func (d Dialplan) XferXML(ctx context.Context, context string, xferUser string, channelID string, destinationNumber string, xferDomain string) (datastore.XML, bool) {
// 	x, ok := d.xferDialplanXML(ctx, context, channelID, destinationNumber, xferUser, xferDomain)
// 	if !ok {
// 		d.logger.Debug("Error in XferXML")
// 		return datastore.XML{}, false
// 	}
// 	return x, true
// }

func (d Dialplan) XferXML(ctx context.Context, dp datastore.DialplanParams, xferUser string) (datastore.XML, bool) {
	x, ok := d.xferDialplanXML(ctx, dp, xferUser)
	if !ok {
		d.logger.Debug("Error in XferXML")
		return datastore.XML{}, false
	}
	return x, true
}

func (d Dialplan) ConferenceXML(ctx context.Context, dp datastore.DialplanParams) (datastore.XML, bool) {
	x := d.conferenceXML(dp)
	return x, true
}

func (d Dialplan) NumberXML(dp datastore.DialplanParams) (datastore.XML, bool) {
	// Initialize XML structure
	x := datastore.XML{
		Context:   dp.Context,
		Extension: dp.User,
		Domain:    dp.Domain,
	}

	// Lookup user info
	userInfo, ok := d.lookupUser(dp)
	if !ok {
		d.logger.Error("user lookup failed", zap.String("user", dp.User), zap.String("domain", dp.Domain))
		return x, false
	}

	if normalizeOutboundRowOwner(dp.OutboundRowOwner) != "technical" {
		x.Actions = append(x.Actions, d.addSetAction("export", "call_dialed=Y"))
	}

	// Set forwarding details
	x.Actions = append(x.Actions,
		d.addSetAction("set", "forward_type=PHONE"),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-ForwardType=PHONE")),

		// d.addSetAction("export", fmt.Sprintf("sip_h_X-ForwardValue=%s", dp.DestinationNumber)),
		d.addSetAction("export", fmt.Sprintf("agent_name=%s", userInfo.Name)),
		d.addSetAction("export", fmt.Sprintf("agent_extension=%s", userInfo.Exten)),
		// d.addSetAction("set", fmt.Sprintf("forward_value=%s", dp.DestinationNumber)),
		// d.addSetAction("set", fmt.Sprintf("forward_name=%s", userInfo.Name)),
		d.addSetAction("set", "hangup_after_bridge=true"),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-DisplayNumber=%s", dp.DestinationNumber)),
	)

	// Determine if call recording should be enabled
	recordCall := userInfo.UserSetting.Recording.Automatic.Enabled && (userInfo.UserSetting.Recording.Automatic.Value == "outgoing" || userInfo.UserSetting.Recording.Automatic.Value == "all" || dp.AutoRecord == "true")

	// Transcription setting
	x.Actions = append(x.Actions, d.addSetAction("export", fmt.Sprintf("sip_h_X-Transcript=%t", userInfo.UserSetting.Transcription)))
	x.Actions = append(x.Actions, d.addSetAction("export", fmt.Sprintf("sip_h_X-SentimentMonitor=%t", userInfo.UserSetting.AiCallMonitoring)))

	// Add call recording settings if applicable (unified approach)
	x.Actions = append(x.Actions, d.recordingXML(recordCall, userInfo.UserSetting.Recording.OnDemand.Enabled, dp.Uuid, "Outbound", recordCall)...)
	if dp.DID != "" {
		x.Actions = append(x.Actions, d.addSetAction("set", fmt.Sprintf("sip_h_X-DID=%s", dp.DID)))
	} else {
		x.Actions = append(x.Actions, d.addSetAction("set", fmt.Sprintf("sip_h_X-DID=%s", userInfo.CallerID.String)))
	}
	x.Actions = append(x.Actions, d.numberXML(dp, userInfo)...)

	return x, true
}
