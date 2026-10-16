package mysql

import (
	"encoding/json"
	"fmt"
	"strconv"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"go.uber.org/zap"
)

func (d DS) callCenterLookup(exten string, domain string) (datastore.CallcenterData, error) {
	c := datastore.CallcenterData{}
	q := fmt.Sprintf("SELECT uuid, company_uuid, extension, domain, settings FROM queues WHERE extension = '%s' AND domain = '%s' ", exten, domain)
	fmt.Printf("q: %v\n", q)
	row, err := d.db.Query(q)

	if err != nil {
		return c, err
	}
	defer row.Close()

	for row.Next() {
		q := datastore.CallcenterQueue{}
		var settings []byte
		err := row.Scan(&q.Uuid, &q.CompanyUuID, &q.Exten, &q.Domain, &settings)
		if err != nil {
			d.logger.Error("could not select queue data next", zap.Error(err))
			return c, err
		}

		// Parse settings JSON to populate queue fields
		if settings != nil {
			var settingsData map[string]interface{}
			err = json.Unmarshal(settings, &settingsData)
			if err != nil {
				d.logger.Error("cannot unmarshal settings json", zap.Error(err))
			} else {
				// Extract media configuration for MOH
				if media, ok := settingsData["media"].(map[string]interface{}); ok {
					// Set MOH sound from waiting media
					if waiting, ok := media["waiting"].(map[string]interface{}); ok {
						if enabled, ok := waiting["enabled"].(bool); ok && enabled {
							if value, ok := waiting["value"].(string); ok {
								q.MohSound = value
							}
						}
					}
				}

				// Extract ring_strategy configuration
				if ringStrategy, ok := settingsData["ring_strategy"].(map[string]interface{}); ok {
					// Set queue strategy value
					if value, ok := ringStrategy["value"].(string); ok {
						q.QueueStrategy = value
					}

					// Set max wait time configuration
					if maxWaitTime, ok := ringStrategy["max_wait_time"].(map[string]interface{}); ok {
						fmt.Printf("maxWaitTime: %v\n", maxWaitTime)

						// Try to get queue_timeout as different types (could be string or number in JSON)
						if queueTimeOut, ok := maxWaitTime["queue_timeout"].(string); ok {
							// Convert string to int64
							if queueTimeOutValue, err := strconv.ParseInt(queueTimeOut, 10, 64); err == nil {
								q.MaxWaitTime = queueTimeOutValue
							}
						} else if queueTimeOut, ok := maxWaitTime["queue_timeout"].(float64); ok {
							// JSON numbers are unmarshaled as float64
							q.MaxWaitTime = int64(queueTimeOut)
						} else if queueTimeOut, ok := maxWaitTime["queue_timeout"].(int); ok {
							// In case it's already an int
							q.MaxWaitTime = int64(queueTimeOut)
						}
					}

					// Set leave room if no agent
					if leaveRoom, ok := ringStrategy["leave_room_if_no_agent"].(bool); ok {
						if leaveRoom {
							q.MaxWaitTimeWithNoAgent = 1
						} else {
							q.MaxWaitTimeWithNoAgent = 0
						}
					}
				}
			}
		}

		// Set default values for other fields
		q.TimeBaseScore = "system"
		q.MaxWaitTimeWithNoAgentTimeReached = 5
		q.TierRulesApply = false
		q.TierRuleWaitSecond = 300
		q.TierRuleWaitMultiplyLevel = false
		q.TierRuleNoAgentNoWait = false
		q.DiscardAbandonedAfter = 14400
		q.AbandonedResumeAllowed = false

		c.Queue = q

		fmt.Printf("print: %v\n", c)
	}

	return c, nil
}

func (d DS) CallCenterLookup(exten string, domain string) (datastore.CallcenterData, bool) {
	c, err := d.callCenterLookup(exten, domain)
	if err != nil {
		d.logger.Error("could not select Unique queue data", zap.Error(err))
		return c, false
	}
	return c, true
}

func (d DS) CallCenterLookupAll() ([]datastore.CallcenterData, bool) {
	// MySQL implementation returns empty for now
	// This method needs to query all queues from the database
	// For now, returning empty slice to satisfy interface
	d.logger.Warn("CallCenterLookupAll not implemented for MySQL")
	return []datastore.CallcenterData{}, false
}
