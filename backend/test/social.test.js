const assert = require("node:assert/strict");
const { test } = require("node:test");
const { validateSchema } = require("graphql");
const mongoose = require("mongoose");

const Comment = require("../models/comment");
const Follow = require("../models/follow");
const Like = require("../models/like");
const Notification = require("../models/notification");
const Post = require("../models/post");
const User = require("../models/user");
const schema = require("../graphql/schema");
const resolvers = require("../graphql/resolvers");

const replace = (context, target, property, value) => {
  const original = target[property];
  target[property] = value;
  context.after(() => {
    target[property] = original;
  });
};

test("social GraphQL schema is valid", () => {
  assert.deepEqual(validateSchema(schema), []);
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

test("likePost rejects unauthenticated requests", async () => {
  await assert.rejects(
    resolvers.likePost({ postId: "post-id" }, { isAuth: false }),
    /not authenticated/,
  );
});

test("likePost returns the current state when a like already exists", async (context) => {
  replace(context, Post, "findById", async () => ({ _id: "post-id" }));
  replace(context, Like, "create", async () => {
    const error = new Error("duplicate like");
    error.code = 11000;
    throw error;
  });
  replace(context, Like, "countDocuments", async () => 3);
  replace(context, Like, "exists", async () => ({ _id: "like-id" }));
  replace(context, Comment, "countDocuments", async () => 0);

  const result = await resolvers.likePost(
    { postId: "post-id" },
    { isAuth: true, userId: "user-id" },
  );

  assert.deepEqual(result, { likeCount: 3, likedByMe: true });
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
  let createdFollow = false;
  replace(context, User, "findById", async () => ({ _id: "user-id" }));
  replace(context, Follow, "create", async () => {
    createdFollow = true;
    const error = new Error("duplicate follow");
    error.code = 11000;
    throw error;
  });
  replace(context, Follow, "exists", async () => ({ _id: "follow-id" }));
  replace(context, Follow, "countDocuments", async (filter) =>
    filter.following ? 4 : 2,
  );

  const result = await resolvers.followUser(
    { userId: "target-id" },
    { isAuth: true, userId: "user-id" },
  );

  assert.equal(createdFollow, true);
  assert.deepEqual(result, {
    following: true,
    followersCount: 4,
    followingCount: 2,
  });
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
