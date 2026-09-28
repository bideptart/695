package serverhttp

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/callcenter"
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/datastore/mongodb"
	"go.uber.org/zap"
	"goji.io/pat"
)

type AgentInfo struct {
	Name       string             `json:"name"`
	Contact    string             `json:"contact"`
	UserDetail mongodb.UserDetail `json:"user_detail,omitempty"`
}

type Handler struct {
	ds     *mongodb.DS
	cc     *callcenter.CallcenterEngine
	logger *zap.Logger
}

func NewHandler(ds *mongodb.DS, cc *callcenter.CallcenterEngine, logger *zap.Logger) *Handler {
	return &Handler{ds: ds, cc: cc, logger: logger}
}

func normalizeQueueAgentStrategy(strategy string) string {
	normalized := strings.TrimSpace(strings.ToLower(strategy))
	normalized = strings.ReplaceAll(normalized, "_", "-")
	normalized = strings.Join(strings.Fields(normalized), "-")

	switch normalized {
	case "", "call-linear", "linear", "sequentially-by-agent-order":
		return "top-down"
	case "ring-all":
		return "ring-all"
	default:
		return normalized
	}
}

func normalizeAttemptedAgentExtension(value string) string {
	normalized := strings.TrimSpace(value)
	if normalized == "" {
		return ""
	}
	if at := strings.Index(normalized, "@"); at >= 0 {
		normalized = normalized[:at]
	}
	normalized = strings.TrimSuffix(normalized, "_web")
	normalized = strings.TrimSuffix(normalized, "_hw")
	return strings.TrimSpace(normalized)
}

func buildAgentInfo(agent mongodb.Agent) AgentInfo {
	return AgentInfo{
		Name:       agent.Name,
		Contact:    agent.Contact,
		UserDetail: agent.UserDetail,
	}
}

func resolveAttemptedAgentExtension(agent mongodb.Agent) string {
	if extension := normalizeAttemptedAgentExtension(agent.UserDetail.Extension); extension != "" {
		return extension
	}
	if extension := normalizeAttemptedAgentExtension(agent.Name); extension != "" {
		return extension
	}

	contact := strings.TrimSpace(agent.Contact)
	if contact == "" {
		return ""
	}

	patterns := []string{
		"user/",
		"sip:",
	}
	for _, prefix := range patterns {
		if strings.HasPrefix(contact, prefix) {
			contact = strings.TrimPrefix(contact, prefix)
			break
		}
	}
	if at := strings.Index(contact, "@"); at >= 0 {
		contact = contact[:at]
	}
	return normalizeAttemptedAgentExtension(contact)
}

func selectQueueAgentsForStrategy(strategy string, agents []mongodb.Agent, attempted []mongodb.AttemptedAgent) []mongodb.Agent {
	if normalizeQueueAgentStrategy(strategy) == "ring-all" {
		return agents
	}

	attemptedExtensions := make(map[string]struct{}, len(attempted))
	for _, agent := range attempted {
		if extension := normalizeAttemptedAgentExtension(agent.Extension); extension != "" {
			attemptedExtensions[extension] = struct{}{}
		}
	}

	filteredAgents := make([]mongodb.Agent, 0, len(agents))
	for _, agent := range agents {
		extension := resolveAttemptedAgentExtension(agent)
		if extension != "" {
			if _, seen := attemptedExtensions[extension]; seen {
				continue
			}
		}

		filteredAgents = append(filteredAgents, agent)
	}

	return filteredAgents
}

func parsePositiveQueryInt(raw string) int {
	value, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || value <= 0 {
		return 0
	}
	return value
}

func (h *Handler) GetQueueDepth(w http.ResponseWriter, r *http.Request) {
	queue := pat.Param(r, "queue")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	depth, err := h.ds.GetQueueDepth(ctx, queue)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"queue": queue,
		"depth": depth,
	})
}

func (h *Handler) GetQueueMembers(w http.ResponseWriter, r *http.Request) {
	queue := pat.Param(r, "queue")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	members, err := h.ds.GetWaitingMembers(ctx, queue)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"queue":   queue,
		"members": members,
	})
}

func (h *Handler) GetMember(w http.ResponseWriter, r *http.Request) {
	uuid := pat.Param(r, "uuid")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	member, err := h.ds.GetMember(ctx, uuid)
	if err != nil {
		w.WriteHeader(http.StatusNotFound)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Member not found"})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(member)
}

func (h *Handler) OfferMember(w http.ResponseWriter, r *http.Request) {
	uuid := pat.Param(r, "uuid")
	var req struct {
		AgentName string `json:"agent_name"`
	}
	json.NewDecoder(r.Body).Decode(&req)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	member, err := h.ds.UpdateMemberStatus(ctx, uuid, "offered")
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(member)
}

func (h *Handler) GetAgent(w http.ResponseWriter, r *http.Request) {
	name := pat.Param(r, "name")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	agent, err := h.ds.GetAgent(ctx, name)
	if err != nil {
		w.WriteHeader(http.StatusNotFound)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Agent not found"})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(agent)
}

func (h *Handler) GetQueueAgents(w http.ResponseWriter, r *http.Request) {
	queue := pat.Param(r, "queue")
	strategy := strings.TrimSpace(r.URL.Query().Get("strategy"))
	callUUID := r.URL.Query().Get("call_uuid")
	callTimeout := parsePositiveQueryInt(r.URL.Query().Get("call_timeout"))
	if strategy == "" {
		strategy = "random" // Default strategy from database
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if strings.TrimSpace(callUUID) != "" {
		reservedAgents, err := h.ds.GetReservedAgentsByCall(ctx, queue, callUUID, strategy)
		if err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
			return
		}
		if len(reservedAgents) > 0 {
			resultAgents := make([]AgentInfo, 0, len(reservedAgents))
			for _, agent := range reservedAgents {
				resultAgents = append(resultAgents, buildAgentInfo(agent))
			}

			h.logger.Debug("Returning existing reserved agents for call",
				zap.String("queue", queue),
				zap.String("strategy", strategy),
				zap.String("call_uuid", callUUID),
				zap.Int("result_count", len(resultAgents)),
			)

			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusOK)
			json.NewEncoder(w).Encode(map[string]interface{}{
				"queue":              queue,
				"strategy":           strategy,
				"call_uuid":          callUUID,
				"eligible":           true,
				"priority_call_uuid": "",
				"priority_is_vip":    false,
				"agents":             resultAgents,
				"count":              len(resultAgents),
				"available":          len(resultAgents),
			})
			return
		}
	}

	// Get agents for this queue
	agents, err := h.ds.GetAgentsByQueueStrategyAndSkill(ctx, queue, strategy, "")
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
		return
	}
	h.logger.Debug("Queue agent lookup returned raw candidates", zap.String("queue", queue), zap.String("strategy", strategy), zap.Int("raw_count", len(agents)))

	// Datastore query already returns only eligible agents for this queue.
	availableAgents := agents

	resultAgents := []AgentInfo{}

	eligible := true
	claimPriorityMember := false
	priorityCallUUID := ""
	priorityIsVIP := false
	priorityOfferInProgress := false
	if callUUID != "" {
		offeredMember, err := h.ds.GetOfferedMember(ctx, queue)
		if err != nil {
			w.WriteHeader(http.StatusInternalServerError)
			json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
			return
		}
		if offeredMember != nil {
			priorityCallUUID = offeredMember.UUID
			priorityIsVIP = offeredMember.IsVIP
		} else {
			priorityMember, err := h.ds.GetPriorityWaitingMember(ctx, queue)
			if err != nil {
				w.WriteHeader(http.StatusInternalServerError)
				json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
				return
			}
			if priorityMember != nil {
				priorityCallUUID = priorityMember.UUID
				priorityIsVIP = priorityMember.IsVIP
				if priorityMember.UUID != callUUID {
					priorityLiveCall, liveCallErr := h.ds.GetCall(ctx, priorityMember.UUID)
					if liveCallErr != nil {
						h.logger.Debug("Failed to load priority member live call",
							zap.String("priority_call_uuid", priorityMember.UUID),
							zap.Error(liveCallErr),
						)
					} else if priorityLiveCall != nil && len(priorityLiveCall.AttemptedAgent) > 0 {
						priorityOfferInProgress = true
					}

					if !priorityOfferInProgress {
						eligible = false
					}
				} else {
					claimPriorityMember = true
				}
			}
		}
	}

	var reservedAgents []mongodb.Agent
	var selectedAttemptedAgent *mongodb.AttemptedAgent
	if !eligible {
		resultAgents = []AgentInfo{}
	} else {
		attemptedAgents := []mongodb.AttemptedAgent{}
		if callUUID != "" && normalizeQueueAgentStrategy(strategy) != "ring-all" {
			liveCall, err := h.ds.GetCall(ctx, callUUID)
			if err != nil {
				h.logger.Debug("Unable to load live call attempted agents",
					zap.String("call_uuid", callUUID),
					zap.Error(err),
				)
			} else {
				attemptedAgents = liveCall.AttemptedAgent
			}
		}

		candidateAgents := selectQueueAgentsForStrategy(strategy, availableAgents, attemptedAgents)

		if normalizeQueueAgentStrategy(strategy) == "ring-all" {
			reservedAgents = make([]mongodb.Agent, 0, len(candidateAgents))
			for _, agent := range candidateAgents {
				reserved, reserveErr := h.ds.ReserveAgentForCall(ctx, agent.Name, callUUID, callTimeout)
				if reserveErr != nil {
					w.WriteHeader(http.StatusInternalServerError)
					json.NewEncoder(w).Encode(map[string]interface{}{"error": reserveErr.Error()})
					return
				}
				if reserved {
					reservedAgents = append(reservedAgents, agent)
				}
			}
		} else {
			for _, agent := range candidateAgents {
				reserved, reserveErr := h.ds.ReserveAgentForCall(ctx, agent.Name, callUUID, callTimeout)
				if reserveErr != nil {
					w.WriteHeader(http.StatusInternalServerError)
					json.NewEncoder(w).Encode(map[string]interface{}{"error": reserveErr.Error()})
					return
				}
				if !reserved {
					continue
				}

				reservedAgents = []mongodb.Agent{agent}
				selectedAttemptedAgent = &mongodb.AttemptedAgent{
					Name:      agent.Name,
					Extension: resolveAttemptedAgentExtension(agent),
				}
				break
			}
		}

		if claimPriorityMember && len(reservedAgents) > 0 {
			claimedMember, err := h.ds.MarkMemberOffered(ctx, callUUID)
			if err != nil {
				if callUUID != "" {
					_, _ = h.ds.ReleaseAgentReservationsByCall(ctx, callUUID)
				}
				w.WriteHeader(http.StatusInternalServerError)
				json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
				return
			}
			if claimedMember == nil {
				eligible = false
				resultAgents = []AgentInfo{}
				if callUUID != "" {
					_, _ = h.ds.ReleaseAgentReservationsByCall(ctx, callUUID)
				}
				reservedAgents = nil
				selectedAttemptedAgent = nil
			}
		}

		if eligible && selectedAttemptedAgent != nil && callUUID != "" {
			if _, err := h.ds.AppendAttemptedAgent(ctx, callUUID, *selectedAttemptedAgent); err != nil {
				_, _ = h.ds.ReleaseAgentReservationsByCall(ctx, callUUID)
				w.WriteHeader(http.StatusInternalServerError)
				json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
				return
			}
		}

		for _, agent := range reservedAgents {
			resultAgents = append(resultAgents, buildAgentInfo(agent))
		}
	}

	selectedAgentExtension := ""
	if selectedAttemptedAgent != nil {
		selectedAgentExtension = selectedAttemptedAgent.Extension
	}

	h.logger.Debug("Queue agent lookup finalized",
		zap.String("queue", queue),
		zap.String("strategy", strategy),
		zap.String("call_uuid", callUUID),
		zap.Int("raw_count", len(agents)),
		zap.Int("available_count", len(availableAgents)),
		zap.Int("result_count", len(resultAgents)),
		zap.Bool("eligible", eligible),
		zap.String("priority_call_uuid", priorityCallUUID),
		zap.Bool("priority_offer_in_progress", priorityOfferInProgress),
		zap.String("selected_agent_extension", selectedAgentExtension),
		zap.Bool("selected_agent_nil", selectedAttemptedAgent == nil),
	)

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"queue":              queue,
		"strategy":           strategy,
		"call_uuid":          callUUID,
		"eligible":           eligible,
		"priority_call_uuid": priorityCallUUID,
		"priority_is_vip":    priorityIsVIP,
		"agents":             resultAgents,
		"count":              len(resultAgents),
		"available":          len(availableAgents),
	})
}

func (h *Handler) UpdateAgentStatusByExtensionDomain(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Extension  string `json:"extension" binding:"required"`
		Domain     string `json:"domain" binding:"required"`
		QueueID    string `json:"queue_id"`
		Status     string `json:"status" binding:"required"`
		State      string `json:"state"`
		MemberUuid string `json:"memberUuid"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Invalid request body"})
		return
	}
	// Strip device suffix (_web, _hw) from extension if present
	extension := req.Extension
	// Remove device suffixes using the same logic as cleanAgentName
	if strings.Contains(extension, "_web") {
		extension = strings.ReplaceAll(extension, "_web", "")
	}
	if strings.Contains(extension, "_hw") {
		extension = strings.ReplaceAll(extension, "_hw", "")
	}
	if extension != req.Extension {
		h.logger.Debug("Stripped device suffix from extension", zap.String("original", req.Extension), zap.String("cleaned", extension))
	}

	// Construct agent name: extension@domain
	agentName := extension + "@" + req.Domain

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Update agent status with queue filter
	agent, err := h.ds.UpdateAgentStatusWithQueue(ctx, agentName, req.Status, req.State, req.QueueID)
	if err != nil {
		// Return 200 OK even if agent not found (graceful degradation)
		// This handles race conditions where agent logged out or doesn't exist
		h.logger.Warn("Failed to update agent status (agent may not exist or already logged out)", zap.Error(err), zap.String("agent", agentName), zap.String("queue_id", req.QueueID))
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"message": "agent update skipped - agent not found or already updated",
			"error":   err.Error(),
			"agent":   agentName,
		})
		return
	}

	// Note: no-answer count is only reset when agent successfully answers a call (SetAgentOnCall),
	// not when status changes to Available. This allows proper tracking of failed attempts.

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(agent)
}

func (h *Handler) SetAgentWrappingUp(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Extension       string `json:"extension"`
		Domain          string `json:"domain"`
		QueueID         string `json:"queue_id"`
		WrapUpDuration  int64  `json:"wrapup_duration"`
		CallUUID        string `json:"call_uuid"`
		ChannelUUID     string `json:"channel_uuid"`
		SIPCallID       string `json:"sip_call_id"`
		CallerNumber    string `json:"caller_number"`
		DidNumber       string `json:"did_number"`
		WrapUpStartTime int64  `json:"wrap_up_start_time"`
		WrapUpEndTime   int64  `json:"wrap_up_end_time"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Invalid request body"})
		return
	}
	if strings.TrimSpace(req.QueueID) == "" {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "queue_id is required"})
		return
	}

	// Strip device suffixes
	extension := req.Extension
	extension = strings.ReplaceAll(extension, "_web", "")
	extension = strings.ReplaceAll(extension, "_hw", "")

	// Construct agent name
	agentName := extension + "@" + req.Domain

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Set agent status to Wrap-Up
	agent, err := h.ds.SetAgentWrappingUp(ctx, agentName, req.QueueID, req.CallUUID, req.WrapUpDuration)
	if err != nil {
		h.logger.Error("Failed to set agent Wrap-Up", zap.Error(err), zap.String("agent", agentName))
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
		return
	}

	if strings.TrimSpace(req.CallUUID) != "" || strings.TrimSpace(req.ChannelUUID) != "" || strings.TrimSpace(req.SIPCallID) != "" {
		if _, err := h.ds.UpdateLiveCallWrapUp(ctx, mongodb.LiveCallWrapUpUpdate{
			CallUUID:        req.CallUUID,
			ChannelUUID:     req.ChannelUUID,
			SIPCallID:       req.SIPCallID,
			CallerNumber:    req.CallerNumber,
			DidNumber:       req.DidNumber,
			AgentName:       agentName,
			AgentExtension:  extension,
			WrapUpStartTime: req.WrapUpStartTime,
			WrapUpEndTime:   req.WrapUpEndTime,
		}); err != nil {
			h.logger.Warn("Failed to update live call wrap-up metadata", zap.Error(err), zap.String("call_uuid", req.CallUUID), zap.String("channel_uuid", req.ChannelUUID), zap.String("sip_call_id", req.SIPCallID))
		}
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"agent":  agent,
		"status": agent.Status,
	})
}

func (h *Handler) UpdateAgentState(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Extension string `json:"extension" binding:"required"`
		Domain    string `json:"domain" binding:"required"`
		QueueID   string `json:"queue_id"`
		State     string `json:"state" binding:"required"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Invalid request body"})
		return
	}
	if strings.TrimSpace(req.QueueID) == "" {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "queue_id is required"})
		return
	}

	// Strip device suffix (_web, _hw) from extension if present
	extension := req.Extension
	if len(extension) > 4 {
		if extension[len(extension)-4:] == "_web" || extension[len(extension)-3:] == "_hw" {
			if extension[len(extension)-4:] == "_web" {
				extension = extension[:len(extension)-4]
			} else {
				extension = extension[:len(extension)-3]
			}
			h.logger.Debug("Stripped device suffix from extension", zap.String("original", req.Extension), zap.String("cleaned", extension))
		}
	}

	// Construct agent name: extension@domain
	agentName := extension + "@" + req.Domain

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Update agent state
	agent, err := h.ds.UpdateAgentState(ctx, agentName, req.State, req.QueueID)
	if err != nil {
		h.logger.Error("Failed to update agent state", zap.Error(err), zap.String("agent", agentName), zap.String("queue_id", req.QueueID))
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(agent)
}

// SetAgentAvailable sets agent status back to Available after call ends
func (h *Handler) SetAgentAvailable(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Extension string `json:"extension"`
		Domain    string `json:"domain"`
		QueueID   string `json:"queue_id"`
		CallUUID  string `json:"call_uuid"`
	}

	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": "Invalid request body"})
		return
	}

	// Strip device suffixes
	extension := req.Extension
	extension = strings.ReplaceAll(extension, "_web", "")
	extension = strings.ReplaceAll(extension, "_hw", "")

	// Construct agent name
	agentName := extension + "@" + req.Domain

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Set agent status back to Available
	agent, err := h.ds.SetAgentAvailable(ctx, agentName, req.QueueID, req.CallUUID)
	if err != nil {
		h.logger.Error("Failed to set agent Available", zap.Error(err), zap.String("agent", agentName))
		w.WriteHeader(http.StatusInternalServerError)
		json.NewEncoder(w).Encode(map[string]interface{}{"error": err.Error()})
		return
	}
	if agent == nil {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"message": "agent availability update skipped - agent is not in wrap-up",
			"agent":   agentName,
		})
		return
	}
	if agent.Status != "Available" {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"message": "agent availability update skipped - agent is not in wrap-up",
			"agent":   agentName,
			"status":  agent.Status,
		})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	json.NewEncoder(w).Encode(map[string]interface{}{
		"agent":  agent,
		"status": agent.Status,
	})
}
