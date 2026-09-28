package dialplan

import (
	"context"
	"fmt"
	"strings"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

func (d Dialplan) parkXML(ctx context.Context, domain string, number string) []datastore.ActionXML {
	x := []datastore.ActionXML{}
	x = append(x, datastore.ActionXML{
		Application: "answer",
		Data:        "",
	})
	x = append(x, datastore.ActionXML{
		Application: "valet_park",
		Data:        fmt.Sprintf("%s %s", domain, strings.TrimPrefix(number, "park+")),
	})
	return x
}
