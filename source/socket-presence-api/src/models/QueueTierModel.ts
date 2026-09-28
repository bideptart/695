import { Schema, model } from 'mongoose';
import { IQueueTier } from './request/IQueueTier';

const QueueTierSchema = new Schema<IQueueTier>({
  queue: { 
    type: String, 
    required: true, 
    index: true,
    trim: true 
  },
  agent: { 
    type: String, 
    required: true, 
    index: true,
    trim: true 
  },
  state: { 
    type: String, 
    default: 'Ready',
    trim: true 
  },
  level: { 
    type: Number, 
    default: 1 
  },
  position: { 
    type: Number, 
    default: 1 
  }
}, { 
  
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } 
});


// This matches the logic of a primary key or unique constraint in SQL.
QueueTierSchema.index({ queue: 1, agent: 1 });


QueueTierSchema.index({ queue: 1, level: 1, position: 1 });

 const QueueTierModel = model<IQueueTier>('Tier', QueueTierSchema);
 export default QueueTierModel;
