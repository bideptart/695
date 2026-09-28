package dialplan

import (
	"fmt"
	"time"

	"bitbucket.org/capanicus/ucaas-xml-api/internal/datastore"
)

const (
	HHMM     = "15:04"
	YYYYMMDD = "2006-01-02"
)

// checkOperationalHours is a common function that handles operational hours logic
// Returns (isOpen bool, actions []ActionXML) where:
// - isOpen: true if within operational hours
// - actions: non-empty if custom routing or after-hours actions should be executed
func (d Dialplan) checkOperationalHours(opHours datastore.OperationalHours, domain string) (bool, []datastore.ActionXML) {
	// Check for custom routing (holidays)
	if cr := d.customRoutingXML(opHours.Holiday, opHours.HolidayAction, opHours.Regional.Timezone.Value, domain); len(cr) > 0 {
		// Return custom routing actions with DIALSTATUS
		actions := append(cr, d.addSetAction("set", "DIALSTATUS=Custom Hours"))
		return false, actions
	}

	// Check office hours for weekly schedules
	if opHours.Type == "weekly" {
		officeHour := opHours.GetOfficeHour()
		if officeHour != nil && !d.officeHourXML(opHours.Regional.Timezone.Value, *officeHour) {
			// Return after-hours actions
			actions := []datastore.ActionXML{d.addSetAction("set", "DIALSTATUS=After Hours")}
			actions = append(actions, d.callTypeDialplanXML(opHours.AfterHourAction.Type, opHours.AfterHourAction.Value, domain)...)
			return false, actions
		}
	}

	// Within operational hours
	return true, nil
}

func (d Dialplan) officeHourXML(timezone string, officeHours datastore.OfficeHour) bool {
	now := time.Now()
	loc, _ := time.LoadLocation(timezone)
	t := now.In(loc) // convert to location timezone

	day := officeHours.Monday
	switch time.Now().Weekday().String() {
	case "Monday":
		day = officeHours.Monday
	case "Tuesday":
		day = officeHours.Tuesday
	case "Wednesday":
		day = officeHours.Wednesday
	case "Thursday":
		day = officeHours.Thursday
	case "Friday":
		day = officeHours.Friday
	case "Saturday":
		day = officeHours.Saturday
	case "Sunday":
		day = officeHours.Sunday
	}

	if day.Open && (t.Format(HHMM) > day.Start && t.Format(HHMM) < day.End && day.Open) {
		return true
	}
	return false
}

func (d Dialplan) customRoutingXML(holidays []datastore.Holiday, holidayAction datastore.FailOver, timezone string, domain string) []datastore.ActionXML {
	a := []datastore.ActionXML{}
	now := time.Now()
	loc, _ := time.LoadLocation(timezone)
	t := now.In(loc)
	if holidays == nil {
		return []datastore.ActionXML{}
	}
	for _, h := range holidays {
		if h.From <= t.Format(YYYYMMDD) && h.To >= t.Format(YYYYMMDD) {
			if h.Type != "" {
				a = append(a, d.addSetAction("set", fmt.Sprintf("forward_type=%s", h.Type)))
				a = append(a, d.addSetAction("set", fmt.Sprintf("forward_value=%s", h.Value)))
				a = append(a, d.addSetAction("set", fmt.Sprintf("forward_name=%s", h.Name)))
				a = append(a, d.callTypeDialplanXML(h.Type, h.Value, domain)...)
				return a
			} else {
				a = append(a, d.addSetAction("set", fmt.Sprintf("forward_type=%s", holidayAction.Type)))
				a = append(a, d.addSetAction("set", fmt.Sprintf("forward_value=%s", holidayAction.Value)))
				a = append(a, d.addSetAction("set", fmt.Sprintf("forward_name=%s", holidayAction.Name)))
				a = append(a, d.callTypeDialplanXML(holidayAction.Type, holidayAction.Value, domain)...)
				return a
			}
		}
	}
	return []datastore.ActionXML{}
}
