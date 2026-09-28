package callcenter

// RoutingResult represents the result of a routing operation
type RoutingResult struct {
	AgentFound   bool
	AgentName    string
	QueueDepth   int
	Position     int
	WaitTime     int
	MustHold     bool
	HoldMusicURL string
}
