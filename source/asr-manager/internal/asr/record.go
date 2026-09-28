package asr

// import (
// 	"fmt"
// 	"os"
// 	"time"

// 	"go.uber.org/zap"
// )

// func (c asr) logRecordCall(lv *datastore.LogVars, cv datastore.CallVars, logger *zap.Logger) bool {
// 	if cv.RecordSeconds > "3" {
// 		rp := fmt.Sprintf("%s/%s", c.recordDirectory, cv.CallRecordFile)
// 		i := 0
// 		for next := true; next; next = i < 10 {
// 			if _, err := os.Stat(rp); err == nil {
// 				break
// 			}
// 			time.Sleep(1 * time.Second)
// 			i++
// 		}
// 		filename, ok := c.uploadApi(cv.CallRecordFile, cv.RecordFileSize, cv.Accountcode)
// 		if !ok {
// 			return false
// 		}
// 		lv.RecordFile = filename
// 	} else {
// 		lv.RecordFile = ""
// 		lv.RecordFileSize = ""
// 	}
// 	return true
// }
