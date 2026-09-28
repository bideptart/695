import { Schema, model } from 'mongoose';
import { IQueueAgent } from './request/IQueueAgent';
const QueueAgentSchema = new Schema<IQueueAgent>({
  
  instance_id: { type: String, default: 'single_box', required: true },
  queue_uuid: {type: Schema.Types.ObjectId,index:true,default:null},
  name: { type: String, trim: true },
  user_detail: { type: Schema.Types.Mixed, default: {} }, 
  
  type: { type: String, default: 'callback' },
  
 
  contact: { 
    type: String, 
    default: 'user/1000@default',
    set: (v: string) => {
      // If contact looks like a pure phone number, we prepend '+'
      if (/^\d+$/.test(v)) return `+${v}`;
      return v;
    }
  },
  
  status: { type: String, default: 'On Break' },
  state: { type: String, default: 'Idle' },
  
  // Integer mappings
  max_no_answer: { type: Number, default: 3 },
  wrap_up_time: { type: Number, default: 0 },
  reject_delay_time: { type: Number, default: 0 },
  busy_delay_time: { type: Number, default: 0 },
  no_answer_delay_time: { type: Number, default: 0 },
  
  // Timestamp integers (Unix epoch)
  last_bridge_start: { type: Number, default: 0 },
  last_bridge_end: { type: Number, default: 0 },
  last_offered_call: { type: Number, default: 0 },
  last_status_change: { type: Number, default: 0 },
  
  // Counters
  no_answer_count: { type: Number, default: 0 },
  calls_answered: { type: Number, default: 0 },
  talk_time: { type: Number, default: 0 },
  ready_time: { type: Number, default: 0 },
  external_calls_count: { type: Number, default: 0 }
}, { 
  // Automatically handles created_at and updated_at
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } 
});

// Indexes for performance (common in call center queries)
QueueAgentSchema.index({ status: 1, state: 1 });

 const QueueAgentModel = model<IQueueAgent>('Agent', QueueAgentSchema);
 export default QueueAgentModel;