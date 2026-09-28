package dialplan

import (
	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) CampaignXML(dp datastore.DialplanParams) (datastore.XML, bool) {
	x := datastore.XML{
		Context:   dp.Context,
		Extension: dp.DestinationNumber,
		Domain:    dp.Domain,
	}

	if dp.DestinationNumber == "outbound" {
		x.Actions = append(x.Actions,
			d.addSetAction("unset", "sip_h_X-Outbound"),
		)
		x.Actions = append(x.Actions, d.callTypeDialplanXML("QUEUE", dp.ForwardValue, dp.Domain)...)
	}
	return x, true
}
