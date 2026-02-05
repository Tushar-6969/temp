import mongoose from "mongoose";

const eventSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },

    dateTime: {
      type: Date,
    },

    venue: {
      type: String,
      trim: true,
    },

    address: {
      type: String,
      trim: true,
    },

    city: {
      type: String,
      default: "Sydney",
      index: true,
    },

    description: {
      type: String,
    },

    category: {
      type: [String],
    },

    imageUrl: {
      type: String,
    },

    source: {
      type: String, // TimeOut, Eventbrite, etc.
      required: true,
    },

    originalUrl: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },

    status: {
      type: String,
      enum: ["new", "updated", "inactive", "imported"],
      default: "new",
      index: true,
    },

    lastScrapedAt: {
      type: Date,
      default: Date.now,
    },

    // dashboard action fields
    importedAt: Date,
    importedBy: String,
    importNotes: String,
  },
  {
    timestamps: true,
  }
);

export default mongoose.model("Event", eventSchema);
