package dialplan

import (
	"encoding/json"
	"fmt"
	"math"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) numberXML(dp datastore.DialplanParams, userInfo datastore.UserInfo) []datastore.ActionXML {
	// Pre-allocate with reasonable capacity
	a := make([]datastore.ActionXML, 0, 15)
	dp.Accountcode = userInfo.CompanyUuid.String
	dp.CompanyUuid = userInfo.CompanyUuid.String
	// dp.SiteUuid = userInfo.SiteUuid.String

	a = append(a, d.addSetAction("export", fmt.Sprintf("username=%s", userInfo.Exten)),
		d.addSetAction("export", fmt.Sprintf("sip_h_X-ForwardValue=%s", dp.DestinationNumber)),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", dp.DestinationNumber)))
	metadataBillable := true
	legRole, segment := billingLegRole(dp)
	destination := dp.DestinationNumber
	rowOwner := "business"
	isInboundForwardChild := strings.EqualFold(strings.TrimSpace(dp.CallReceived), "Y") &&
		strings.TrimSpace(dp.OriginatingLegUUID) != ""

	if isInboundForwardChild {
		metadataBillable = false
		legRole = "technical_forward_child"
		segment = "technical"
		rowOwner = "technical"
	}
	if strings.EqualFold(strings.TrimSpace(dp.Billable), "false") &&
		strings.EqualFold(strings.TrimSpace(dp.BillingSegment), "technical") &&
		strings.TrimSpace(dp.BillingLegRole) != "" {
		metadataBillable = false
		legRole = strings.TrimSpace(dp.BillingLegRole)
		segment = strings.TrimSpace(dp.BillingSegment)
		rowOwner = "technical"
	}
	if normalizeOutboundRowOwner(dp.OutboundRowOwner) == "technical" {
		rowOwner = "technical"
	}
	a = append(a, d.outboundRowOwnerActions(rowOwner)...)
	a = append(a, d.billingMetadataActions(dp, metadataBillable, legRole, segment, destination)...)
	if dp.HoldMusic != "" || userInfo.UserSetting.Media.Hold.Enabled {
		mu := d.getLocalMediaPath(dp.CompanyUuid, dp.HoldMusic)
		a = append(a, d.addSetAction("export", fmt.Sprintf("hold_music=%s", mu)))
	} else if userInfo.Media.Hold.Enabled {
		mu := d.getLocalMediaPath(dp.CompanyUuid, userInfo.Media.Hold.Value)
		a = append(a, d.addSetAction("export", fmt.Sprintf("hold_music=%s", mu)))
	}
	// Remove common international prefixes:  00, 0
	// Validate number length (must be between 9-15 digits)
	number := d.numberRegex.ReplaceAllString(dp.DestinationNumber, "")
	number = strings.TrimPrefix(number, "00")
	if len(number) > 1 && strings.HasPrefix(number, "0") {
		number = strings.TrimPrefix(number, "0")
	}

	if len(number) < 9 || len(number) > 15 {
		return d.handleErrorResponse(a, "INVALID_INPUT", userInfo.CallerID.String)
	}
	// Check and Set caller ID if available
	if userInfo.CallerID.String == "" && dp.EffectiveCallerIDNumber == "" {
		// Batch no caller ID actions and return early
		return append(a,
			d.addSetAction("set", "effective_caller_id_name=No CallerID"),
			d.addSetAction("set", "effective_caller_id_number=+1234567890"),
			d.addSetAction("set", "DIALSTATUS=No CallerID"),
		)
	}

	// Fetch call routes and contact info in parallel to reduce PDD
	routesChan := make(chan struct {
		data []byte
		ok   bool
	})
	contactChan := make(chan struct {
		actions []datastore.ActionXML
		blocked bool
	})

	// Fetch call routes in goroutine
	go func() {
		routes, ok := d.getCallRoutes("number", number, dp.Domain, userInfo.PlanUuid.String, userInfo.CompanyUuid.String, userInfo.CallerID.String)
		routesChan <- struct {
			data []byte
			ok   bool
		}{routes, ok}
	}()

	// Fetch contact info in goroutine
	go func() {
		dbName := d.databasePrefix + strings.TrimSuffix(dp.Domain, "."+d.baseDomain)
		contactActions, blocked := d.contactXML(number, dp.Domain, userInfo.CompanyUuid.String, dbName, "number")
		contactChan <- struct {
			actions []datastore.ActionXML
			blocked bool
		}{contactActions, blocked}
	}()

	// Get contact actions (already fetching in parallel)
	contactResult := <-contactChan
	if contactResult.blocked {
		return d.handleErrorResponse(a, "BLOCKED_CONTACT", userInfo.CallerID.String)
	}
	a = append(a, contactResult.actions...)

	// Wait for call routes
	routesResult := <-routesChan
	routes := routesResult.data
	ok := routesResult.ok

	var response datastore.Response
	// Handle errors in fetching call routes
	if err := json.Unmarshal(routes, &response); err != nil {
		return d.handleErrorResponse(a, "UNKNOWN_ERR", userInfo.CallerID.String)
	}
	if !ok {
		return d.handleErrorResponse(a, response.Message, userInfo.CallerID.String)
	}

	// Extract rate card details - batch all plan-related exports
	plan := response.Plan
	a = append(a,
		d.addSetAction("export", fmt.Sprintf("plan_rate_id=%s", plan.RateCard.RateID)),
		d.addSetAction("export", fmt.Sprintf("sell_rate=%f", plan.RateCard.Rate)),
		d.addSetAction("export", fmt.Sprintf("sell_billingblock=%s", plan.RateCard.BillingBlock)),
		d.addSetAction("export", fmt.Sprintf("sell_prog_billingblock=%s", plan.RateCard.ProgressiveBlock)),
		d.addSetAction("export", fmt.Sprintf("destination=%s", plan.RateCard.Prefix)),
		d.addSetAction("export", fmt.Sprintf("destination_name=%s", plan.RateCard.Destination)),
	)

	// If destination is active, calculate timeout and process carriers
	if plan.RateCard.Status == "A" {
		timeout := 0
		if plan.AllowedCountriesFlag && plan.Credit > plan.RateCard.Rate {
			a = append(a, d.addSetAction("export", "outbound_charge_type=FREE"))
			timeout = d.calculateCallTimeout(plan.RateCard.Rate, plan.Credit)
		} else {
			timeout = d.calculateCallTimeout(plan.RateCard.Rate, userInfo.CallCredit)
			if timeout <= 0 {
				return d.handleErrorResponse(a, "LOW_BALANCE", userInfo.CallerID.String)
			}
		}
		// caller ID management
		a = append(a, d.addSetAction("sched_hangup", fmt.Sprintf("+%d", timeout)))
		a = append(a, d.addSetAction("set", fmt.Sprintf("bridge_answer_timeout=%d", DefaultCallOutTimeout)))

		// Process carriers
		if len(plan.Carriers) > 0 {
			a = append(a, d.processCarrierDetails(plan.Carriers, number, userInfo, dp)...)
		} else {
			return d.handleErrorResponse(a, "NO_ACTIVE_CARRIER", userInfo.CallerID.String)
		}
		return a
	}

	// If destination is inactive
	return d.handleErrorResponse(a, "IN_ACTIVE_DESTINATION", userInfo.CallerID.String)
}

// Handles error responses
func (d Dialplan) handleErrorResponse(a []datastore.ActionXML, status string, didNumber string) []datastore.ActionXML {
	return append(a,
		d.addSetAction("set", fmt.Sprintf("DIALSTATUS=%s", status)),
		d.addSetAction("lua", "/etc/freeswitch/scripts/outbound_call_failure_handler.lua"),
	)
}

// Calculates call timeout based on user credit and rate card
func (d Dialplan) calculateCallTimeout(rate float64, credit float64) int {
	if credit > 0 {
		return int(math.Floor(credit/rate) * 60)
	}
	return 0
}

// Processes carrier details and returns a list of ActionXML
func (d Dialplan) processCarrierDetails(carriers []datastore.Carriers, number string, userInfo datastore.UserInfo, dp datastore.DialplanParams) []datastore.ActionXML {
	// Pre-allocate based on active carriers estimate
	a := make([]datastore.ActionXML, 0, len(carriers)*15)

	for _, c := range carriers {
		if c.RateCard.Status != "A" {
			continue
		}

		// Batch all carrier-related exports together
		a = append(a,
			d.addSetAction("export", fmt.Sprintf("provider_rate_id=%s", c.RateCard.RateID)),
			d.addSetAction("export", fmt.Sprintf("buy_billingblock=%s", c.RateCard.BillingBlock)),
			d.addSetAction("export", fmt.Sprintf("buy_progbillingblock=%s", c.RateCard.ProgressiveBlock)),
			d.addSetAction("export", fmt.Sprintf("provider_uuid=%s", c.Uuid)),
			d.addSetAction("export", fmt.Sprintf("buy_rate=%f", c.RateCard.Rate)),

			// Export additional user details
			d.addSetAction("export", fmt.Sprintf("plan_uuid=%s", userInfo.PlanUuid.String)),
			d.addSetAction("export", fmt.Sprintf("call_credit=%f", userInfo.CallCredit)),
		)
		// callerId maangement
		if dp.CallerIDFromPortal {
			userInfo.CallerID.String = dp.EffectiveCallerIDNumber
		}
		if c.IP == "sip.telnyx.com" || c.IP == "out.didww.com" {
			a = append(a,
				d.addSetAction("set", fmt.Sprintf("effective_caller_id_name=%s", userInfo.CallerID.String)),
				d.addSetAction("set", fmt.Sprintf("effective_caller_id_number=%s", userInfo.CallerID.String)),
			)
		} else {
			if dp.EffectiveCallerIDNumber != "" && dp.EffectiveCallerIDNumber != "0000000000" && len(dp.EffectiveCallerIDNumber) > 7 {
				userInfo.CallerID.String = dp.EffectiveCallerIDNumber
			}
			a = append(a,
				d.addSetAction("set", fmt.Sprintf("effective_caller_id_name=%s", userInfo.CallerID.String)),
				d.addSetAction("set", fmt.Sprintf("effective_caller_id_number=%s", userInfo.CallerID.String)),
			)
		}

		// Bridge the call
		a = append(a, d.addSetAction("export", fmt.Sprintf("dial_prefix=%s", c.AddPrefix)))
		legRole, segment := billingLegRole(dp)
		bridgeBillable := true
		bridgeLegRole := legRole
		bridgeSegment := segment
		isNonTransferNumberContext := !strings.EqualFold(strings.TrimSpace(dp.Context), "xfer")
		isForwardOwnedNumberBridge := strings.EqualFold(strings.TrimSpace(dp.CallReceived), "Y") ||
			(strings.EqualFold(strings.TrimSpace(dp.ForwardType), "EXTENSION") && strings.TrimSpace(dp.ForwardValue) != "")
		isOriginalOwnerNumberBridge := isNonTransferNumberContext &&
			normalizeOutboundRowOwner(dp.OutboundRowOwner) != "technical" &&
			legRole == "original_pstn" &&
			segment == "original"
		if isNonTransferNumberContext && (isForwardOwnedNumberBridge || isOriginalOwnerNumberBridge) {
			bridgeBillable = false
			bridgeSegment = "technical"
			if isForwardOwnedNumberBridge {
				bridgeLegRole = "technical_forward_child"
			} else {
				bridgeLegRole = "technical_outbound_child"
			}
		}
		bridgeBillingVars := d.bridgeBillingVars(dp, bridgeBillable, bridgeLegRole, bridgeSegment, dp.DestinationNumber)
		if strings.Contains(c.IP, "voipcloud") {
			a = append(a, d.addSetAction("bridge", fmt.Sprintf(
				"[^^:$${x_sip_outbound}:%s:leg_timeout=%d:absolute_codec_string=%s]sofia/gateway/voipcloud_au/%s",
				bridgeBillingVars, DefaultCallTimeout, c.Codecs, number)))
		} else {
			a = append(a, d.addSetAction("bridge", fmt.Sprintf(
				"[^^:$${x_sip_outbound}:%s:leg_timeout=%d:absolute_codec_string=%s]sofia/internal/%s%s@%s;fs_path=sip:${distributor sipcore ${sofia profile internal gwlist down}}",
				bridgeBillingVars, DefaultCallTimeout, c.Codecs, c.AddPrefix, number, c.IP,
			)))
		}
		a = append(a, d.addSetAction("lua", "/etc/freeswitch/scripts/outbound_call_failure_handler.lua"))
	}
	return a
}

// Helper function to lookup user information
func (d Dialplan) lookupUser(dp datastore.DialplanParams) (datastore.UserInfo, bool) {
	if len(dp.User) <= 6 {
		return d.ds.UserLookup(dp.User, dp.Domain)
	} else if dp.Accountcode != "" {
		return d.ds.UserLookupByAccountCode(dp.Accountcode, dp.Domain)
	} else if dp.CompanyUuid != "" {
		return d.ds.UserLookupByCompanyUuid(dp.CompanyUuid)
	}
	return datastore.UserInfo{}, false
}
