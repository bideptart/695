package probes

import (
	"io"
	"net/http"
	"os"
	"strconv"
	"time"
)

const (
	defaultProbeAddr = "127.0.0.1:9013" // was ":45334": every interface, and call-manager-api already holds it
)

type statusHandler struct {
	addr        string
	preStopWait time.Duration
}

func probeAddr() string {
	probeAddrEnv := os.Getenv("PROBE_ADDR")
	if probeAddrEnv == "" {
		return defaultProbeAddr
	}
	return probeAddrEnv
}

func preStopWait() time.Duration {
	preStopWaitEnv := os.Getenv("PRESTOP_WAIT_SECONDS")
	if preStopWaitEnv == "" {
		return 1 * time.Second
	}
	i, err := strconv.Atoi(preStopWaitEnv)
	if err != nil {
		return 1 * time.Second
	}
	return time.Duration(i) * time.Second
}

func (s statusHandler) liveness(w http.ResponseWriter, r *http.Request) {
	_, err := io.WriteString(w, "It's working")
	if err != nil {
		http.Error(w, err.Error(), http.StatusServiceUnavailable)
		return
	}
}

func (s statusHandler) readiness(w http.ResponseWriter, r *http.Request) {
	_, err := io.WriteString(w, "Ready to handle traffic")
	if err != nil {
		http.Error(w, err.Error(), http.StatusServiceUnavailable)
		return
	}
}

func (s statusHandler) preStop(w http.ResponseWriter, r *http.Request) {
	time.Sleep(s.preStopWait)
	_, err := io.WriteString(w, "ready to stop")
	if err != nil {
		http.Error(w, err.Error(), http.StatusServiceUnavailable)
		return
	}
}

func New() error {
	var err error
	s := statusHandler{
		addr:        probeAddr(),
		preStopWait: preStopWait(),
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/liveness", s.liveness)
	mux.HandleFunc("/readiness", s.readiness)
	mux.HandleFunc("/prestop", s.preStop)
	srv := &http.Server{Addr: s.addr, Handler: mux}
	go func() error {
		err = srv.ListenAndServe()
		if err != nil {
			return err
		}
		return nil
	}()
	return err
}
