package natdata

// import (
// 	"encoding/json"
// 	"fmt"
// 	"io/ioutil"
// 	"path/filepath"
// 	"strings"

// 	// "bitbucket.org/mycountrymobile-voice/asr-manager/internal/datastore"
// 	"github.com/nats-io/nats.go"
// 	"go.uber.org/zap"
// )

// type API struct {
// 	ds          datastore.DS
// 	nc          *nats.Conn
// 	logger      *zap.Logger
// 	asrJsonPath string
// }

// func New(ds datastore.DS, asrJsonPath string, natsName string, natsURL string, l *zap.Logger) (API, error) {
// 	x := API{
// 		ds:          ds,
// 		asrJsonPath: asrJsonPath,
// 		logger:      l,
// 	}
// 	opts := []nats.Option{nats.Name(natsName)}
// 	nc, err := nats.Connect(natsURL, opts...)
// 	if err != nil {
// 		return x, err
// 	}
// 	x.nc = nc
// 	nc.Subscribe("asr.transcript", func(msg *nats.Msg) {
// 		x.getTranscriptJobDetails(msg)
// 	})
// 	err = x.nc.Flush()
// 	if err != nil {
// 		return x, err
// 	}
// 	x.logger.Info("nats connected", zap.String("url", natsURL))
// 	return x, nil
// }

// func (a API) Close() {
// 	a.logger.Debug("closing pkg")
// }

// func (a API) getTranscriptJobDetails(m *nats.Msg) {
// 	asr := datastore.ASRData{}
// 	err := json.Unmarshal(m.Data, &asr)
// 	if err != nil {
// 		a.logger.Error("could not unmarshal", zap.Error(err), zap.ByteString("message body", m.Data))
// 		return
// 	}

// 	file, _ := json.MarshalIndent(asr, "", " ")
// 	j := a.asrJsonPath + strings.TrimSuffix(asr.RecordFile, filepath.Ext(asr.RecordFile)) + ".json"
// 	fmt.Printf("json file path: %v\n", j)
// 	_ = ioutil.WriteFile(j, file, 0644)

// 	// fmt.Printf("asr: %v\n", asr)
// 	// a.transcribeDiarization(asr.Name)

// 	// filename, ok := a.LogRecordCall("recording", "application/json", "/opt/call-recordings/asr/", strings.TrimSuffix(asr.Name, filepath.Ext(asr.Name))+".json", "0", asr.Accountcode, a.logger)
// 	// if !ok {
// 	// 	return
// 	// }
// 	// err = a.ds.UpdateCallLog(asr.DbName, filename, asr.UUID)
// 	// if err != nil {
// 	// 	fmt.Printf("err: %v\n", err)
// 	// }
// }
