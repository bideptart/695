package mysql

import (
	"fmt"

	"go.uber.org/zap"
)

func (d DS) UpdateCallLog(dbName string, filenName string, uuid string) error {
	q := fmt.Sprintf("UPDATE `%s`.`calls_history` SET transcript_file ='%s' WHERE xml_cdr_uuid ='%s'", dbName, filenName, uuid)
	fmt.Printf("q: %v\n", q)
	_, err := d.db.Exec(q)
	if err != nil {
		d.logger.Error("could not charge user", zap.Error(err))
		return err
	}
	return nil
}
