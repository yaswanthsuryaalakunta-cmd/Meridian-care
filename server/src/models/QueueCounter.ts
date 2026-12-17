import { Schema, model } from "mongoose";

interface QueueCounterDocument {
  _id: string;
  value: number;
}

const queueCounterSchema = new Schema<QueueCounterDocument>(
  {
    _id: { type: String, required: true },
    value: { type: Number, required: true, default: 0 },
  },
  { versionKey: false }
);

export const QueueCounter = model<QueueCounterDocument>("QueueCounter", queueCounterSchema);
