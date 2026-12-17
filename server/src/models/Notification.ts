import { Schema, model, Types } from "mongoose";

export interface NotificationDocument {
  userId: Types.ObjectId;
  title: string;
  body: string;
  category: "appointment" | "billing" | "system";
  readAt?: Date;
  createdAt: Date;
}

const notificationSchema = new Schema<NotificationDocument>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    body: { type: String, required: true, trim: true, maxlength: 500 },
    category: { type: String, enum: ["appointment", "billing", "system"], required: true },
    readAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

notificationSchema.index({ userId: 1, createdAt: -1 });

export const Notification = model<NotificationDocument>("Notification", notificationSchema);
