package serverhttp

import (
	"net/http"

	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/callcenter"
	"bitbucket.org/capanicus/ucaas-fs-callcenter/internal/datastore/mongodb"
	"go.uber.org/zap"
	"goji.io"
	"goji.io/pat"
)

func ListenAndServe(addr string, jwtSecret []byte, ds *mongodb.DS, cc *callcenter.CallcenterEngine, logger *zap.Logger) error {
	mux := goji.NewMux()

	h := NewHandler(ds, cc, logger)

	// Queue endpoints
	mux.HandleFunc(pat.Get("/api/callcenter/queues/:queue/depth"), h.GetQueueDepth)
	mux.HandleFunc(pat.Get("/api/callcenter/queues/:queue/members"), h.GetQueueMembers)
	mux.HandleFunc(pat.Get("/api/callcenter/queues/:queue/agents"), h.GetQueueAgents)

	// Member endpoints
	mux.HandleFunc(pat.Get("/api/callcenter/members/:uuid"), h.GetMember)
	mux.HandleFunc(pat.Post("/api/callcenter/members/:uuid/offer"), h.OfferMember)

	// Agent endpoints
	mux.HandleFunc(pat.Get("/api/callcenter/agents/:name"), h.GetAgent)
	mux.HandleFunc(pat.Put("/api/callcenter/agents/status"), h.UpdateAgentStatusByExtensionDomain)
	mux.HandleFunc(pat.Put("/api/callcenter/agents/state"), h.UpdateAgentState)
	// mux.HandleFunc(pat.Put("/api/callcenter/agents/call-end"), h.RecordAgentCallEnd)
	// mux.HandleFunc(pat.Put("/api/callcenter/agents/user-detail"), h.UpdateAgentUserDetail)
	// mux.HandleFunc(pat.Get("/api/callcenter/agents/user/:userUUID"), h.GetAgentByUserUUID)
	// mux.HandleFunc(pat.Get("/api/callcenter/queues/:queue/agents-by-role"), h.GetAgentsByTeam)
	// mux.HandleFunc(pat.Post("/api/callcenter/agents/no-answer"), h.RecordAgentNoAnswer)
	// mux.HandleFunc(pat.Put("/api/callcenter/agents/available"), h.ResetAgentNoAnswerOnAvailable)
	// mux.HandleFunc(pat.Post("/api/callcenter/agents/call-offered"), h.RecordAgentCallOffered)
	// mux.HandleFunc(pat.Post("/api/callcenter/agents/call-start"), h.SetAgentOnCall)
	mux.HandleFunc(pat.Post("/api/callcenter/agents/call-complete"), h.SetAgentAvailable)
	mux.HandleFunc(pat.Post("/api/callcenter/agents/wrapup-start"), h.SetAgentWrappingUp)

	// Live calls endpoints
	// mux.HandleFunc(pat.Get("/api/callcenter/queues/:queue_uuid/calls/active"), h.GetActiveCalls)
	// mux.HandleFunc(pat.Get("/api/callcenter/queues/:queue_uuid/calls/history"), h.GetCallHistory)

	// Health check
	mux.HandleFunc(pat.Get("/health"), func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"status":"ok"}`))
	})

	logger.Info("HTTP server starting", zap.String("addr", addr))
	return http.ListenAndServe(addr, mux)
}
