const mongoose = require('mongoose');
const Schema = mongoose.Schema;

const conversationSchema = new Schema(
  {
    participantKey: {
      type: String,
      unique: true,
      sparse: true
    },
    participants: {
      type: [
        {
          type: Schema.Types.ObjectId,
          ref: 'User'
        }
      ],
      required: true,
      validate: {
        validator: participants =>
          participants.length === 2 &&
          participants[0].toString() !== participants[1].toString(),
        message: 'A conversation must have two different participants'
      }
    }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Conversation', conversationSchema);
