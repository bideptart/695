package mongodb

import (
	"context"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.uber.org/zap"
)

func (d *DS) GetQueueByExtensionDomain(ctx context.Context, extension string, domain string) (*Queue, error) {
	collection := d.client.Database(d.database).Collection("queues")
	queue := &Queue{}
	err := collection.FindOne(ctx, bson.M{"extension": extension, "domain": domain}).Decode(queue)
	if err != nil {
		d.logger.Debug("Queue not found", zap.String("extension", extension), zap.String("domain", domain))
		return nil, err
	}
	return queue, nil
}

func (d *DS) GetQueueByUUID(ctx context.Context, uuid string) (*Queue, error) {
	collection := d.client.Database(d.database).Collection("queues")
	queue := &Queue{}
	oid, err := primitive.ObjectIDFromHex(uuid)
	if err != nil {
		d.logger.Debug("Invalid queue UUID format", zap.String("uuid", uuid))
		return nil, err
	}
	err = collection.FindOne(ctx, bson.M{"_id": oid}).Decode(queue)
	if err != nil {
		d.logger.Debug("Queue not found", zap.String("uuid", uuid))
		return nil, err
	}
	return queue, nil
}

// GetCompanyUUIDByDomain returns the CompanyUUID for a given domain by finding
// any queue belonging to that domain. Returns zero ObjectID if not found.
func (d *DS) GetCompanyUUIDByDomain(ctx context.Context, domain string) (primitive.ObjectID, error) {
	collection := d.client.Database(d.database).Collection("queues")
	queue := &Queue{}
	err := collection.FindOne(ctx, bson.M{"domain": domain}).Decode(queue)
	if err != nil {
		d.logger.Debug("No queue found for domain", zap.String("domain", domain))
		return primitive.NilObjectID, err
	}
	return queue.CompanyUUID, nil
}
