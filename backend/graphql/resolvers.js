const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const validator = require("validator");
const User = require("../models/user");
const jwt = require("jsonwebtoken");
const Post = require("../models/post");
const Like = require("../models/like");
const Comment = require("../models/comment");
const Follow = require("../models/follow");
const Notification = require("../models/notification");
const Conversation = require("../models/conversation");
const Message = require("../models/message");
const socket = require("../socket");

const emitConversationEvent = (req, conversationId, event, data) => {
  const io = req.app.get("io");
  io.to(socket.conversationRoom(conversationId)).emit(event, data);
};

const getConversationForParticipant = async (conversationId, userId) => {
  const conversation = await Conversation.findById(conversationId);
  if (!conversation) {
    const error = new Error("conversation not found");
    error.code = 404;
    throw error;
  }
  const isParticipant = conversation.participants.some(
    (participant) => participant.toString() === userId.toString(),
  );
  if (!isParticipant) {
    const error = new Error("not authorized");
    error.code = 403;
    throw error;
  }
  return conversation;
};

const getConversationParticipantKey = (firstUserId, secondUserId) =>
  [firstUserId.toString(), secondUserId.toString()].sort().join(":");

const serializeConversation = (conversation, unreadCount = 0) => ({
  ...conversation._doc,
  _id: conversation._id.toString(),
  unreadCount: unreadCount,
  createdAt: conversation.createdAt.toISOString(),
  updatedAt: conversation.updatedAt.toISOString(),
});

const validateMessage = (content) => {
  const trimmedContent = content.trim();
  if (
    validator.isEmpty(trimmedContent) ||
    !validator.isLength(trimmedContent, { min: 1, max: 5000 })
  ) {
    const error = new Error("message is invalid");
    error.code = 422;
    throw error;
  }
  return trimmedContent;
};

const getFollowData = async (follower, following) => {
  const [followingExists, followersCount, followingCount] = await Promise.all([
    Follow.exists({ follower: follower, following: following }),
    Follow.countDocuments({ following: following }),
    Follow.countDocuments({ follower: following }),
  ]);
  return {
    following: !!followingExists,
    followersCount: followersCount,
    followingCount: followingCount,
  };
};

const getUsersByFollow = async (page, filter, field) => {
  if (!page) {
    page = 1;
  }
  if (!Number.isInteger(page) || page < 1) {
    const error = new Error("page is invalid");
    error.code = 422;
    throw error;
  }

  const perPage = 20;
  const totalUsers = await Follow.countDocuments(filter);
  const follows = await Follow.find(filter)
    .sort({ createdAt: -1 })
    .skip((page - 1) * perPage)
    .limit(perPage)
    .populate(field);
  return {
    users: follows.map((follow) => follow[field]),
    totalUsers: totalUsers,
  };
};

const validateComment = (content) => {
  if (
    validator.isEmpty(content.trim()) ||
    !validator.isLength(content.trim(), { min: 1, max: 1000 })
  ) {
    const error = new Error("comment is invalid");
    error.code = 422;
    throw error;
  }
};

const getPostStats = async (postId, userId) => {
  const [likeCount, likedByMe, commentCount] = await Promise.all([
    Like.countDocuments({ post: postId }),
    Like.exists({ post: postId, user: userId }),
    Comment.countDocuments({ post: postId }),
  ]);
  return {
    likeCount: likeCount,
    likedByMe: !!likedByMe,
    commentCount: commentCount,
  };
};

module.exports = {
  createUser: async function ({ userInput }, req) {
    //const email = args.userInput.email;

    const errors = [];
    if (!validator.isEmail(userInput.email)) {
      errors.push({ message: "Email is invalid" });
    }

    if (
      validator.isEmpty(userInput.password) ||
      !validator.isLength(userInput.password, { min: 5 })
    ) {
      errors.push({ message: "password too short" });
    }

    if (errors.length > 0) {
      const error = new Error("Invalid input");
      error.data = errors;
      error.code = 422;
      throw error;
    }
    const existingUser = await User.findOne({ email: userInput.email });

    if (existingUser) {
      const error = new Error("User exists already!");
      throw error;
    }
    const hashedPw = await bcrypt.hash(userInput.password, 12);
    const user = new User({
      email: userInput.email,
      name: userInput.name,
      password: hashedPw,
    });

    const createdUser = await user.save();

    return { ...createdUser._doc, _id: createdUser._id.toString() };
  },
  updateProfile: async function ({ profileInput }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const name = profileInput.name.trim();
    const status = profileInput.status.trim();
    const avatarUrl = profileInput.avatarUrl.replace(/\\/g, "/");
    if (!validator.isLength(name, { min: 1, max: 50 })) {
      const error = new Error("name must be between 1 and 50 characters");
      error.code = 422;
      throw error;
    }
    if (!validator.isLength(status, { max: 160 })) {
      const error = new Error("status must be 160 characters or fewer");
      error.code = 422;
      throw error;
    }
    if (
      avatarUrl &&
      (!avatarUrl.startsWith("images/") || avatarUrl.split("/").includes(".."))
    ) {
      const error = new Error("avatar image path is invalid");
      error.code = 422;
      throw error;
    }

    const user = await User.findById(req.userId);
    if (!user) {
      const error = new Error("user not found");
      error.code = 404;
      throw error;
    }

    user.name = name;
    user.status = status;
    user.avatarUrl = avatarUrl;
    const updatedUser = await user.save();
    return { ...updatedUser._doc, _id: updatedUser._id.toString() };
  },
  login: async function ({ email, password }) {
    const user = await User.findOne({ email: email });

    if (!user) {
      const error = new Error("user not found");
      error.code = 401;
      throw error;
    }

    const isEqual = await bcrypt.compare(password, user.password);

    if (!isEqual) {
      const error = new Error("password is incorrect");
      error.code = 401;
      throw error;
    }

    const token = jwt.sign(
      {
        userId: user._id.toString(),
        email: user.email,
      },
      process.env.JWT_SECRET,
      { expiresIn: "1h" },
    );
    return { token: token, userId: user._id.toString() };
  },

  createPost: async function ({ postInput }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }
    const errors = [];
    if (
      validator.isEmpty(postInput.title) ||
      !validator.isLength(postInput.title, { min: 5 })
    ) {
      errors.push({ message: "title is invalid" });
    }

    if (
      validator.isEmpty(postInput.content) ||
      !validator.isLength(postInput.content, { min: 5 })
    ) {
      errors.push({ message: "content is invalid" });
    }

    if (errors.length > 0) {
      const error = new Error("Invalid input");
      error.data = errors;
      error.code = 422;
      throw error;
    }

    const user = await User.findById(req.userId);

    if (!user) {
      const error = new Error("Invalid user");
      error.code = 401;
      throw error;
    }

    const post = new Post({
      title: postInput.title,
      content: postInput.content,
      imageUrl: postInput.imageUrl,
      creator: user,
    });
    const createdPost = await post.save();

    user.posts.push(createdPost);

    await user.save();

    return {
      ...createdPost._doc,
      _id: createdPost._id.toString(),
      createdAt: createdPost.createdAt.toISOString(),
      updatedAt: createdPost.updatedAt.toISOString(),
    };
  },
  updatePost: async function ({ id, postInput }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const post = await Post.findById(id);
    if (!post) {
      const error = new Error("no post found");
      error.code = 404;
      throw error;
    }
    if (post.creator.toString() !== req.userId) {
      const error = new Error("not authorized");
      error.code = 403;
      throw error;
    }

    post.title = postInput.title;
    post.content = postInput.content;
    post.imageUrl = postInput.imageUrl;
    const updatedPost = await post.save();

    return {
      ...updatedPost._doc,
      _id: updatedPost._id.toString(),
      creator: await User.findById(updatedPost.creator),
      createdAt: updatedPost.createdAt.toISOString(),
      updatedAt: updatedPost.updatedAt.toISOString(),
    };
  },
  deletePost: async function ({ id }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const post = await Post.findById(id);
    if (!post) {
      const error = new Error("no post found");
      error.code = 404;
      throw error;
    }
    if (post.creator.toString() !== req.userId) {
      const error = new Error("not authorized");
      error.code = 403;
      throw error;
    }

    await Post.findByIdAndDelete(id);
    await User.findByIdAndUpdate(req.userId, { $pull: { posts: id } });
    await Like.deleteMany({ post: id });
    await Comment.deleteMany({ post: id });
    return true;
  },
  likePost: async function ({ postId }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const post = await Post.findById(postId);
    if (!post) {
      const error = new Error("no post found");
      error.code = 404;
      throw error;
    }

    let createdLike = false;
    try {
      await Like.create({ user: req.userId, post: postId });
      createdLike = true;
    } catch (err) {
      if (err.code !== 11000) {
        throw err;
      }
    }

    if (createdLike && post.creator.toString() !== req.userId.toString()) {
      await Notification.create({
        recipient: post.creator,
        actor: req.userId,
        type: "like",
        post: postId,
      });
    }

    const stats = await getPostStats(postId, req.userId);
    return {
      likeCount: stats.likeCount,
      likedByMe: stats.likedByMe,
    };
  },
  unlikePost: async function ({ postId }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const post = await Post.findById(postId);
    if (!post) {
      const error = new Error("no post found");
      error.code = 404;
      throw error;
    }

    await Like.findOneAndDelete({ user: req.userId, post: postId });
    const stats = await getPostStats(postId, req.userId);
    return {
      likeCount: stats.likeCount,
      likedByMe: stats.likedByMe,
    };
  },
  createComment: async function ({ postId, content }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }
    validateComment(content);

    const post = await Post.findById(postId);
    if (!post) {
      const error = new Error("no post found");
      error.code = 404;
      throw error;
    }
    const user = await User.findById(req.userId);
    if (!user) {
      const error = new Error("Invalid user");
      error.code = 401;
      throw error;
    }

    const comment = new Comment({
      post: postId,
      creator: req.userId,
      content: content.trim(),
    });
    await comment.save();
    if (post.creator.toString() !== req.userId.toString()) {
      await Notification.create({
        recipient: post.creator,
        actor: req.userId,
        type: "comment",
        post: postId,
        comment: comment._id,
      });
    }
    await comment.populate("creator").execPopulate();
    return {
      ...comment._doc,
      _id: comment._id.toString(),
      post: comment.post.toString(),
      createdAt: comment.createdAt.toISOString(),
      updatedAt: comment.updatedAt.toISOString(),
    };
  },
  updateComment: async function ({ id, content }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }
    validateComment(content);

    const comment = await Comment.findById(id);
    if (!comment) {
      const error = new Error("no comment found");
      error.code = 404;
      throw error;
    }
    if (comment.creator.toString() !== req.userId) {
      const error = new Error("not authorized");
      error.code = 403;
      throw error;
    }

    comment.content = content.trim();
    await comment.save();
    await comment.populate("creator").execPopulate();
    return {
      ...comment._doc,
      _id: comment._id.toString(),
      post: comment.post.toString(),
      createdAt: comment.createdAt.toISOString(),
      updatedAt: comment.updatedAt.toISOString(),
    };
  },
  deleteComment: async function ({ id }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const comment = await Comment.findById(id);
    if (!comment) {
      const error = new Error("no comment found");
      error.code = 404;
      throw error;
    }
    if (comment.creator.toString() !== req.userId) {
      const error = new Error("not authorized");
      error.code = 403;
      throw error;
    }

    await Comment.findByIdAndDelete(id);
    return true;
  },
  followUser: async function ({ userId }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }
    if (userId.toLowerCase() === req.userId.toLowerCase()) {
      const error = new Error("cannot follow yourself");
      error.code = 422;
      throw error;
    }

    const [user, targetUser] = await Promise.all([
      User.findById(req.userId),
      User.findById(userId),
    ]);
    if (!user || !targetUser) {
      const error = new Error("user not found");
      error.code = 404;
      throw error;
    }

    let createdFollow = false;
    try {
      await Follow.create({ follower: req.userId, following: userId });
      createdFollow = true;
    } catch (err) {
      if (err.code !== 11000) {
        throw err;
      }
    }

    if (createdFollow) {
      await Notification.create({
        recipient: userId,
        actor: req.userId,
        type: "follow",
      });
    }

    return getFollowData(req.userId, userId);
  },
  unfollowUser: async function ({ userId }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }
    if (userId.toLowerCase() === req.userId.toLowerCase()) {
      const error = new Error("cannot unfollow yourself");
      error.code = 422;
      throw error;
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      const error = new Error("user not found");
      error.code = 404;
      throw error;
    }

    await Follow.findOneAndDelete({ follower: req.userId, following: userId });
    return getFollowData(req.userId, userId);
  },
  sendMessage: async function ({ conversationId, content }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    await getConversationForParticipant(conversationId, req.userId);
    const message = await Message.create({
      conversation: conversationId,
      sender: req.userId,
      content: validateMessage(content),
    });
    await message.populate("sender").execPopulate();

    const messageData = {
      ...message._doc,
      _id: message._id.toString(),
      conversation: message.conversation.toString(),
      readAt: message.readAt ? message.readAt.toISOString() : null,
      createdAt: message.createdAt.toISOString(),
      updatedAt: message.updatedAt.toISOString(),
    };
    emitConversationEvent(req, conversationId, "newMessage", messageData);
    return messageData;
  },
  markMessageRead: async function ({ conversationId, messageId }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    await getConversationForParticipant(conversationId, req.userId);
    const message = await Message.findOne({
      _id: messageId,
      conversation: conversationId,
    });
    if (!message) {
      const error = new Error("message not found");
      error.code = 404;
      throw error;
    }
    if (message.sender.toString() === req.userId.toString()) {
      const error = new Error("cannot mark your own message as read");
      error.code = 403;
      throw error;
    }

    if (!message.readAt) {
      message.readAt = new Date();
      await message.save();
      emitConversationEvent(req, conversationId, "messageRead", {
        conversationId: conversationId,
        messageId: messageId,
        readerId: req.userId,
        readAt: message.readAt.toISOString(),
      });
    }
    return true;
  },
  markNotificationRead: async function ({ id }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const notification = await Notification.findOne({
      _id: id,
      recipient: req.userId,
    });
    if (!notification) {
      const error = new Error("notification not found");
      error.code = 404;
      throw error;
    }

    if (!notification.readAt) {
      notification.readAt = new Date();
      await notification.save();
    }
    return true;
  },
  createConversation: async function ({ userId }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }
    if (userId.toString().toLowerCase() === req.userId.toString().toLowerCase()) {
      const error = new Error("cannot create a conversation with yourself");
      error.code = 422;
      throw error;
    }

    const targetUser = await User.findById(userId);
    if (!targetUser) {
      const error = new Error("user not found");
      error.code = 404;
      throw error;
    }

    const participantKey = getConversationParticipantKey(req.userId, userId);
    let conversation = await Conversation.findOne({
      participants: { $all: [req.userId, userId], $size: 2 },
    });

    if (!conversation) {
      try {
        conversation = await Conversation.create({
          participantKey: participantKey,
          participants: [req.userId, userId],
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
        conversation = await Conversation.findOne({
          participantKey: participantKey,
        });
        if (!conversation) {
          throw error;
        }
      }
    }

    await conversation.populate("participants").execPopulate();
    return serializeConversation(conversation);
  },
  conversations: async function ({ page }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }
    if (!page) {
      page = 1;
    }
    if (!Number.isInteger(page) || page < 1) {
      const error = new Error("page is invalid");
      error.code = 422;
      throw error;
    }

    const perPage = 20;
    const filter = { participants: req.userId };
    const totalConversations = await Conversation.countDocuments(filter);
    const conversations = await Conversation.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage)
      .populate("participants");
    const unreadCounts = await Message.aggregate([
      {
        $match: {
          conversation: { $in: conversations.map((item) => item._id) },
          sender: { $ne: new mongoose.Types.ObjectId(req.userId) },
          readAt: null,
        },
      },
      { $group: { _id: "$conversation", count: { $sum: 1 } } },
    ]);
    const unreadCountByConversation = new Map(
      unreadCounts.map((item) => [item._id.toString(), item.count]),
    );

    return {
      conversations: conversations.map((conversation) =>
        serializeConversation(
          conversation,
          unreadCountByConversation.get(conversation._id.toString()) || 0,
        ),
      ),
      totalConversations: totalConversations,
    };
  },
  comments: async function ({ postId, page }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const post = await Post.findById(postId);
    if (!post) {
      const error = new Error("no post found");
      error.code = 404;
      throw error;
    }
    if (!page) {
      page = 1;
    }
    if (!Number.isInteger(page) || page < 1) {
      const error = new Error("page is invalid");
      error.code = 422;
      throw error;
    }

    const perPage = 10;
    const totalComments = await Comment.countDocuments({ post: postId });
    const comments = await Comment.find({ post: postId })
      .sort({ createdAt: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage)
      .populate("creator");

    return {
      comments: comments.map((comment) => ({
        ...comment._doc,
        _id: comment._id.toString(),
        post: comment.post.toString(),
        createdAt: comment.createdAt.toISOString(),
        updatedAt: comment.updatedAt.toISOString(),
      })),
      totalComments: totalComments,
    };
  },
  notifications: async function ({ page }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }
    if (!page) {
      page = 1;
    }
    if (!Number.isInteger(page) || page < 1) {
      const error = new Error("page is invalid");
      error.code = 422;
      throw error;
    }

    const perPage = 20;
    const filter = { recipient: req.userId };
    const totalNotifications = await Notification.countDocuments(filter);
    const notifications = await Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage)
      .populate("actor")
      .populate({ path: "post", populate: { path: "creator" } })
      .populate({ path: "comment", populate: { path: "creator" } });

    return {
      notifications: notifications.map((notification) => ({
        ...notification._doc,
        _id: notification._id.toString(),
        readAt: notification.readAt
          ? notification.readAt.toISOString()
          : null,
        createdAt: notification.createdAt.toISOString(),
      })),
      totalNotifications: totalNotifications,
    };
  },
  messages: async function ({ conversationId, page }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    await getConversationForParticipant(conversationId, req.userId);

    if (!page) {
      page = 1;
    }
    if (!Number.isInteger(page) || page < 1) {
      const error = new Error("page is invalid");
      error.code = 422;
      throw error;
    }

    const perPage = 20;
    const filter = { conversation: conversationId };
    const totalMessages = await Message.countDocuments(filter);
    const messages = await Message.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * perPage)
      .limit(perPage)
      .populate("sender");

    return {
      messages: messages.map((message) => ({
        ...message._doc,
        _id: message._id.toString(),
        conversation: message.conversation.toString(),
        readAt: message.readAt ? message.readAt.toISOString() : null,
        createdAt: message.createdAt.toISOString(),
        updatedAt: message.updatedAt.toISOString(),
      })),
      totalMessages: totalMessages,
    };
  },

  profile: async function ({ userId, page }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      const error = new Error("user id is invalid");
      error.code = 422;
      throw error;
    }
    if (!page) {
      page = 1;
    }
    if (!Number.isInteger(page) || page < 1) {
      const error = new Error("page is invalid");
      error.code = 422;
      throw error;
    }

    const user = await User.findById(userId);
    if (!user) {
      const error = new Error("user not found");
      error.code = 404;
      throw error;
    }

    const perPage = 10;
    const postFilter = { creator: userId };
    const [totalPosts, posts, followersCount, followingCount] = await Promise.all([
      Post.countDocuments(postFilter),
      Post.find(postFilter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * perPage)
        .limit(perPage)
        .populate("creator"),
      Follow.countDocuments({ following: userId }),
      Follow.countDocuments({ follower: userId }),
    ]);

    return {
      user: { ...user._doc, _id: user._id.toString() },
      posts: posts.map((post) => ({
        ...post._doc,
        _id: post._id.toString(),
        createdAt: post.createdAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
      })),
      totalPosts: totalPosts,
      followersCount: followersCount,
      followingCount: followingCount,
    };
  },

  searchUsers: async function ({ search, page }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const searchTerm = search.trim();
    if (!searchTerm || searchTerm.length > 100) {
      const error = new Error("search term is invalid");
      error.code = 422;
      throw error;
    }
    if (!page) {
      page = 1;
    }
    if (!Number.isInteger(page) || page < 1) {
      const error = new Error("page is invalid");
      error.code = 422;
      throw error;
    }

    const escapedSearchTerm = searchTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const expression = new RegExp(escapedSearchTerm, "i");
    const filter = {
      $or: [{ name: expression }, { email: expression }],
    };
    const perPage = 20;
    const [totalUsers, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .select("name email")
        .sort({ name: 1, _id: 1 })
        .skip((page - 1) * perPage)
        .limit(perPage),
    ]);

    return {
      users: users.map((user) => ({
        ...user._doc,
        _id: user._id.toString(),
      })),
      totalUsers: totalUsers,
    };
  },

  posts: async function ({page, followingOnly}, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    if (!page) {
      page = 1;
    }
    if (!Number.isInteger(page) || page < 1) {
      const error = new Error("page is invalid");
      error.code = 422;
      throw error;
    }

    const perPage = 2;

    const postFilter = {};
    if (followingOnly) {
      const follows = await Follow.find({ follower: req.userId }).select(
        "following",
      );
      postFilter.creator = {
        $in: follows.map((follow) => follow.following),
      };
    }

    const totalPosts = await Post.countDocuments(postFilter);
    const posts = await Post.find(postFilter)
      .sort({createdAt: -1})
      .skip((page-1) * perPage)
      .limit(perPage)
      .populate("creator");
    const postIds = posts.map((post) => post._id);
    const creatorIds = posts.map((post) => post.creator._id);
    const [likeCounts, likedPosts, commentCounts, followedUsers] = await Promise.all([
      Like.aggregate([
        { $match: { post: { $in: postIds } } },
        { $group: { _id: "$post", count: { $sum: 1 } } },
      ]),
      Like.find({ post: { $in: postIds }, user: req.userId }).select("post"),
      Comment.aggregate([
        { $match: { post: { $in: postIds } } },
        { $group: { _id: "$post", count: { $sum: 1 } } },
      ]),
      Follow.find({
        follower: req.userId,
        following: { $in: creatorIds },
      }).select("following"),
    ]);
    const followedUserIds = new Set(
      followedUsers.map((follow) => follow.following.toString()),
    );
    const likeCountsByPost = new Map(
      likeCounts.map((like) => [like._id.toString(), like.count]),
    );
    const likedPostIds = new Set(
      likedPosts.map((like) => like.post.toString()),
    );
    const commentCountsByPost = new Map(
      commentCounts.map((comment) => [
        comment._id.toString(),
        comment.count,
      ]),
    );

    return {
      posts: posts.map((p) => {
        return {
          ...p._doc,
          _id: p._id.toString(),
          createdAt: p.createdAt.toISOString(),
          updatedAt: p.updatedAt.toISOString(),
          likeCount: likeCountsByPost.get(p._id.toString()) || 0,
          likedByMe: likedPostIds.has(p._id.toString()),
          commentCount: commentCountsByPost.get(p._id.toString()) || 0,
          followingByMe: followedUserIds.has(p.creator._id.toString()),
        };
      }),
      totalPosts: totalPosts,
    };
  },
  followers: async function ({ userId, page }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const user = await User.findById(userId);
    if (!user) {
      const error = new Error("user not found");
      error.code = 404;
      throw error;
    }

    return getUsersByFollow(page, { following: userId }, "follower");
  },
  following: async function ({ userId, page }, req) {
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const user = await User.findById(userId);
    if (!user) {
      const error = new Error("user not found");
      error.code = 404;
      throw error;
    }

    return getUsersByFollow(page, { follower: userId }, "following");
  },
  post: async function({id}, req){
    if (!req.isAuth) {
      const error = new Error("not authenticated");
      error.code = 401;
      throw error;
    }

    const post = await Post.findById(id).populate('creator');

    if(!post){
        const error = new Error('no post found');
        error.code = 404;
        throw error;
    }
    return {
        ...post._doc,
        _id: post._id.toString(),
        createdAt: post.createdAt.toISOString(),
        updatedAt: post.updatedAt.toISOString(),
        ...await getPostStats(post._id, req.userId),
        followingByMe: !!(await Follow.exists({
          follower: req.userId,
          following: post.creator._id,
        }))
    }
    
  }
};
