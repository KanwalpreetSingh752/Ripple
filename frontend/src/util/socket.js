import io from 'socket.io-client';

let socket = null;

export const connectSocket = token => {
  disconnectSocket();
  socket = io('http://localhost:8081', {
    query: { token: token }
  });
  socket.on('connect_error', error => {
    console.error('Socket connection failed:', error.message);
  });
  return socket;
};

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};

export const getSocket = () => socket;
