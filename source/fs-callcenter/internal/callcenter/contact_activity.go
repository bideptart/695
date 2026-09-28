package callcenter

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/datastore/mongodb"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.uber.org/zap"
)

const contactActivityTimestampLayout = "2006-01-02 15:04:05"

type ContactActivityConfig struct {
	Enabled           bool
	HTTPExternalAddr  string
	PrivateCallSecret string
}

type contactActivityConfig = ContactActivityConfig

type contactActivityPayload struct {
	Domain             string `json:"domain"`
	Type               string `json:"type"`
	Value              string `json:"value"`
	Name               string `json:"name"`
	Member             string `json:"member"`
	Phone              string `json:"phone"`
	Direction          string `json:"direction"`
	DID                string `json:"didNumber"`
	DIDName            string `json:"didName"`
	Time               string `json:"time"`
	Status             string `json:"status"`
	Duration           int    `json:"duration"`
	Billsec            int    `json:"billsec"`
	Accountcode        string `json:"accountcode"`
	Extension          string `json:"extension"`
	HangupCause        string `json:"hangupCause"`
	SipCallID          string `json:"sipcallID"`
	UUID               string `json:"callID"`
	ContactUUID        string `json:"ContactUUID"`
	CampaignUuid       string `json:"CampaignUuid"`
	CampaignNumberUuid string `json:"CampaignNumberUuid"`
	CampaignType       string `json:"CampaignType"`
}

func (ce *CallcenterEngine) publishContactActivityOnHangup(call *mongodb.LiveCall, explicitStatus string) {
	// currently only for campaign

	accountcode := objectIDHex(call.CompanyUUID)
	if accountcode == "" && strings.TrimSpace(call.Domain) != "" {
		resolveCtx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		if companyUUID, err := ce.ds.GetCompanyUUIDByDomain(resolveCtx, call.Domain); err == nil {
			accountcode = objectIDHex(companyUUID)
		}
		cancel()
	}

	payload := buildContactActivityPayload(call, explicitStatus)
	payload.Accountcode = accountcode
	if len(strings.TrimSpace(payload.Phone)) <= 6 {
		return
	}

	payload.Type = "CAMPAIGN"
	payload.Value = call.CampaignUUID

	if payload.Billsec > 0 {
		payload.Status = "ANSWERED"
	}

	body, err := json.Marshal(payload)
	if err != nil {
		ce.logger.Warn("Failed to marshal contact activity payload", zap.Error(err), zap.String("call_uuid", call.CallUUID))
		return
	}

	// Log the request body
	endpointURL := strings.TrimRight(ce.contactActivity.HTTPExternalAddr, "/") + "/calls/contact-activity"

	go func(callUUID string, requestBody []byte) {
		endpointCtx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
		defer cancel()

		if postErr := ce.postContactActivity(endpointCtx, endpointURL, requestBody); postErr != nil {
			ce.logger.Warn("Failed to publish contact activity", zap.Error(postErr), zap.String("call_uuid", callUUID), zap.String("url", endpointURL))
		}
	}(call.CallUUID, body)
}

func (ce *CallcenterEngine) publishContactActivityAsync(call *mongodb.LiveCall, explicitStatus string) {
	if call == nil {
		return
	}
	go func(callSnapshot *mongodb.LiveCall, status string) {
		ce.publishContactActivityOnHangup(callSnapshot, status)
	}(call, explicitStatus)
}

func (ce *CallcenterEngine) postContactActivity(ctx context.Context, endpoint string, body []byte) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "bearer "+ce.contactActivity.PrivateCallSecret)

	ce.logger.Debug("Posting contact activity", zap.String("endpoint", endpoint), zap.String("method", req.Method))

	resp, err := ce.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		respBody, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("status=%d body=%s", resp.StatusCode, strings.TrimSpace(string(respBody)))
	}

	return nil
}

// for presence maangement
func (ce *CallcenterEngine) postCallActivity(ctx context.Context, body []byte) error {
	endpoint := strings.TrimRight(ce.contactActivity.HTTPExternalAddr, "/") + "/calls/callcenter-update-webhook"

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return err
	}

	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "bearer "+ce.contactActivity.PrivateCallSecret)

	ce.logger.Debug("Posting call activity", zap.String("endpoint", endpoint), zap.String("method", req.Method))

	resp, err := ce.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		respBody, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("status=%d body=%s", resp.StatusCode, strings.TrimSpace(string(respBody)))
	}
	return nil
}

func buildContactActivityPayload(call *mongodb.LiveCall, explicitStatus string) contactActivityPayload {
	payload := contactActivityPayload{
		Domain:             call.Domain,
		Direction:          normalizeDirection(call.Direction),
		Accountcode:        objectIDHex(call.CompanyUUID),
		Time:               call.StartedAt.UTC().Format(contactActivityTimestampLayout),
		UUID:               call.CallUUID,
		Duration:           callDuration(call),
		Billsec:            call.TalkTimeSec,
		Type:               call.ForwardType,
		Value:              call.ForwardValue,
		Name:               call.ForwardName,
		Status:             strings.ToUpper(explicitStatus),
		SipCallID:          call.SIPCallID,
		ContactUUID:        call.ContactUUID,
		CampaignUuid:       call.CampaignUUID,
		CampaignType:       call.CampaignType,
		CampaignNumberUuid: call.CampaignNumberUUID,
		Extension:          call.AgentExtension,
		HangupCause:        deriveDialStatus(call.HangupCause),
	}

	direction := strings.ToLower(strings.TrimSpace(call.Direction))
	switch direction {
	case "inbound":
		payload.DID = call.DidNumber
		payload.Phone = call.CallerNumber
	default:
		payload.DID = call.DidNumber
		payload.Phone = call.CalledNumber
	}

	return payload
}

func normalizeDirection(direction string) string {
	switch strings.ToLower(strings.TrimSpace(direction)) {
	case "inbound":
		return "Inbound"
	case "outbound":
		return "Outbound"
	case "local":
		return "Local"
	default:
		return direction
	}
}

func callDuration(call *mongodb.LiveCall) int {
	if call == nil {
		return 0
	}
	if call.EndedAt != nil && !call.StartedAt.IsZero() {
		duration := int(call.EndedAt.Sub(call.StartedAt).Seconds())
		if duration > 0 {
			return duration
		}
	}
	total := call.WaitTimeSec + call.TalkTimeSec
	if total > 0 {
		return total
	}
	return 0
}

func objectIDHex(id primitive.ObjectID) string {
	if id.IsZero() {
		return ""
	}
	hex := strings.TrimSpace(id.Hex())
	return hex
}

// func firstNonEmpty(values ...string) string {
// 	for _, value := range values {
// 		trimmed := strings.TrimSpace(value)
// 		if trimmed != "" {
// 			return trimmed
// 		}
// 	}
// 	return ""
// }

func deriveDialStatus(status string) string {
	switch status {
	case "ORIGINATOR_CANCEL":
		status = "CANCEL"
	case "ALLOTTED_TIMEOUT", "NOANSWER", "FAILURE", "NO_ANSWER", "NO_USER_RESPONSE", "SUBSCRIBER_ABSENT":
		status = "NO ANSWER"
	case "USER_BUSY":
		status = "USER BUSY"
	case "CALL_REJECTED", "MANDATORY_IE_MISSING", "DONTCALL":
		status = "CALL REJECTED"
	case "NORMAL_CLEARING", "SUCCESS":
		status = "ANSWERED"
	case "UNALLOCATED_NUMBER", "NO_ROUTE_DESTINATION", "RECOVERY_ON_TIMER_EXPIRE", "NUMBER_CHANGED":
		return "UNAVAILABLE"
	default:
		status = "UNKNOWN"
	}
	return status
}
