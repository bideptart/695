package callcenter

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os/exec"
	"regexp"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/datastore/mongodb"
	"github.com/nats-io/nats.go"
	"go.uber.org/zap"
)

const (
	recoveryStartupDelay  = 30 * time.Second
	recoverySweepInterval = 2 * time.Minute
	recoveryCallAgeCutoff = 45 * time.Second
	recoveryStableCallAge = 10 * time.Minute
	recoveryOpenCallLimit = 250
)

var uuidLikePattern = regexp.MustCompile(`^[0-9a-fA-F-]{36}$`)

func (ce *CallcenterEngine) StartHangupRecoveryLoop() {
	go func() {
		time.Sleep(recoveryStartupDelay)
		ce.runHangupRecoverySweep()

		ticker := time.NewTicker(recoverySweepInterval)
		defer ticker.Stop()

		for range ticker.C {
			ce.runHangupRecoverySweep()
		}
	}()
}

func (ce *CallcenterEngine) runHangupRecoverySweep() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	activeUUIDs, err := ce.getActiveFSChannelUUIDs(ctx)
	if err != nil {
		ce.logger.Warn("Hangup recovery skipped; could not read active FreeSWITCH channels", zap.Error(err))
		return
	}

	cutoff := time.Now().Add(-recoveryCallAgeCutoff)
	openCalls, err := ce.ds.GetOpenCallsMissingHangupCause(ctx, cutoff, recoveryOpenCallLimit)
	if err != nil {
		ce.logger.Warn("Hangup recovery skipped; could not query open live calls", zap.Error(err))
		return
	}

	if len(openCalls) == 0 {
		return
	}

	recovered := 0
	skippedActive := 0
	skippedConference := 0
	skippedStable := 0
	stableCutoff := time.Now().Add(-recoveryStableCallAge)

	for i := range openCalls {
		call := &openCalls[i]
		if isConferenceRecoveryCall(call) {
			skippedConference++
			continue
		}
		if shouldDelayRecoveryForStableCall(call, stableCutoff) {
			skippedStable++
			continue
		}

		if isChannelStillActive(activeUUIDs, call) {
			skippedActive++
			continue
		}

		event := recoveryCallEvent(call)
		eventJSON, marshalErr := json.Marshal(event)
		if marshalErr != nil {
			ce.logger.Warn(
				"Hangup recovery could not marshal synthetic call-end",
				zap.Error(marshalErr),
				zap.String("call_uuid", call.CallUUID),
			)
			continue
		}

		ce.logger.Warn(
			"Recovering stale live call without hangup_cause",
			zap.String("call_uuid", call.CallUUID),
			zap.String("b_leg_uuid", call.BLegUUID),
			zap.String("channel_uuid", call.ChannelUUID),
			zap.String("bridge_uuid", call.BridgeUUID),
			zap.String("call_type", call.CallType),
			zap.String("domain", call.Domain),
			zap.Time("updated_at", call.UpdatedAt),
		)
		ce.handleCallEnd(&nats.Msg{Data: eventJSON})
		recovered++
	}

	ce.logger.Info(
		"Hangup recovery sweep complete",
		zap.Int("recovered", recovered),
		zap.Int("skipped_active", skippedActive),
		zap.Int("skipped_conference", skippedConference),
		zap.Int("skipped_stable", skippedStable),
		zap.Int("open_calls_scanned", len(openCalls)),
	)
}

func (ce *CallcenterEngine) getActiveFSChannelUUIDs(ctx context.Context) (map[string]struct{}, error) {
	cmdCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	cmd := exec.CommandContext(cmdCtx, "fs_cli", "-x", "show channels")
	var stdout bytes.Buffer
	var stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		errText := strings.TrimSpace(stderr.String())
		if errText != "" {
			return nil, errors.New(err.Error() + ": " + errText)
		}
		return nil, err
	}

	active := make(map[string]struct{})
	lines := strings.Split(stdout.String(), "\n")
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		uuid := strings.TrimSpace(strings.SplitN(line, ",", 2)[0])
		if uuidLikePattern.MatchString(uuid) {
			active[uuid] = struct{}{}
		}
	}
	return active, nil
}

func isChannelStillActive(active map[string]struct{}, call *mongodb.LiveCall) bool {
	if call == nil {
		return false
	}
	candidates := []string{
		strings.TrimSpace(call.CallUUID),
		strings.TrimSpace(call.BLegUUID),
		strings.TrimSpace(call.ChannelUUID),
		strings.TrimSpace(call.BridgeUUID),
	}
	for _, candidate := range candidates {
		if candidate == "" {
			continue
		}
		if _, ok := active[candidate]; ok {
			return true
		}
	}
	return false
}

func shouldDelayRecoveryForStableCall(call *mongodb.LiveCall, stableCutoff time.Time) bool {
	if call == nil {
		return false
	}

	switch strings.ToLower(strings.TrimSpace(call.Status)) {
	case "answered", "bridged", "on_hold":
		return call.UpdatedAt.After(stableCutoff)
	default:
		return false
	}
}

func isConferenceRecoveryCall(call *mongodb.LiveCall) bool {
	if call == nil {
		return false
	}

	if strings.EqualFold(strings.TrimSpace(call.CallType), "conference") {
		return true
	}
	if strings.EqualFold(strings.TrimSpace(call.CurrentContext), "conference") {
		return true
	}
	for _, contextName := range call.ContextPath {
		if strings.EqualFold(strings.TrimSpace(contextName), "conference") {
			return true
		}
	}

	return false
}

func recoveryCallEvent(call *mongodb.LiveCall) CallEvent {
	event := CallEvent{
		CallUUID:              call.CallUUID,
		BLegUUID:              call.BLegUUID,
		SIPCallID:             call.SIPCallID,
		CallerNumber:          call.CallerNumber,
		CallerName:            call.CallerName,
		CalledNumber:          call.CalledNumber,
		Direction:             call.Direction,
		CallType:              call.CallType,
		Domain:                call.Domain,
		ForwardType:           call.ForwardType,
		ForwardValue:          call.ForwardValue,
		ForwardName:           call.ForwardName,
		DidNumber:             call.DidNumber,
		CampaignType:          call.CampaignType,
		CampaignName:          call.CampaignName,
		CampaignUUID:          call.CampaignUUID,
		CampaignNumberUUID:    call.CampaignNumberUUID,
		ContactUUID:           call.ContactUUID,
		ContactName:           call.ContactName,
		AgentExtension:        call.AgentExtension,
		AgentName:             call.AgentName,
		AgentStatus:           call.AgentStatus,
		AIAgentStatus:         call.AIAgentStatus,
		ContextPath:           append([]string(nil), call.ContextPath...),
		CurrentContext:        call.CurrentContext,
		Status:                "hangup",
		TalkTimeSec:           call.TalkTimeSec,
		HangupCause:           "RECOVERY_RECONCILE",
		Cause:                 "fs_channel_absent",
		ConferenceMembers:     append([]mongodb.ConferenceMember(nil), call.ConferenceMembers...),
		ConferenceMemberCount: call.ConferenceMemberCount,
	}

	if !call.QueueUUID.IsZero() {
		event.QueueUUID = call.QueueUUID.Hex()
	}

	return event
}
