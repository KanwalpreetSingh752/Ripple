const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const socketIO = require('socket.io');
const Conversation = require('./models/conversation');

let io;

const conversationRoom = conversationId => `conversation:${conversationId}`;

const authenticateSocket = (socket, next) => {
  const token = socket.handshake.query && socket.handshake.query.token;
  if (!token) {
    return next(new Error('not authenticated'));
  }

  try {
    const decodedToken = jwt.verify(token, process.env.JWT_SECRET);
    if (!decodedToken.userId) {
      return next(new Error('not authenticated'));
    }
    socket.userId = decodedToken.userId;
  } catch (err) {
    return next(new Error('not authenticated'));
  }

  next();
};

const respondToJoin = (socket, callback, error, data) => {
  if (typeof callback === 'function') {
    return callback(error, data);
  }
  socket.emit(error ? 'conversationError' : 'conversationJoined', error || data);
};

const joinConversation = async (socket, conversationId, callback) => {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    return respondToJoin(socket, callback, { message: 'not authorized' });
  }

  try {
    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: socket.userId
    });
    if (!conversation) {
      return respondToJoin(socket, callback, { message: 'not authorized' });
    }

    socket.join(conversationRoom(conversationId));
    respondToJoin(socket, callback, null, { conversationId: conversationId });
  } catch (err) {
    console.error(err);
    respondToJoin(socket, callback, { message: 'unable to join conversation' });
  }
};

const leaveConversation = (socket, conversationId) => {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    return false;
  }
  socket.leave(conversationRoom(conversationId));
  return true;
};

const broadcastTyping = async (socket, conversationId, event) => {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    return false;
  }

  try {
    const conversation = await Conversation.findOne({
      _id: conversationId,
      participants: socket.userId
    });
    if (!conversation) {
      return false;
    }

    socket.to(conversationRoom(conversationId)).emit(event, {
      conversationId: conversationId,
      userId: socket.userId
    });
    return true;
  } catch (err) {
    console.error(err);
    return false;
  }
};

const init = server => {
  io = socketIO(server, { origins: '*:*' });
  io.use(authenticateSocket);
  io.on('connection', socket => {
    socket.on('joinConversation', (conversationId, callback) => {
      joinConversation(socket, conversationId, callback);
    });
    socket.on('leaveConversation', conversationId => {
      leaveConversation(socket, conversationId);
    });
    socket.on('typing', conversationId => {
      broadcastTyping(socket, conversationId, 'typing');
    });
    socket.on('stopTyping', conversationId => {
      broadcastTyping(socket, conversationId, 'stopTyping');
    });
  });
  return io;
};

const getIO = () => {
  if (!io) {
    throw new Error('Socket.IO has not been initialized');
  }
  return io;
};

module.exports = {
  init: init,
  getIO: getIO,
  conversationRoom: conversationRoom,
  authenticateSocket: authenticateSocket,
  joinConversation: joinConversation,
  leaveConversation: leaveConversation,
  broadcastTyping: broadcastTyping
};
