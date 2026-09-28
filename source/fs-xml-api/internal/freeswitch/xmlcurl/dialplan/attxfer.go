package dialplan

import (
	"context"
	"fmt"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) attXferXML(ctx context.Context, context string, destinationNumber string, xferUser string, xferDomain string) (datastore.XML, bool) {
	x := datastore.XML{}
	x.Context = context
	x.Extension = destinationNumber

	x.Actions = append(x.Actions, datastore.ActionXML{
		Application: "set",
		Data:        fmt.Sprintf("call_timeout=%d", DefaultCallOutTimeout),
	})
	x.Actions = append(x.Actions, datastore.ActionXML{
		Application: "set",
		Data:        "continue_on_fail=true",
	})
	x.Actions = append(x.Actions, datastore.ActionXML{
		Application: "set",
		Data:        "x_path=;fs_path=sip:${distributor sipcore ${sofia profile internal gwlist down}}",
	})
	x.Actions = append(x.Actions, datastore.ActionXML{
		Application: "set",
		Data:        fmt.Sprintf("xferUser=%s", xferUser),
	})
	x.Actions = append(x.Actions, datastore.ActionXML{
		Application: "set",
		Data:        "attxfer_cancel_key=#",
	})
	x.Actions = append(x.Actions, datastore.ActionXML{
		Application: "set",
		Data:        "attxfer_hangup_key=*",
	})
	x.Actions = append(x.Actions, datastore.ActionXML{
		Application: "set",
		Data:        "attxfer_conf_key=0",
	})
	x.Actions = append(x.Actions, datastore.ActionXML{
		Application: "lua",
		Data:        "/etc/freeswitch/scripts/att_xfer.lua",
	})
	return x, true
}
