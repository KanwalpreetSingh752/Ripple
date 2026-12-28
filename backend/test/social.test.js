const assert = require("node:assert/strict");
const { test } = require("node:test");
const { validateSchema } = require("graphql");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");

const Comment = require("../models/comment");
const Conversation = require("../models/conversation");
const Follow = require("../models/follow");
const Like = require("../models/like");
const Message = require("../models/message");
const Notification = require("../models/notification");
const Post = require("../models/post");
const User = require("../models/user");
const schema = require("../graphql/schema");
const resolvers = require("../graphql/resolvers");
const socket = require("../socket");

const replace = (context, target, property, value) => {
  const original = target[property];
  target[property] = value;
  context.after(() => {
    target[property] = original;
  });
};

const socketApp = (emittedEvents, eventOrder) => ({
  get: name => name === "io"
    ? {
        to: room => ({
          emit: (event, data) => {
            if (eventOrder) {
              eventOrder.push("emit");
            }
            emittedEvents.push({ room, event, data });
          },
        }),
      }
    : undefined,
});

test("social GraphQL schema is valid", () => {
  assert.deepEqual(validateSchema(schema), []);
});

test("updateProfile rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.updateProfile(
      { profileInput: { name: "Name", status: "", avatarUrl: "" } },
      { isAuth: false },
    ),
    /not authenticated/,
  );
});

test("updateProfile saves trimmed profile fields and a normalized avatar path", async (context) => {
  const userId = new mongoose.Types.ObjectId();
  const user = {
    _id: userId,
    _doc: {},
    save: async function () {
      this._doc = {
        name: this.name,
        status: this.status,
        avatarUrl: this.avatarUrl,
      };
      return this;
    },
  };
  replace(context, User, "findById", async id => {
    assert.equal(id, userId.toString());
    return user;
  });

  const result = await resolvers.updateProfile(
    {
      profileInput: {
        name: "  Ada Lovelace  ",
        status: "  Hello world  ",
        avatarUrl: "images\\avatar.png",
      },
    },
    { isAuth: true, userId: userId.toString() },
  );

  assert.equal(result._id, userId.toString());
  assert.equal(result.name, "Ada Lovelace");
  assert.equal(result.status, "Hello world");
  assert.equal(result.avatarUrl, "images/avatar.png");
});

test("updateProfile rejects avatar paths outside the images directory", async () => {
  await assert.rejects(
    resolvers.updateProfile(
      {
        profileInput: {
          name: "User",
          status: "",
          avatarUrl: "../private.png",
        },
      },
      { isAuth: true, userId: new mongoose.Types.ObjectId().toString() },
    ),
    /avatar image path is invalid/,
  );
});

test("likes have a unique user and post index", () => {
  const hasUniqueIndex = Like.schema.indexes().some(([fields, options]) => {
    return fields.user === 1 && fields.post === 1 && options.unique;
  });
  assert.equal(hasUniqueIndex, true);
});

test("follows have a unique follower and following index", () => {
  const hasUniqueIndex = Follow.schema.indexes().some(([fields, options]) => {
    return fields.follower === 1 && fields.following === 1 && options.unique;
  });
  assert.equal(hasUniqueIndex, true);
});

test("notifications require recipient, actor, and a supported type", () => {
  const notification = new Notification({
    recipient: new mongoose.Types.ObjectId(),
    actor: new mongoose.Types.ObjectId(),
    type: "like",
  });

  assert.equal(notification.validateSync(), undefined);
  assert.equal(notification.readAt, null);
  assert.equal(notification.post, undefined);
  assert.equal(notification.comment, undefined);
  assert.ok(notification.createdAt instanceof Date);

  notification.type = "message";
  assert.ok(notification.validateSync().errors.type);
});

test("conversations require two distinct participants", () => {
  const firstUser = new mongoose.Types.ObjectId();
  const secondUser = new mongoose.Types.ObjectId();
  const conversation = new Conversation({
    participants: [firstUser, secondUser],
  });

  assert.equal(conversation.validateSync(), undefined);
  assert.equal(Conversation.schema.options.timestamps, true);

  conversation.participants = [firstUser, firstUser];
  assert.ok(conversation.validateSync().errors.participants);
});

test("createConversation rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.createConversation(
      { userId: new mongoose.Types.ObjectId().toString() },
      { isAuth: false },
    ),
    /not authenticated/,
  );
});

test("createConversation rejects self-conversations", async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  await assert.rejects(
    resolvers.createConversation(
      { userId: userId.toUpperCase() },
      { isAuth: true, userId: userId },
    ),
    /cannot create a conversation with yourself/,
  );
});

test("createConversation creates a direct conversation for an existing user", async (context) => {
  const currentUserId = new mongoose.Types.ObjectId();
  const targetUserId = new mongoose.Types.ObjectId();
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const conversation = {
    _id: new mongoose.Types.ObjectId(),
    _doc: { participants: [{ name: "Current" }, { name: "Target" }] },
    createdAt: createdAt,
    updatedAt: createdAt,
    populate: field => {
      assert.equal(field, "participants");
      return { execPopulate: async () => conversation };
    },
  };
  let createdInput;
  replace(context, User, "findById", async id => {
    assert.equal(id, targetUserId.toString());
    return { _id: targetUserId };
  });
  replace(context, Conversation, "findOne", async () => null);
  replace(context, Conversation, "create", async input => {
    createdInput = input;
    return conversation;
  });

  const result = await resolvers.createConversation(
    { userId: targetUserId.toString() },
    { isAuth: true, userId: currentUserId.toString() },
  );

  assert.deepEqual(createdInput, {
    participantKey: [currentUserId.toString(), targetUserId.toString()]
      .sort()
      .join(":"),
    participants: [currentUserId.toString(), targetUserId.toString()],
  });
  assert.equal(result._id, conversation._id.toString());
  assert.equal(result.updatedAt, createdAt.toISOString());
  assert.equal(result.unreadCount, 0);
});

test("createConversation reuses an existing direct conversation", async (context) => {
  const currentUserId = new mongoose.Types.ObjectId();
  const targetUserId = new mongoose.Types.ObjectId();
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const conversation = {
    _id: new mongoose.Types.ObjectId(),
    _doc: { participants: [{ name: "Current" }, { name: "Target" }] },
    createdAt: createdAt,
    updatedAt: createdAt,
    populate: (field) => {
      assert.equal(field, "participants");
      return { execPopulate: async () => conversation };
    },
  };
  let createCalled = false;
  replace(context, User, "findById", async () => ({ _id: targetUserId }));
  replace(context, Conversation, "findOne", async filter => {
    assert.deepEqual(filter, {
      participants: { $all: [currentUserId.toString(), targetUserId.toString()], $size: 2 },
    });
    return conversation;
  });
  replace(context, Conversation, "create", async () => {
    createCalled = true;
  });

  const result = await resolvers.createConversation(
    { userId: targetUserId.toString() },
    { isAuth: true, userId: currentUserId.toString() },
  );

  assert.equal(createCalled, false);
  assert.equal(result._id, conversation._id.toString());
  assert.equal(result.createdAt, createdAt.toISOString());
});

test("conversations lists only the authenticated user's paginated conversations", async (context) => {
  const userId = new mongoose.Types.ObjectId().toString();
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const conversation = {
    _id: new mongoose.Types.ObjectId(),
    _doc: { participants: [{ name: "Current" }, { name: "Other" }] },
    createdAt: createdAt,
    updatedAt: createdAt,
  };
  let filter;
  let skip;
  let limit;
  replace(context, Conversation, "countDocuments", async queryFilter => {
    filter = queryFilter;
    return 21;
  });
  replace(context, Conversation, "find", queryFilter => {
    filter = queryFilter;
    const query = {
      sort: sort => {
        assert.deepEqual(sort, { createdAt: -1 });
        return query;
      },
      skip: value => {
        skip = value;
        return query;
      },
      limit: value => {
        limit = value;
        return query;
      },
      populate: async field => {
        assert.equal(field, "participants");
        return [conversation];
      },
    };
    return query;
  });
  replace(context, Message, "aggregate", async pipeline => {
    assert.deepEqual(pipeline[0].$match.conversation.$in, [conversation._id]);
    assert.equal(
      pipeline[0].$match.sender.$ne.toString(),
      userId,
    );
    assert.equal(pipeline[0].$match.readAt, null);
    return [{ _id: conversation._id, count: 3 }];
  });

  const result = await resolvers.conversations(
    { page: 2 },
    { isAuth: true, userId: userId },
  );

  assert.deepEqual(filter, { participants: userId });
  assert.equal(skip, 20);
  assert.equal(limit, 20);
  assert.equal(result.totalConversations, 21);
  assert.equal(result.conversations[0]._id, conversation._id.toString());
  assert.equal(result.conversations[0].unreadCount, 3);
});

test("profile rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.profile(
      { userId: new mongoose.Types.ObjectId().toString() },
      { isAuth: false },
    ),
    /not authenticated/,
  );
});

test("profile rejects an invalid user id", async () => {
  await assert.rejects(
    resolvers.profile(
      { userId: "invalid-user-id" },
      { isAuth: true },
    ),
    /user id is invalid/,
  );
});

test("profile returns the user's status and paginated posts", async (context) => {
  const userId = new mongoose.Types.ObjectId();
  const postId = new mongoose.Types.ObjectId();
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const user = {
    _id: userId,
    _doc: { name: "Profile User", status: "Hello there" },
  };
  const post = {
    _id: postId,
    _doc: {
      title: "Profile post",
      creator: { _id: userId, name: "Profile User" },
    },
    createdAt: createdAt,
    updatedAt: createdAt,
  };
  let postFilter;
  let skip;
  let limit;
  replace(context, User, "findById", async id => {
    assert.equal(id, userId.toString());
    return user;
  });
  replace(context, Post, "countDocuments", async filter => {
    assert.deepEqual(filter, { creator: userId.toString() });
    return 11;
  });
  replace(context, Follow, "countDocuments", async filter => {
    if (filter.following) {
      assert.equal(filter.following, userId.toString());
      return 5;
    }
    assert.equal(filter.follower, userId.toString());
    return 3;
  });
  replace(context, Post, "find", filter => {
    postFilter = filter;
    const query = {
      sort: sort => {
        assert.deepEqual(sort, { createdAt: -1 });
        return query;
      },
      skip: value => {
        skip = value;
        return query;
      },
      limit: value => {
        limit = value;
        return query;
      },
      populate: async field => {
        assert.equal(field, "creator");
        return [post];
      },
    };
    return query;
  });

  const result = await resolvers.profile(
    { userId: userId.toString(), page: 2 },
    { isAuth: true },
  );

  assert.deepEqual(postFilter, { creator: userId.toString() });
  assert.equal(skip, 10);
  assert.equal(limit, 10);
  assert.equal(result.user.status, "Hello there");
  assert.equal(result.posts[0]._id, postId.toString());
  assert.equal(result.posts[0].createdAt, createdAt.toISOString());
  assert.equal(result.totalPosts, 11);
  assert.equal(result.followersCount, 5);
  assert.equal(result.followingCount, 3);
});

test("searchUsers rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.searchUsers({ search: "Taylor" }, { isAuth: false }),
    /not authenticated/,
  );
});

test("searchUsers rejects blank search terms", async () => {
  await assert.rejects(
    resolvers.searchUsers({ search: "   " }, { isAuth: true }),
    /search term is invalid/,
  );
});

test("searchUsers matches literal name or email text and paginates results", async (context) => {
  const userId = new mongoose.Types.ObjectId();
  const user = {
    _id: userId,
    _doc: { name: "Taylor*", email: "taylor*@example.com" },
  };
  let filter;
  let skip;
  let limit;
  replace(context, User, "countDocuments", async query => {
    filter = query;
    return 21;
  });
  replace(context, User, "find", queryFilter => {
    filter = queryFilter;
    const query = {
      select: fields => {
        assert.equal(fields, "name email");
        return query;
      },
      sort: sort => {
        assert.deepEqual(sort, { name: 1, _id: 1 });
        return query;
      },
      skip: value => {
        skip = value;
        return query;
      },
      limit: async value => {
        limit = value;
        return [user];
      },
    };
    return query;
  });

  const result = await resolvers.searchUsers(
    { search: "  Taylor*  ", page: 2 },
    { isAuth: true },
  );

  assert.equal(filter.$or[0].name.test("Taylor*"), true);
  assert.equal(filter.$or[0].name.test("TaylorZZ"), false);
  assert.equal(filter.$or[1].email.test("taylor*@example.com"), true);
  assert.equal(filter.$or[0].name.ignoreCase, true);
  assert.equal(skip, 20);
  assert.equal(limit, 20);
  assert.equal(result.users[0]._id, userId.toString());
  assert.equal(result.totalUsers, 21);
});

test("messages require a conversation, sender, and content", () => {
  const message = new Message({
    conversation: new mongoose.Types.ObjectId(),
    sender: new mongoose.Types.ObjectId(),
    content: "Hello",
  });

  assert.equal(message.validateSync(), undefined);
  assert.equal(message.readAt, null);
  assert.equal(Message.schema.options.timestamps, true);

  message.content = "";
  assert.ok(message.validateSync().errors.content);
});

test("messages rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.messages(
      { conversationId: "conversation-id" },
      { isAuth: false },
    ),
    /not authenticated/,
  );
});

test("socket connections require a valid JWT", (context) => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "test-socket-secret";
  context.after(() => {
    if (previousSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = previousSecret;
    }
  });

  const clientSocket = {
    handshake: {
      query: {
        token: jwt.sign({ userId: "user-id" }, process.env.JWT_SECRET),
      },
    },
  };
  let authError;
  socket.authenticateSocket(clientSocket, error => {
    authError = error;
  });
  assert.equal(authError, undefined);
  assert.equal(clientSocket.userId, "user-id");

  const unauthenticatedSocket = { handshake: { query: {} } };
  socket.authenticateSocket(unauthenticatedSocket, error => {
    authError = error;
  });
  assert.match(authError.message, /not authenticated/);

  socket.authenticateSocket(
    { handshake: { query: { token: "invalid-token" } } },
    error => {
      authError = error;
    },
  );
  assert.match(authError.message, /not authenticated/);
});

test("sockets can join only conversations where the user is a participant", async (context) => {
  const conversationId = new mongoose.Types.ObjectId().toString();
  const userId = new mongoose.Types.ObjectId().toString();
  let joinedRoom;
  let joinResponse;
  let conversationExists = true;
  const clientSocket = {
    userId: userId,
    join: room => {
      joinedRoom = room;
    },
  };
  replace(context, Conversation, "findOne", async filter => {
    assert.deepEqual(filter, {
      _id: conversationId,
      participants: userId,
    });
    return conversationExists ? { _id: conversationId } : null;
  });

  await socket.joinConversation(
    clientSocket,
    conversationId,
    (error, data) => {
      joinResponse = { error: error, data: data };
    },
  );
  assert.equal(joinedRoom, socket.conversationRoom(conversationId));
  assert.deepEqual(joinResponse, {
    error: null,
    data: { conversationId: conversationId },
  });

  conversationExists = false;
  await socket.joinConversation(
    clientSocket,
    conversationId,
    (error, data) => {
      joinResponse = { error: error, data: data };
    },
  );
  assert.deepEqual(joinResponse, {
    error: { message: "not authorized" },
    data: undefined,
  });
  assert.equal(joinedRoom, socket.conversationRoom(conversationId));
});

test("sockets can leave a conversation room", () => {
  const conversationId = new mongoose.Types.ObjectId().toString();
  let leftRoom;
  const clientSocket = {
    leave: room => {
      leftRoom = room;
    },
  };

  assert.equal(socket.leaveConversation(clientSocket, conversationId), true);
  assert.equal(leftRoom, socket.conversationRoom(conversationId));
  assert.equal(socket.leaveConversation(clientSocket, "invalid-id"), false);
});

test("typing events are sent only to other members of the conversation", async (context) => {
  const conversationId = new mongoose.Types.ObjectId().toString();
  const userId = new mongoose.Types.ObjectId().toString();
  let emitted;
  replace(context, Conversation, "findOne", async filter => {
    assert.deepEqual(filter, {
      _id: conversationId,
      participants: userId,
    });
    return { _id: conversationId };
  });
  const clientSocket = {
    userId: userId,
    to: room => ({
      emit: (event, data) => {
        emitted = { room: room, event: event, data: data };
      },
    }),
  };

  assert.equal(
    await socket.broadcastTyping(clientSocket, conversationId, "typing"),
    true,
  );
  assert.deepEqual(emitted, {
    room: socket.conversationRoom(conversationId),
    event: "typing",
    data: { conversationId: conversationId, userId: userId },
  });
  assert.equal(
    await socket.broadcastTyping(clientSocket, conversationId, "stopTyping"),
    true,
  );
  assert.equal(emitted.event, "stopTyping");

  replace(context, Conversation, "findOne", async () => null);
  assert.equal(
    await socket.broadcastTyping(clientSocket, conversationId, "stopTyping"),
    false,
  );
  assert.equal(emitted.event, "stopTyping");
});

test("sendMessage rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.sendMessage(
      { conversationId: "conversation-id", content: "Hello" },
      { isAuth: false },
    ),
    /not authenticated/,
  );
});

test("sendMessage persists trimmed content for a participant", async (context) => {
  const conversationId = new mongoose.Types.ObjectId();
  const senderId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  let createdInput;
  const eventOrder = [];
  const message = {
    _id: messageId,
    _doc: { sender: { _id: senderId }, content: "Hello" },
    conversation: conversationId,
    readAt: null,
    createdAt: createdAt,
    updatedAt: createdAt,
    populate: (field) => {
      assert.equal(field, "sender");
      return { execPopulate: async () => message };
    },
  };
  const emittedEvents = [];
  replace(context, Conversation, "findById", async () => ({
    participants: [senderId],
  }));
  replace(context, Message, "create", async (input) => {
    createdInput = input;
    eventOrder.push("persist");
    return message;
  });

  const result = await resolvers.sendMessage(
    {
      conversationId: conversationId.toString(),
      content: "  Hello  ",
    },
    {
      isAuth: true,
      userId: senderId.toString(),
      app: socketApp(emittedEvents, eventOrder),
    },
  );

  assert.deepEqual(createdInput, {
    conversation: conversationId.toString(),
    sender: senderId.toString(),
    content: "Hello",
  });
  assert.equal(result._id, messageId.toString());
  assert.equal(result.conversation, conversationId.toString());
  assert.equal(result.createdAt, createdAt.toISOString());
  assert.equal(emittedEvents[0].room, socket.conversationRoom(conversationId));
  assert.equal(emittedEvents[0].event, "newMessage");
  assert.equal(emittedEvents[0].data._id, messageId.toString());
  assert.deepEqual(eventOrder, ["persist", "emit"]);
});

test("sendMessage rejects non-participants without saving", async (context) => {
  let messageSaved = false;
  replace(context, Conversation, "findById", async () => ({
    participants: [new mongoose.Types.ObjectId()],
  }));
  replace(context, Message, "create", async () => {
    messageSaved = true;
  });

  await assert.rejects(
    resolvers.sendMessage(
      {
        conversationId: new mongoose.Types.ObjectId().toString(),
        content: "Hello",
      },
      {
        isAuth: true,
        userId: new mongoose.Types.ObjectId().toString(),
      },
    ),
    /not authorized/,
  );
  assert.equal(messageSaved, false);
});

test("markMessageRead persists read state once for the other participant", async (context) => {
  const conversationId = new mongoose.Types.ObjectId();
  const recipientId = new mongoose.Types.ObjectId();
  const senderId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  let saveCount = 0;
  const emittedEvents = [];
  const eventOrder = [];
  const message = {
    sender: senderId,
    readAt: null,
    save: async () => {
      saveCount++;
      eventOrder.push("persist");
    },
  };
  replace(context, Conversation, "findById", async () => ({
    participants: [recipientId, senderId],
  }));
  replace(context, Message, "findOne", async (filter) => {
    assert.deepEqual(filter, {
      _id: messageId.toString(),
      conversation: conversationId.toString(),
    });
    return message;
  });

  const args = {
    conversationId: conversationId.toString(),
    messageId: messageId.toString(),
  };
  const req = {
    isAuth: true,
    userId: recipientId.toString(),
    app: socketApp(emittedEvents, eventOrder),
  };
  assert.equal(await resolvers.markMessageRead(args, req), true);
  assert.ok(message.readAt instanceof Date);
  assert.equal(saveCount, 1);
  assert.equal(emittedEvents.length, 1);
  assert.equal(emittedEvents[0].event, "messageRead");
  assert.equal(emittedEvents[0].data.messageId, messageId.toString());
  assert.equal(emittedEvents[0].data.readerId, recipientId.toString());
  assert.deepEqual(eventOrder, ["persist", "emit"]);
  assert.equal(await resolvers.markMessageRead(args, req), true);
  assert.equal(saveCount, 1);
  assert.equal(emittedEvents.length, 1);
});

test("markMessageRead rejects non-participants before looking up the message", async (context) => {
  let messageQueried = false;
  replace(context, Conversation, "findById", async () => ({
    participants: [new mongoose.Types.ObjectId()],
  }));
  replace(context, Message, "findOne", async () => {
    messageQueried = true;
    return null;
  });

  await assert.rejects(
    resolvers.markMessageRead(
      {
        conversationId: new mongoose.Types.ObjectId().toString(),
        messageId: new mongoose.Types.ObjectId().toString(),
      },
      {
        isAuth: true,
        userId: new mongoose.Types.ObjectId().toString(),
      },
    ),
    /not authorized/,
  );
  assert.equal(messageQueried, false);
});

test("markMessageRead rejects marking your own message as read", async (context) => {
  const conversationId = new mongoose.Types.ObjectId();
  const userId = new mongoose.Types.ObjectId();
  replace(context, Conversation, "findById", async () => ({
    participants: [userId],
  }));
  replace(context, Message, "findOne", async () => ({
    sender: userId,
    readAt: null,
    save: async () => assert.fail("own messages should not be marked read"),
  }));

  await assert.rejects(
    resolvers.markMessageRead(
      {
        conversationId: conversationId.toString(),
        messageId: new mongoose.Types.ObjectId().toString(),
      },
      { isAuth: true, userId: userId.toString() },
    ),
    /cannot mark your own message as read/,
  );
});

test("messages rejects users outside the conversation", async (context) => {
  let messagesQueried = false;
  replace(context, Conversation, "findById", async () => ({
    participants: [new mongoose.Types.ObjectId()],
  }));
  replace(context, Message, "countDocuments", async () => {
    messagesQueried = true;
    return 0;
  });

  await assert.rejects(
    resolvers.messages(
      {
        conversationId: new mongoose.Types.ObjectId().toString(),
      },
      {
        isAuth: true,
        userId: new mongoose.Types.ObjectId().toString(),
      },
    ),
    /not authorized/,
  );
  assert.equal(messagesQueried, false);
});

test("messages returns paginated history for a conversation participant", async (context) => {
  const conversationId = new mongoose.Types.ObjectId();
  const participantId = new mongoose.Types.ObjectId();
  const messageId = new mongoose.Types.ObjectId();
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const message = {
    _id: messageId,
    _doc: { sender: { name: "Sender" }, content: "Hello" },
    conversation: conversationId,
    readAt: null,
    createdAt: createdAt,
    updatedAt: createdAt,
  };
  let filter;
  let skip;
  let limit;
  replace(context, Conversation, "findById", async () => ({
    participants: [participantId],
  }));
  replace(context, Message, "countDocuments", async (queryFilter) => {
    filter = queryFilter;
    return 21;
  });
  replace(context, Message, "find", (queryFilter) => {
    filter = queryFilter;
    const query = {
      sort: (sort) => {
        assert.deepEqual(sort, { createdAt: -1 });
        return query;
      },
      skip: (value) => {
        skip = value;
        return query;
      },
      limit: (value) => {
        limit = value;
        return query;
      },
      populate: async (field) => {
        assert.equal(field, "sender");
        return [message];
      },
    };
    return query;
  });

  const result = await resolvers.messages(
    { conversationId: conversationId.toString(), page: 2 },
    { isAuth: true, userId: participantId.toString() },
  );

  assert.deepEqual(filter, { conversation: conversationId.toString() });
  assert.equal(skip, 20);
  assert.equal(limit, 20);
  assert.equal(result.totalMessages, 21);
  assert.equal(result.messages[0]._id, messageId.toString());
  assert.equal(result.messages[0].conversation, conversationId.toString());
  assert.equal(result.messages[0].readAt, null);
  assert.equal(result.messages[0].createdAt, createdAt.toISOString());
});

test("notifications rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.notifications({}, { isAuth: false }),
    /not authenticated/,
  );
});

test("notifications returns only the current user's paginated notifications", async (context) => {
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  const notification = {
    _id: { toString: () => "notification-id" },
    _doc: { actor: { name: "Actor" }, type: "like" },
    readAt: null,
    createdAt: createdAt,
  };
  let filter;
  let skip;
  let limit;
  const populatedPaths = [];
  replace(context, Notification, "countDocuments", async (query) => {
    filter = query;
    return 25;
  });
  replace(context, Notification, "find", (queryFilter) => {
    filter = queryFilter;
    const query = {
      sort: (sort) => {
        assert.deepEqual(sort, { createdAt: -1 });
        return query;
      },
      skip: (value) => {
        skip = value;
        return query;
      },
      limit: (value) => {
        limit = value;
        return query;
      },
      populate: (path) => {
        populatedPaths.push(path);
        if (populatedPaths.length === 3) {
          return Promise.resolve([notification]);
        }
        return query;
      },
    };
    return query;
  });

  const result = await resolvers.notifications(
    { page: 2 },
    { isAuth: true, userId: "recipient-id" },
  );

  assert.deepEqual(filter, { recipient: "recipient-id" });
  assert.equal(skip, 20);
  assert.equal(limit, 20);
  assert.deepEqual(populatedPaths, [
    "actor",
    { path: "post", populate: { path: "creator" } },
    { path: "comment", populate: { path: "creator" } },
  ]);
  assert.equal(result.totalNotifications, 25);
  assert.equal(result.notifications[0]._id, "notification-id");
  assert.equal(result.notifications[0].readAt, null);
  assert.equal(result.notifications[0].createdAt, createdAt.toISOString());
});

test("markNotificationRead only marks the recipient's notification and is idempotent", async (context) => {
  let saveCount = 0;
  const notification = {
    readAt: null,
    save: async () => {
      saveCount++;
    },
  };
  replace(context, Notification, "findOne", async (filter) => {
    assert.deepEqual(filter, {
      _id: "notification-id",
      recipient: "recipient-id",
    });
    return notification;
  });

  assert.equal(
    await resolvers.markNotificationRead(
      { id: "notification-id" },
      { isAuth: true, userId: "recipient-id" },
    ),
    true,
  );
  assert.ok(notification.readAt instanceof Date);
  assert.equal(saveCount, 1);
  assert.equal(
    await resolvers.markNotificationRead(
      { id: "notification-id" },
      { isAuth: true, userId: "recipient-id" },
    ),
    true,
  );
  assert.equal(saveCount, 1);
});

test("markNotificationRead rejects notifications owned by another user", async (context) => {
  replace(context, Notification, "findOne", async () => null);

  await assert.rejects(
    resolvers.markNotificationRead(
      { id: "notification-id" },
      { isAuth: true, userId: "another-user" },
    ),
    /notification not found/,
  );
});

test("likePost rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.likePost({ postId: "post-id" }, { isAuth: false }),
    /not authenticated/,
  );
});

test("likePost returns the current state when a like already exists", async (context) => {
  let createdNotification = false;
  replace(context, Post, "findById", async () => ({ _id: "post-id" }));
  replace(context, Like, "create", async () => {
    const error = new Error("duplicate like");
    error.code = 11000;
    throw error;
  });
  replace(context, Like, "countDocuments", async () => 3);
  replace(context, Like, "exists", async () => ({ _id: "like-id" }));
  replace(context, Comment, "countDocuments", async () => 0);
  replace(context, Notification, "create", async () => {
    createdNotification = true;
  });

  const result = await resolvers.likePost(
    { postId: "post-id" },
    { isAuth: true, userId: "user-id" },
  );

  assert.deepEqual(result, { likeCount: 3, likedByMe: true });
  assert.equal(createdNotification, false);
});

test("likePost notifies the post owner but not when liking your own post", async (context) => {
  let postOwner = "owner-id";
  const createdNotifications = [];
  replace(context, Post, "findById", async () => ({
    creator: postOwner,
  }));
  replace(context, Like, "create", async () => ({}));
  replace(context, Like, "countDocuments", async () => 1);
  replace(context, Like, "exists", async () => true);
  replace(context, Comment, "countDocuments", async () => 0);
  replace(context, Notification, "create", async (notification) => {
    createdNotifications.push(notification);
  });

  await resolvers.likePost(
    { postId: "post-id" },
    { isAuth: true, userId: "actor-id" },
  );
  postOwner = "actor-id";
  await resolvers.likePost(
    { postId: "post-id" },
    { isAuth: true, userId: "actor-id" },
  );

  assert.deepEqual(createdNotifications, [{
    recipient: "owner-id",
    actor: "actor-id",
    type: "like",
    post: "post-id",
  }]);
});

test("unlikePost removes the current user's like", async (context) => {
  let removedLike = false;
  replace(context, Post, "findById", async () => ({ _id: "post-id" }));
  replace(context, Like, "findOneAndDelete", async (filter) => {
    removedLike = filter.user === "user-id" && filter.post === "post-id";
  });
  replace(context, Like, "countDocuments", async () => 2);
  replace(context, Like, "exists", async () => false);
  replace(context, Comment, "countDocuments", async () => 0);

  const result = await resolvers.unlikePost(
    { postId: "post-id" },
    { isAuth: true, userId: "user-id" },
  );

  assert.equal(removedLike, true);
  assert.deepEqual(result, { likeCount: 2, likedByMe: false });
});

test("createComment rejects empty content", async () => {
  await assert.rejects(
    resolvers.createComment(
      { postId: "post-id", content: "   " },
      { isAuth: true, userId: "user-id" },
    ),
    /comment is invalid/,
  );
});

test("createComment notifies the post owner but not when commenting on your own post", async (context) => {
  const postId = new mongoose.Types.ObjectId().toString();
  const actorId = new mongoose.Types.ObjectId().toString();
  let postOwner = "owner-id";
  const createdNotifications = [];
  const createdAt = new Date();
  replace(context, Post, "findById", async () => ({
    creator: postOwner,
  }));
  replace(context, User, "findById", async () => ({ _id: "actor-id" }));
  replace(context, Comment.prototype, "save", async function () {
    this.createdAt = createdAt;
    this.updatedAt = createdAt;
    return this;
  });
  replace(context, Comment.prototype, "populate", function () {
    return { execPopulate: async () => this };
  });
  replace(context, Notification, "create", async (notification) => {
    createdNotifications.push(notification);
  });

  await resolvers.createComment(
    { postId: postId, content: "A useful comment" },
    { isAuth: true, userId: actorId },
  );
  postOwner = actorId;
  await resolvers.createComment(
    { postId: postId, content: "Another useful comment" },
    { isAuth: true, userId: actorId },
  );

  assert.equal(createdNotifications.length, 1);
  assert.equal(createdNotifications[0].recipient.toString(), "owner-id");
  assert.equal(createdNotifications[0].actor.toString(), actorId);
  assert.equal(createdNotifications[0].type, "comment");
  assert.equal(createdNotifications[0].post.toString(), postId);
  assert.ok(createdNotifications[0].comment);
});

test("updateComment rejects edits by another user", async (context) => {
  replace(context, Comment, "findById", async () => ({
    creator: { toString: () => "another-user" },
  }));

  await assert.rejects(
    resolvers.updateComment(
      { id: "comment-id", content: "Updated comment" },
      { isAuth: true, userId: "user-id" },
    ),
    /not authorized/,
  );
});

test("followUser rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.followUser({ userId: "target-id" }, { isAuth: false }),
    /not authenticated/,
  );
});

test("followUser rejects following yourself", async () => {
  await assert.rejects(
    resolvers.followUser(
      { userId: "ABCDEF" },
      { isAuth: true, userId: "abcdef" },
    ),
    /cannot follow yourself/,
  );
});

test("followUser ignores an existing follow and returns follow counts", async (context) => {
  let createdNotification = false;
  replace(context, User, "findById", async () => ({ _id: "user-id" }));
  replace(context, Follow, "create", async () => {
    const error = new Error("duplicate follow");
    error.code = 11000;
    throw error;
  });
  replace(context, Notification, "create", async () => {
    createdNotification = true;
  });
  replace(context, Follow, "exists", async () => ({ _id: "follow-id" }));
  replace(context, Follow, "countDocuments", async (filter) =>
    filter.following ? 4 : 2,
  );

  const result = await resolvers.followUser(
    { userId: "target-id" },
    { isAuth: true, userId: "user-id" },
  );

  assert.equal(createdNotification, false);
  assert.deepEqual(result, {
    following: true,
    followersCount: 4,
    followingCount: 2,
  });
});

test("followUser notifies the followed user for a new follow", async (context) => {
  const createdNotifications = [];
  replace(context, User, "findById", async () => ({ _id: "user-id" }));
  replace(context, Follow, "create", async () => ({}));
  replace(context, Follow, "exists", async () => true);
  replace(context, Follow, "countDocuments", async () => 1);
  replace(context, Notification, "create", async (notification) => {
    createdNotifications.push(notification);
  });

  await resolvers.followUser(
    { userId: "target-id" },
    { isAuth: true, userId: "user-id" },
  );

  assert.deepEqual(createdNotifications, [{
    recipient: "target-id",
    actor: "user-id",
    type: "follow",
  }]);
});

test("following returns paginated followed users", async (context) => {
  const followedUser = { _id: "followed-user", name: "Followed user" };
  let populatedField;
  replace(context, User, "findById", async () => ({ _id: "user-id" }));
  replace(context, Follow, "countDocuments", async () => 1);
  replace(context, Follow, "find", (filter) => {
    assert.deepEqual(filter, { follower: "user-id" });
    const query = {
      sort: () => query,
      skip: () => query,
      limit: () => query,
      populate: async (field) => {
        populatedField = field;
        return [{ [field]: followedUser }];
      },
    };
    return query;
  });

  const result = await resolvers.following(
    { userId: "user-id", page: 1 },
    { isAuth: true },
  );

  assert.equal(populatedField, "following");
  assert.deepEqual(result, {
    users: [followedUser],
    totalUsers: 1,
  });
});

test("following-only feed returns posts from followed users", async (context) => {
  const postId = { toString: () => "post-id" };
  const creatorId = { toString: () => "creator-id" };
  const createdAt = new Date("2026-01-01T00:00:00.000Z");
  let postFilter;

  replace(context, Follow, "find", (filter) => ({
    select: async () => {
      if (filter.following && filter.following.$in) {
        return [{ following: creatorId }];
      }
      return [{ following: creatorId }];
    },
  }));
  replace(context, Post, "countDocuments", async (filter) => {
    postFilter = filter;
    return 1;
  });
  replace(context, Post, "find", (filter) => {
    postFilter = filter;
    const query = {
      sort: () => query,
      skip: () => query,
      limit: () => query,
      populate: async () => [
        {
          _id: postId,
          _doc: {},
          title: "Test post",
          createdAt: createdAt,
          updatedAt: createdAt,
          creator: { _id: creatorId },
        },
      ],
    };
    return query;
  });
  replace(context, Like, "aggregate", async () => []);
  replace(context, Like, "find", () => ({
    select: async () => [],
  }));
  replace(context, Comment, "aggregate", async () => []);

  const result = await resolvers.posts(
    { page: 1, followingOnly: true },
    { isAuth: true, userId: "user-id" },
  );

  assert.deepEqual(postFilter.creator.$in, [creatorId]);
  assert.equal(result.totalPosts, 1);
  assert.equal(result.posts[0].followingByMe, true);
});
