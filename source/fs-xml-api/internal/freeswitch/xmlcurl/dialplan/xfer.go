package dialplan

import (
	"context"
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
	"go.uber.org/zap"
)

func (d Dialplan) referredBy(ctx context.Context, user string, domain string) (string, string) {
	u := strings.Split(user, ":")
	l := len(u) - 1
	if l >= 1 {
		user = u[l]
	}
	s := strings.Split(domain, ";")
	if len(s) > 1 {
		domain = s[0]
	}
	s = strings.Split(domain, "?")
	if len(s) > 1 {
		domain = s[0]
	}
	return user, domain
}

func (d Dialplan) refer(ctx context.Context, refer string) (string, string) {
	d.logger.Debug("formatting refer", zap.String("referred by", refer))

	// Input validation
	if refer == "" {
		d.logger.Warn("empty refer string provided")
		return "", ""
	}

	referTo := strings.Trim(refer, "<>")
	r := strings.Split(referTo, "@")
	if len(r) != 2 {
		d.logger.Warn("invalid refer format, expected user@domain", zap.String("refer", referTo))
		return "", ""
	}

	user, domain := d.referredBy(ctx, r[0], r[1])
	for _, suffix := range []string{"", "_web", "_hw"} {
		user = strings.TrimSuffix(user, suffix)
	}

	// Validate extracted user and domain
	if user == "" || domain == "" {
		d.logger.Warn("failed to extract valid user or domain", zap.String("user", user), zap.String("domain", domain))
		return "", ""
	}

	return user, domain
}

func (d Dialplan) xferDialplanXML(ctx context.Context, dp datastore.DialplanParams, xferUser string) (datastore.XML, bool) {

	x := datastore.XML{}
	x.Context = dp.Context
	x.Extension = dp.DestinationNumber
	d.logger.Info("referred by", zap.String("referredBy", xferUser), zap.String("domain", dp.Domain), zap.String("DestinationNumber", dp.DestinationNumber))
	if strings.HasPrefix(dp.DestinationNumber, "park+") {
		x.Actions = d.parkXML(ctx, dp.Domain, strings.TrimPrefix(dp.DestinationNumber, "park+"))
		return x, true
	}
	if strings.HasPrefix(dp.DestinationNumber, "scheduleCallbacksuccess") {
		x.Actions = d.callTypeDialplanXML("HANGUP", "", "")
		return x, true
	}

	user, domain := d.refer(ctx, xferUser)

	x.Actions = append(x.Actions, d.addSetAction("export", fmt.Sprintf("xferUser=%s", user)))
	x.Actions = append(x.Actions, d.addSetAction("export", "is_xfer=true"))
	outboundRequst, ok := d.outbound(dp.ChannelID, dp.DestinationNumber)
	if !ok {
		return datastore.XML{}, false
	}
	// Add common outbound actions
	x.Actions = append(x.Actions, d.commonOutXML(outboundRequst, dp.Domain, dp.Timeout)...)

	if strings.HasPrefix(dp.DestinationNumber, "*") { // to handle specific voicemail
		x.Actions = append(x.Actions, d.callTypeDialplanXML("VOICEMAIL", strings.TrimPrefix(dp.DestinationNumber, "*"), dp.Domain)...)
		return x, true
	} else if outboundRequst.calltype == "O" { // outbound call
		x.Actions = append(x.Actions, d.addSetAction("export", "call_dialed=Y"))

		userInfo, ok := d.ds.UserLookup(user, domain)
		if !ok {
			d.logger.Error("user lookup failed for transfer", zap.String("user", user), zap.String("domain", domain))
			return x, false
		}

		// Set forwarding details
		x.Actions = append(x.Actions,
			d.addSetAction("set", "forward_type=PHONE"),
			d.addSetAction("set", fmt.Sprintf("forward_value=%s", dp.DestinationNumber)),
			d.addSetAction("set", fmt.Sprintf("agent_name=%s", userInfo.Name)),
			d.addSetAction("export", fmt.Sprintf("sip_h_X-ForwardType=PHONE")),
			d.addSetAction("export", fmt.Sprintf("sip_h_X-ForwardValue=%s", dp.DestinationNumber)),
			d.addSetAction("export", fmt.Sprintf("sip_h_X-DisplayNumber=%s", dp.DestinationNumber)),
		)

		// Determine if call recording should be enabled
		recordCall := userInfo.UserSetting.Recording.Automatic.Enabled &&
			(userInfo.UserSetting.Recording.Automatic.Value == "outgoing" ||
				userInfo.UserSetting.Recording.Automatic.Value == "all")

		x.Actions = append(x.Actions, d.recordingXML(recordCall, userInfo.UserSetting.Recording.OnDemand.Enabled, dp.Uuid, "Outbound", recordCall)...)

		// Use caller ID from front end if provided

		// Process number XML logic
		x.Actions = append(x.Actions, d.numberXML(dp, userInfo)...)
		return x, true
	} else { // transfer to internal extension call
		d.logger.Debug("processing internal extension transfer", zap.String("destination", dp.DestinationNumber))

		callCalleeInfo, ok := d.ds.UserLookup(dp.DestinationNumber, domain)
		if !ok {
			d.logger.Error("callee lookup failed for internal transfer",
				zap.String("destination", dp.DestinationNumber),
				zap.String("domain", domain))
			return x, false
		}
		// Set caller ID for transfer
		dp.User = strings.TrimPrefix(dp.User, dp.DialPrefix)

		// Use the forwarded destination when available; otherwise, use the original
		// destination number.
		billingDestination := strings.TrimSpace(dp.ForwardValue)
		if billingDestination == "" {
			billingDestination = dp.DestinationNumber
		}

		forwardType := strings.ToUpper(strings.TrimSpace(dp.ForwardType))
		formattedDestination := d.formatNumber(billingDestination)

		isPSTNTransfer := forwardType == "PHONE" || forwardType == "MOBILE" || (len(formattedDestination) >= 7)

		billingLegRole := "internal_transfer_target"
		billingSegment := "technical"
		billingEnabled := false

		if isPSTNTransfer {
			billingLegRole = "pstn_transfer_continuation"
			billingSegment = "post_transfer"
			billingEnabled = true
		}

		x.Actions = append(x.Actions,
			d.addSetAction("set", "forward_type=EXTENSION"),
			d.addSetAction("set", fmt.Sprintf("forward_value=%s", callCalleeInfo.Exten)),
			d.addSetAction("set", fmt.Sprintf("forward_name=%s", callCalleeInfo.Name)),
			d.addSetAction("export", "sip_h_X-ForwardType=EXTENSION"),
			d.addSetAction("set", fmt.Sprintf("transfer_target_value=%s", callCalleeInfo.Exten)),
			d.addSetAction("set", fmt.Sprintf("effective_caller_id_name=%s", dp.User)),
			d.addSetAction("set", fmt.Sprintf("effective_caller_id_number=%s", dp.User)),
			d.addSetAction("export", fmt.Sprintf("sip_h_X-originalNumber=%s", dp.User)),
		)
		x.Actions = append(x.Actions, d.billingMetadataActions(dp, billingEnabled, billingLegRole, billingSegment, billingDestination)...)

		for _, suffix := range []string{"", "_web", "_hw"} {
			dp.OriginalCallerNumber = strings.TrimSuffix(dp.OriginalCallerNumber, suffix)
		}
		if len(dp.OriginalCallerNumber) <= 6 { // check if internal calls
			x.Actions = append(x.Actions,
				d.addSetAction("export", fmt.Sprintf("contact_name=%s", strings.TrimSpace(callCalleeInfo.Name))),
				d.addSetAction("export", fmt.Sprintf("contact_uuid=%s", dp.DestinationNumber)),
			)
		} else {
			x.Actions = append(x.Actions,
				d.addSetAction("export", fmt.Sprintf("agent_name=%s", strings.TrimSpace(callCalleeInfo.Name))),
				d.addSetAction("export", fmt.Sprintf("agent_extension=%s", dp.DestinationNumber)),
			)
		}
		x.Actions = append(x.Actions, d.extenXML(dp, callCalleeInfo)...)
		return x, true
	}
}
