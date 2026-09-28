package dialplan

import (
	"fmt"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) MessageXML(dp datastore.DialplanParams) datastore.XML {
	x := datastore.XML{}
	x.Context = dp.Context
	x.Extension = dp.ForwardValue
	x.Domain = dp.Domain
	x.Actions = append(x.Actions,
		d.addSetAction("set", "forward_type=MESSAGE"),
		d.addSetAction("set", fmt.Sprintf("forward_value=%s", dp.DestinationNumber)),
		d.addSetAction("set", fmt.Sprintf("forward_name=%s", dp.ForwardName)),
		d.addSetAction("set", "hangup_after_bridge=true"),
	)
	mu := d.getLocalMediaPath(dp.CompanyUuid, dp.DestinationNumber)
	x.Actions = append(x.Actions, d.callTypeDialplanXML("PLAYMESSAGE", mu, dp.Domain)...)
	return x
}
