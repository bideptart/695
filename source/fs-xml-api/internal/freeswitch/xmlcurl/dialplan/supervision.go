package dialplan

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.uber.org/zap"
)

const defaultESLManagerCallsPath = "/opt/esl-manager/data/calls.json"

type eslManagerCallsSnapshot struct {
	Calls []eslManagerBridgeCall `json:"Calls"`
}

type eslManagerBridgeCall struct {
	CallerUniqueID string `json:"callerUniqueId"`
	CalledUniqueID string `json:"calledUniqueId"`
	CallerChannel  string `json:"callerchannelName"`
	CalledChannel  string `json:"calledchannelName"`
	CallerUser     string `json:"callerUser"`
	CalledUser     string `json:"calledUser"`
	SIPCallID      string `json:"sipCallId"`
	Domain         string `json:"domain"`
}

type supervisionTarget struct {
	InputUUID       string
	CallerUniqueID  string
	CalledUniqueID  string
	PreferredUUID   string
	SIPCallID       string
	Domain          string
	ConferenceName  string
	PreferredReason string
}

func (d Dialplan) resolveMonitorLegUUID(rawUUID string) string {
	target := d.resolveSupervisionTarget(rawUUID)
	if target.PreferredUUID != "" {
		return target.PreferredUUID
	}
	return strings.TrimSpace(rawUUID)
}

func (d Dialplan) resolveSupervisionTarget(rawUUID string) supervisionTarget {
	rawUUID = strings.TrimSpace(rawUUID)
	if rawUUID == "" {
		return supervisionTarget{}
	}

	callsPath := strings.TrimSpace(os.Getenv("ESL_MANAGER_CALLS_PATH"))
	if callsPath == "" {
		callsPath = defaultESLManagerCallsPath
	}

	content, err := os.ReadFile(callsPath)
	if err != nil {
		d.logger.Debug("monitor target resolution skipped: calls snapshot unavailable",
			zap.String("path", callsPath),
			zap.String("uuid", rawUUID),
			zap.Error(err),
		)
		return supervisionTarget{InputUUID: rawUUID}
	}

	var snapshot eslManagerCallsSnapshot
	if err := json.Unmarshal(content, &snapshot); err != nil {
		d.logger.Warn("monitor target resolution skipped: invalid calls snapshot",
			zap.String("path", callsPath),
			zap.String("uuid", rawUUID),
			zap.Error(err),
		)
		return supervisionTarget{InputUUID: rawUUID}
	}

	for _, call := range snapshot.Calls {
		callerUniqueID := strings.TrimSpace(call.CallerUniqueID)
		calledUniqueID := strings.TrimSpace(call.CalledUniqueID)
		preferredUUID, reason := resolvePreferredMonitorUUID(call)
		target := supervisionTarget{
			InputUUID:       rawUUID,
			CallerUniqueID:  callerUniqueID,
			CalledUniqueID:  calledUniqueID,
			PreferredUUID:   preferredUUID,
			SIPCallID:       call.SIPCallID,
			Domain:          call.Domain,
			ConferenceName:  getSupervisionConferenceName(callerUniqueID, calledUniqueID, rawUUID),
			PreferredReason: reason,
		}

		if preferredUUID != "" {
			if rawUUID == preferredUUID {
				d.logger.Info("monitor target already points at preferred supervision leg",
					zap.String("uuid", rawUUID),
					zap.String("reason", reason),
					zap.String("sip_call_id", call.SIPCallID),
					zap.String("domain", call.Domain),
				)
				return target
			}

			if rawUUID == callerUniqueID || rawUUID == calledUniqueID {
				d.logger.Info("resolved monitor target to preferred supervision leg",
					zap.String("input_uuid", rawUUID),
					zap.String("resolved_uuid", preferredUUID),
					zap.String("reason", reason),
					zap.String("sip_call_id", call.SIPCallID),
					zap.String("domain", call.Domain),
				)
				return target
			}
		}

		if calledUniqueID != "" && rawUUID == calledUniqueID {
			d.logger.Info("monitor target already points at bridged leg",
				zap.String("uuid", rawUUID),
				zap.String("sip_call_id", call.SIPCallID),
				zap.String("domain", call.Domain),
			)
			target.PreferredUUID = rawUUID
			return target
		}

		if callerUniqueID != "" && rawUUID == callerUniqueID && calledUniqueID != "" {
			d.logger.Info("resolved monitor target from A-leg to bridged leg",
				zap.String("input_uuid", rawUUID),
				zap.String("resolved_uuid", calledUniqueID),
				zap.String("sip_call_id", call.SIPCallID),
				zap.String("domain", call.Domain),
			)
			target.PreferredUUID = calledUniqueID
			return target
		}
	}

	d.logger.Debug("monitor target not found in active bridge snapshot",
		zap.String("uuid", rawUUID),
		zap.String("path", callsPath),
	)
	return supervisionTarget{
		InputUUID:      rawUUID,
		PreferredUUID:  rawUUID,
		ConferenceName: getSupervisionConferenceName("", "", rawUUID),
	}
}

func resolvePreferredMonitorUUID(call eslManagerBridgeCall) (string, string) {
	domain := strings.ToLower(strings.TrimSpace(call.Domain))
	callerChannel := strings.ToLower(strings.TrimSpace(call.CallerChannel))
	calledChannel := strings.ToLower(strings.TrimSpace(call.CalledChannel))
	callerUniqueID := strings.TrimSpace(call.CallerUniqueID)
	calledUniqueID := strings.TrimSpace(call.CalledUniqueID)

	if domain != "" {
		switch {
		case callerUniqueID != "" && strings.Contains(callerChannel, "@"+domain) && !strings.Contains(calledChannel, "@"+domain):
			return callerUniqueID, "caller leg matches tenant domain"
		case calledUniqueID != "" && strings.Contains(calledChannel, "@"+domain) && !strings.Contains(callerChannel, "@"+domain):
			return calledUniqueID, "called leg matches tenant domain"
		}
	}

	switch {
	case callerUniqueID != "" && strings.Contains(callerChannel, "_web@") && !strings.Contains(calledChannel, "_web@"):
		return callerUniqueID, "caller leg is web endpoint"
	case calledUniqueID != "" && strings.Contains(calledChannel, "_web@") && !strings.Contains(callerChannel, "_web@"):
		return calledUniqueID, "called leg is web endpoint"
	}

	switch {
	case callerUniqueID != "" && strings.TrimSpace(call.CallerUser) != "" && strings.TrimSpace(call.CalledUser) == "":
		return callerUniqueID, "caller leg has user metadata"
	case calledUniqueID != "" && strings.TrimSpace(call.CalledUser) != "" && strings.TrimSpace(call.CallerUser) == "":
		return calledUniqueID, "called leg has user metadata"
	}

	return "", ""
}

func getSupervisionConferenceName(callerUniqueID string, calledUniqueID string, rawUUID string) string {
	switch {
	case strings.TrimSpace(callerUniqueID) != "":
		return "supervision_" + strings.TrimSpace(callerUniqueID)
	case strings.TrimSpace(calledUniqueID) != "":
		return "supervision_" + strings.TrimSpace(calledUniqueID)
	default:
		return "supervision_" + strings.TrimSpace(rawUUID)
	}
}

func resolveInterceptBridgeUUID(target supervisionTarget) string {
	callerUUID := strings.TrimSpace(target.CallerUniqueID)
	calledUUID := strings.TrimSpace(target.CalledUniqueID)
	preferredUUID := strings.TrimSpace(target.PreferredUUID)
	inputUUID := strings.TrimSpace(target.InputUUID)

	switch {
	case preferredUUID != "" && callerUUID != "" && preferredUUID == callerUUID && calledUUID != "":
		return calledUUID
	case preferredUUID != "" && calledUUID != "" && preferredUUID == calledUUID && callerUUID != "":
		return callerUUID
	case callerUUID != "" && callerUUID != inputUUID:
		return callerUUID
	case calledUUID != "" && calledUUID != inputUUID:
		return calledUUID
	case callerUUID != "":
		return callerUUID
	default:
		return calledUUID
	}
}

func resolveInterceptRemoveUUID(target supervisionTarget, bridgeUUID string) string {
	preferredUUID := strings.TrimSpace(target.PreferredUUID)
	inputUUID := strings.TrimSpace(target.InputUUID)
	bridgeUUID = strings.TrimSpace(bridgeUUID)

	switch {
	case inputUUID != "" && inputUUID != bridgeUUID:
		return inputUUID
	case preferredUUID != "" && preferredUUID != bridgeUUID && preferredUUID != inputUUID:
		return preferredUUID
	case strings.TrimSpace(target.CallerUniqueID) != "" &&
		strings.TrimSpace(target.CallerUniqueID) != bridgeUUID &&
		strings.TrimSpace(target.CallerUniqueID) != inputUUID:
		return strings.TrimSpace(target.CallerUniqueID)
	case strings.TrimSpace(target.CalledUniqueID) != "" &&
		strings.TrimSpace(target.CalledUniqueID) != bridgeUUID &&
		strings.TrimSpace(target.CalledUniqueID) != inputUUID:
		return strings.TrimSpace(target.CalledUniqueID)
	default:
		return ""
	}
}

func buildSupervisionInterceptActions(target supervisionTarget, supervisorUUID string) []datastore.ActionXML {
	supervisorUUID = strings.TrimSpace(supervisorUUID)
	if supervisorUUID == "" {
		return nil
	}

	bridgeUUID := strings.TrimSpace(resolveInterceptBridgeUUID(target))
	if bridgeUUID == "" {
		return nil
	}
	removeUUID := strings.TrimSpace(resolveInterceptRemoveUUID(target, bridgeUUID))

	callUUID := strings.TrimSpace(target.CallerUniqueID)
	if callUUID == "" {
		callUUID = strings.TrimSpace(target.InputUUID)
	}

	bridgeCommand := fmt.Sprintf("/usr/bin/fs_cli -x 'sched_api +1 none uuid_bridge %s %s'", supervisorUUID, bridgeUUID)
	killCommand := ""
	if removeUUID != "" {
		killCommand = fmt.Sprintf("/usr/bin/fs_cli -x 'sched_api +2 none uuid_kill %s NORMAL_CLEARING'", removeUUID)
	}

	actions := []datastore.ActionXML{
		{Application: "set", Data: "sip_h_X-ForwardType=INTERCEPT"},
		{Application: "set", Data: fmt.Sprintf("sip_h_X-SupervisionTarget=%s", bridgeUUID)},
		{Application: "set", Data: fmt.Sprintf("sip_h_X-InterceptCallUUID=%s", callUUID)},
		{Application: "set", Data: fmt.Sprintf("sip_h_X-InterceptBridgeUUID=%s", bridgeUUID)},
		{Application: "set", Data: fmt.Sprintf("sip_h_X-InterceptRemoveUUID=%s", removeUUID)},
		{Application: "set", Data: "hangup_after_bridge=false"},
		{Application: "answer"},
	}
	actions = append(actions, datastore.ActionXML{Application: "system", Data: bridgeCommand})
	if killCommand != "" {
		actions = append(actions, datastore.ActionXML{Application: "system", Data: killCommand})
	}
	actions = append(actions, datastore.ActionXML{Application: "park"})
	return actions
}

func buildSupervisionHttpActions(target supervisionTarget, supervisorUUID string, mode string) []datastore.ActionXML {
	if strings.TrimSpace(supervisorUUID) == "" || strings.TrimSpace(mode) == "" {
		return nil
	}

	callUUID := strings.TrimSpace(target.CallerUniqueID)
	if callUUID == "" {
		callUUID = strings.TrimSpace(target.InputUUID)
	}
	agentUUID := strings.TrimSpace(target.PreferredUUID)
	if agentUUID == "" {
		agentUUID = strings.TrimSpace(target.CalledUniqueID)
	}

	commandParts := []string{
		"curl -sS --max-time 2 -X POST",
		"http://127.0.0.1:5555/supervisor/" + strings.TrimSpace(mode),
		"-H 'Content-Type: application/x-www-form-urlencoded'",
		"--data-urlencode 'callUuid=" + callUUID + "'",
		"--data-urlencode 'supervisorUuid=" + strings.TrimSpace(supervisorUUID) + "'",
	}
	if mode == "whisper" && agentUUID != "" {
		commandParts = append(commandParts, "--data-urlencode 'agentUuid="+agentUUID+"'")
	}
	commandParts = append(commandParts, ">/dev/null 2>&1")
	command := strings.Join(commandParts, " ")

	actions := []datastore.ActionXML{
		{Application: "system", Data: command},
		{Application: "park"},
	}
	return actions
}
