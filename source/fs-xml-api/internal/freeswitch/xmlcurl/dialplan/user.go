package dialplan

import (
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.uber.org/zap"
)

func (d Dialplan) UserDialplanXML(dp datastore.DialplanParams, cidName string, cidNumber string) (datastore.XML, bool) {
	d.logger.Info("UserDialplanXML", zap.String("dp.Domain", dp.Domain), zap.String("user", dp.User), zap.String("context", dp.Context))

	x := datastore.XML{
		Context:   dp.Context,
		Extension: cidNumber,
		Domain:    dp.Domain,
		Actions:   make([]datastore.ActionXML, 0, 8), // Pre-allocate with estimated capacity
	}

	if dp.Context == "internal" {
		outboundRequst, ok := d.outbound(dp.Uuid, dp.DestinationNumber)

		// Handle special call types with batch actions
		switch outboundRequst.calltype {
		case "I":
			target := d.resolveSupervisionTarget(outboundRequst.number)
			actions := buildSupervisionInterceptActions(target, "${uuid}")
			if len(actions) == 0 {
				x.Actions = append(x.Actions,
					d.addSetAction("set", "DIALSTATUS=INVALID_DESTINATION"),
					datastore.ActionXML{Application: "hangup"},
				)
				return x, ok
			}
			x.Actions = append(x.Actions, actions...)
			return x, ok
		case "T":
			target := d.resolveSupervisionTarget(outboundRequst.number)
			monitorUUID := target.PreferredUUID
			if monitorUUID == "" {
				monitorUUID = outboundRequst.number
			}
			x.Actions = append(x.Actions,
				d.addSetAction("set", "sip_h_X-ForwardType=MONITOR"),
				d.addSetAction("set", fmt.Sprintf("sip_h_X-SupervisionTarget=%s", monitorUUID)),
				datastore.ActionXML{Application: "set", Data: "eavesdrop_enable_dtmf=false"},
				datastore.ActionXML{Application: "set", Data: "eavesdrop_whisper_aleg=true"},
				datastore.ActionXML{Application: "set", Data: "eavesdrop_whisper_bleg=true"},
				datastore.ActionXML{Application: "answer"},
				datastore.ActionXML{Application: "flush_dtmf"},
				datastore.ActionXML{Application: "eavesdrop", Data: monitorUUID},
			)
			return x, ok
		case "L":
			target := d.resolveSupervisionTarget(outboundRequst.number)
			monitorUUID := target.PreferredUUID
			if monitorUUID == "" {
				monitorUUID = outboundRequst.number
			}
			x.Actions = append(x.Actions,
				d.addSetAction("set", "sip_h_X-ForwardType=MONITOR"),
				d.addSetAction("set", fmt.Sprintf("sip_h_X-SupervisionTarget=%s", monitorUUID)),
				datastore.ActionXML{Application: "set", Data: "eavesdrop_enable_dtmf=false"},
				datastore.ActionXML{Application: "answer"},
				datastore.ActionXML{Application: "flush_dtmf"},
				datastore.ActionXML{Application: "eavesdrop", Data: monitorUUID},
			)
			return x, ok
		case "W":
			target := d.resolveSupervisionTarget(outboundRequst.number)
			monitorUUID := target.PreferredUUID
			if monitorUUID == "" {
				monitorUUID = outboundRequst.number
			}
			x.Actions = append(x.Actions,
				d.addSetAction("set", "sip_h_X-ForwardType=MONITOR"),
				d.addSetAction("set", fmt.Sprintf("sip_h_X-SupervisionTarget=%s", monitorUUID)),
				datastore.ActionXML{Application: "set", Data: "eavesdrop_enable_dtmf=false"},
				datastore.ActionXML{Application: "set", Data: "eavesdrop_whisper_bleg=true"},
				datastore.ActionXML{Application: "answer"},
				datastore.ActionXML{Application: "flush_dtmf"},
				datastore.ActionXML{Application: "eavesdrop", Data: monitorUUID},
			)
			return x, ok
		}

		// Add common outbound actions
		x.Actions = append(x.Actions, d.commonOutXML(outboundRequst, dp.Domain, dp.Timeout)...)
		if outboundRequst.calltype == "O" {
			if normalizeOutboundRowOwner(dp.OutboundRowOwner) == "technical" {
				x.Actions = append(x.Actions, d.outboundRowOwnerActions("technical")...)
			}
			x.Actions = append(x.Actions, d.callTypeDialplanXML("PHONE", dp.DestinationNumber, dp.Domain)...)
		} else {
			// Batch caller ID and extension actions
			x.Actions = append(x.Actions,
				d.addSetAction("set", "forward_type=EXTENSION"),
				d.addSetAction("set", "sip_h_X-ForwardType=EXTENSION"),
				// d.addSetAction("set", fmt.Sprintf("contact_uuid=%s", strings.TrimSpace(cidName))),
				// d.addSetAction("set", fmt.Sprintf("contact_name=%s", strings.TrimSpace(dp.User))),
				d.addSetAction("export", fmt.Sprintf("agent_name=%s", strings.TrimSpace(cidName))),
				d.addSetAction("export", fmt.Sprintf("agent_extension=%s", strings.TrimSpace(dp.User))),
				d.addSetAction("export", fmt.Sprintf("sip_h_X-originalNumber=%s", dp.User)),
				d.addSetAction("set", fmt.Sprintf("effective_caller_id_name=%s", strings.TrimSpace(cidName))),
				d.addSetAction("set", fmt.Sprintf("origination_caller_id_name=%s", strings.TrimSpace(cidName))),
				d.addSetAction("set", fmt.Sprintf("effective_caller_id_number=%s", dp.User)),
				d.addSetAction("set", fmt.Sprintf("origination_caller_id_number=%s", dp.User)),
				d.addSetAction("set", "local_call_flag=Y"),
			)
			x.Actions = append(x.Actions, d.callTypeDialplanXML("EXTENSION", dp.DestinationNumber, dp.Domain)...)
			if dp.ForwardType != "" {
				x.Actions = append(x.Actions, d.outboundRowOwnerActions("technical")...)
				x.Actions = append(x.Actions, d.callTypeDialplanXML(dp.ForwardType, dp.ForwardValue, dp.Domain)...)
			}
		}
		return x, ok
	}
	return datastore.XML{}, false
}
