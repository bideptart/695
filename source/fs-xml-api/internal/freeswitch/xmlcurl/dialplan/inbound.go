package dialplan

import (
	"context"
	"fmt"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) inboundDialplanXML(ctx context.Context, context string, numberResponse datastore.Number, channelID string, destinationNumber string, cidNumber string, sipCallId string) (datastore.XML, bool) {

	x := datastore.XML{}
	x.Context = context
	x.Extension = destinationNumber

	c := []datastore.ConditionXML{}
	c = append(c, datastore.ConditionXML{
		Field:      fmt.Sprintf("field=\"destination_number\"  expression=\"^\\+?(%s)$\"", destinationNumber),
		Expression: "break=\"never\"",
		Actions:    d.commonXML(context, numberResponse, channelID, cidNumber, sipCallId),
	})

	e := []datastore.ExtensionXML{}
	e = append(e, datastore.ExtensionXML{
		Name:       destinationNumber,
		Conditions: c,
	})

	x.Extensions = e
	return x, true
}
