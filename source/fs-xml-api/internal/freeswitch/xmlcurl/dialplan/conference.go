package dialplan

import (
	"fmt"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) conferenceXML(dp datastore.DialplanParams) datastore.XML {
	x := datastore.XML{}
	x.Context = dp.Context
	x.Extension = dp.ForwardValue
	x.Domain = dp.Domain
	x.Actions = append(x.Actions,
		d.addSetAction("set", "forward_type=AI"),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", dp.ForwardValue)),
		d.addSetAction("set", fmt.Sprintf("forward_name=%s", dp.ForwardName)),
		d.addSetAction("set", "hangup_after_bridge=true"),
	)
	x.Actions = append(x.Actions, d.billingMetadataActions(dp, false, "conference_member", "conference", dp.ForwardValue)...)
	//  dp.DestinationNumber is the uniuque conference ID from ai lua
	x.Actions = append(x.Actions, d.callTypeDialplanXML("CONFERENCE", dp.DestinationNumber, "ai")...)
	return x
}
