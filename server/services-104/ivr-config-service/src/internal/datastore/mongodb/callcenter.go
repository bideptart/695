package mongodb

import (
	"context"
	"encoding/json"
	"strconv"
	"time"

	"bitbucket.org/capanicus/ucaas-configuration-manager/internal/datastore"
	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.uber.org/zap"
)

// CallCenterLookup retrieves call center queue configuration from MongoDB
func (d DS) CallCenterLookup(exten string, domain string) (datastore.CallcenterData, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	c := datastore.CallcenterData{}

	// Get the appropriate database for this domain
	d.logger.Debug("Looking up queue", zap.String("extension", exten), zap.String("domain", domain))

	collection := d.database.Collection("queues")

	// Find the queue by extension, domain, and type
	filter := bson.M{
		"extension": exten,
		"domain":    domain,
	}

	d.logger.Debug("Query filter", zap.Any("filter", filter))

	var result bson.M
	err := collection.FindOne(ctx, filter).Decode(&result)
	if err != nil {
		d.logger.Error("could not find queue", zap.String("extension", exten), zap.String("domain", domain), zap.Error(err))
		return c, false
	}

	q := datastore.CallcenterQueue{}

	// Map MongoDB document to CallcenterQueue struct
	if val, ok := result["uuid"].(string); ok {
		q.Uuid = val
	}
	if val, ok := result["_id"].(primitive.ObjectID); ok {
		q.Uuid = val.Hex()
	}
	// Handle company_uuid as ObjectId
	if val, ok := result["company_uuid"].(primitive.ObjectID); ok {
		q.CompanyUuID = val.Hex()
	} else if val, ok := result["company_uuid"].(string); ok {
		q.CompanyUuID = val
	}
	if val, ok := result["extension"].(string); ok {
		q.Exten = val
	}
	if val, ok := result["domain"].(string); ok {
		q.Domain = val
	}

	// Parse settings JSON to populate queue fields
	if settings, ok := result["settings"].(bson.M); ok {
		// Convert BSON to JSON for easier parsing
		settingsJSON, err := bson.MarshalExtJSON(settings, false, false)
		if err == nil {
			var settingsData map[string]interface{}
			err = json.Unmarshal(settingsJSON, &settingsData)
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
						// Try to get queue_timeout as different types
						if queueTimeOut, ok := maxWaitTime["queue_timeout"].(string); ok {
							if queueTimeOutValue, err := strconv.ParseInt(queueTimeOut, 10, 64); err == nil {
								q.MaxWaitTime = queueTimeOutValue
							}
						} else if queueTimeOut, ok := maxWaitTime["queue_timeout"].(float64); ok {
							q.MaxWaitTime = int64(queueTimeOut)
						} else if queueTimeOut, ok := maxWaitTime["queue_timeout"].(int); ok {
							q.MaxWaitTime = int64(queueTimeOut)
						} else if queueTimeOut, ok := maxWaitTime["queue_timeout"].(int32); ok {
							q.MaxWaitTime = int64(queueTimeOut)
						} else if queueTimeOut, ok := maxWaitTime["queue_timeout"].(int64); ok {
							q.MaxWaitTime = queueTimeOut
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
	} else if settings, ok := result["settings"].(string); ok {
		// Handle settings as JSON string
		var settingsData map[string]interface{}
		err = json.Unmarshal([]byte(settings), &settingsData)
		if err != nil {
			d.logger.Error("cannot unmarshal settings string", zap.Error(err))
		} else {
			// Same parsing logic as above
			if media, ok := settingsData["media"].(map[string]interface{}); ok {
				if waiting, ok := media["waiting"].(map[string]interface{}); ok {
					if enabled, ok := waiting["enabled"].(bool); ok && enabled {
						if value, ok := waiting["value"].(string); ok {
							q.MohSound = value
						}
					}
				}
			}

			if ringStrategy, ok := settingsData["ring_strategy"].(map[string]interface{}); ok {
				if value, ok := ringStrategy["value"].(string); ok {
					q.QueueStrategy = value
				}

				if maxWaitTime, ok := ringStrategy["max_wait_time"].(map[string]interface{}); ok {
					if queueTimeOut, ok := maxWaitTime["queue_timeout"].(string); ok {
						if queueTimeOutValue, err := strconv.ParseInt(queueTimeOut, 10, 64); err == nil {
							q.MaxWaitTime = queueTimeOutValue
						}
					} else if queueTimeOut, ok := maxWaitTime["queue_timeout"].(float64); ok {
						q.MaxWaitTime = int64(queueTimeOut)
					} else if queueTimeOut, ok := maxWaitTime["queue_timeout"].(int); ok {
						q.MaxWaitTime = int64(queueTimeOut)
					}
				}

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

	// Load tiers and agents for this queue
	// Tiers use queue name (extension@domain), agents use queue UUID
	queueName := exten + "@" + domain
	c.Tiers = d.loadTiers(ctx, queueName)
	c.Agents = d.loadAgents(ctx, q.Uuid)

	d.logger.Debug("queue lookup successful", zap.String("extension", exten), zap.String("domain", domain))

	return c, true
}

// loadTiers retrieves all tiers for a given queue by name
func (d DS) loadTiers(ctx context.Context, queueName string) []datastore.Tier {
	collection := d.database.Collection("tiers")

	filter := bson.M{
		"queue": queueName,
	}

	cursor, err := collection.Find(ctx, filter)
	if err != nil {
		d.logger.Error("could not query tiers", zap.String("queue_name", queueName), zap.Error(err))
		return []datastore.Tier{}
	}
	defer cursor.Close(ctx)

	var tiers []datastore.Tier
	err = cursor.All(ctx, &tiers)
	if err != nil {
		d.logger.Error("could not decode tiers", zap.String("queue_name", queueName), zap.Error(err))
		return []datastore.Tier{}
	}

	d.logger.Debug("tiers loaded", zap.String("queue_name", queueName), zap.Int("count", len(tiers)))
	return tiers
}

// loadAgents retrieves all agents for a given queue
func (d DS) loadAgents(ctx context.Context, queueUuid string) []datastore.Agent {
	collection := d.database.Collection("agents")

	// Convert hex string queue UUID back to ObjectID for MongoDB query
	objectID, err := primitive.ObjectIDFromHex(queueUuid)
	if err != nil {
		d.logger.Error("could not parse queue uuid to ObjectID", zap.String("queue_uuid", queueUuid), zap.Error(err))
		return []datastore.Agent{}
	}

	filter := bson.M{
		"queue_uuid": objectID,
	}

	cursor, err := collection.Find(ctx, filter)
	if err != nil {
		d.logger.Error("could not query agents", zap.String("queue_uuid", queueUuid), zap.Error(err))
		return []datastore.Agent{}
	}
	defer cursor.Close(ctx)

	var agents []datastore.Agent
	err = cursor.All(ctx, &agents)
	if err != nil {
		d.logger.Error("could not decode agents", zap.String("queue_uuid", queueUuid), zap.Error(err))
		return []datastore.Agent{}
	}

	d.logger.Debug("agents loaded", zap.String("queue_uuid", queueUuid), zap.Int("count", len(agents)))
	return agents
}

// CallCenterLookupAll retrieves all call center queues with their agents and tiers
func (d DS) CallCenterLookupAll() ([]datastore.CallcenterData, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	collection := d.database.Collection("queues")

	// Find all queues
	cursor, err := collection.Find(ctx, bson.M{})
	if err != nil {
		d.logger.Error("could not query all queues", zap.Error(err))
		return []datastore.CallcenterData{}, false
	}
	defer cursor.Close(ctx)

	var results []bson.M
	err = cursor.All(ctx, &results)
	if err != nil {
		d.logger.Error("could not decode queues", zap.Error(err))
		return []datastore.CallcenterData{}, false
	}

	var allConfigs []datastore.CallcenterData

	for _, result := range results {
		q := datastore.CallcenterQueue{}

		// Map MongoDB document to CallcenterQueue struct
		if val, ok := result["uuid"].(string); ok {
			q.Uuid = val
		}
		if val, ok := result["_id"].(primitive.ObjectID); ok {
			q.Uuid = val.Hex()
		}
		// Handle company_uuid as ObjectId
		if val, ok := result["company_uuid"].(primitive.ObjectID); ok {
			q.CompanyUuID = val.Hex()
		} else if val, ok := result["company_uuid"].(string); ok {
			q.CompanyUuID = val
		}
		if val, ok := result["extension"].(string); ok {
			q.Exten = val
		}
		if val, ok := result["domain"].(string); ok {
			q.Domain = val
		}

		// Parse settings JSON to populate queue fields
		if settings, ok := result["settings"].(bson.M); ok {
			// Convert BSON to JSON for easier parsing
			settingsJSON, err := bson.MarshalExtJSON(settings, false, false)
			if err == nil {
				var settingsData map[string]interface{}
				err = json.Unmarshal(settingsJSON, &settingsData)
				if err == nil {
					// Extract media configuration for MOH
					if media, ok := settingsData["media"].(map[string]interface{}); ok {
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
						if value, ok := ringStrategy["value"].(string); ok {
							q.QueueStrategy = value
						}

						if maxWaitTime, ok := ringStrategy["max_wait_time"].(map[string]interface{}); ok {
							if queueTimeOut, ok := maxWaitTime["queue_timeout"].(float64); ok {
								q.MaxWaitTime = int64(queueTimeOut)
							} else if queueTimeOut, ok := maxWaitTime["queue_timeout"].(int); ok {
								q.MaxWaitTime = int64(queueTimeOut)
							}
						}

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

		// Load tiers and agents for this queue
		queueName := q.Exten + "@" + q.Domain
		c := datastore.CallcenterData{
			Queue:  q,
			Tiers:  d.loadTiers(ctx, queueName),
			Agents: d.loadAgents(ctx, q.Uuid),
		}

		allConfigs = append(allConfigs, c)
	}

	d.logger.Debug("all queues loaded", zap.Int("count", len(allConfigs)))
	return allConfigs, len(allConfigs) > 0
}
