const assert = require("node:assert/strict");
const { test } = require("node:test");
const { validateSchema } = require("graphql");

const Comment = require("../models/comment");
const Like = require("../models/like");
const Post = require("../models/post");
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
