const {buildSchema} = require('graphql')

//! means its req

module.exports = buildSchema(`
    type Post{
        _id: String!
        title: String!
        content: String!
        imageUrl: String!
        creator: User!
        createdAt: String!
        updatedAt: String!
        likeCount: Int
        likedByMe: Boolean
        commentCount: Int
        followingByMe: Boolean
    }

    type Comment {
        _id: ID!
        post: ID!
        creator: User!
        content: String!
        createdAt: String!
        updatedAt: String!
    }

    type LikeData {
        likeCount: Int!
        likedByMe: Boolean!
    }

    type CommentData {
        comments: [Comment!]!
        totalComments: Int!
    }

    type FollowData {
        following: Boolean!
        followersCount: Int!
        followingCount: Int!
    }

    type Notification {
        _id: ID!
        actor: User!
        type: String!
        post: Post
        comment: Comment
        readAt: String
        createdAt: String!
    }

    type NotificationData {
        notifications: [Notification!]!
        totalNotifications: Int!
    }

    type Message {
        _id: ID!
        conversation: ID!
        sender: User!
        content: String!
        readAt: String
        createdAt: String!
        updatedAt: String!
    }

    type MessageData {
        messages: [Message!]!
        totalMessages: Int!
    }

    type Conversation {
        _id: ID!
        participants: [User!]!
        unreadCount: Int!
        createdAt: String!
        updatedAt: String!
    }

    type ConversationData {
        conversations: [Conversation!]!
        totalConversations: Int!
    }

    type UserData {
        users: [User!]!
        totalUsers: Int!
    }

    type User{
        _id: ID!
        name: String!
        email: String!
        status: String!
        avatarUrl: String
        posts: [Post!]!
    }

    type AuthData {
        token: String!
        userId: String!
    }

    type PostData{
        posts: [Post!]!
        totalPosts: Int!
    }

    type ProfileData {
        user: User!
        posts: [Post!]!
        totalPosts: Int!
        followersCount: Int!
        followingCount: Int!
    }

    input UserInputData{
        email: String!
        name: String!
        password: String!
    }

    input PostInputData{
        title: String!
        content: String!
        imageUrl: String!
    }

    input ProfileInputData {
        name: String!
        status: String!
        avatarUrl: String!
    }

    type RootMutation{
        createUser(userInput: UserInputData) : User!
        updateProfile(profileInput: ProfileInputData!) : User!
        createPost(postInput: PostInputData) : Post!
        updatePost(id: ID!, postInput: PostInputData) : Post!
        deletePost(id: ID!) : Boolean!
        likePost(postId: ID!) : LikeData!
        unlikePost(postId: ID!) : LikeData!
        createComment(postId: ID!, content: String!) : Comment!
        updateComment(id: ID!, content: String!) : Comment!
        deleteComment(id: ID!) : Boolean!
        followUser(userId: ID!) : FollowData!
        unfollowUser(userId: ID!) : FollowData!
        markNotificationRead(id: ID!) : Boolean!
        createConversation(userId: ID!) : Conversation!
        sendMessage(conversationId: ID!, content: String!) : Message!
        markMessageRead(conversationId: ID!, messageId: ID!) : Boolean!
    }

    type RootQuery{    
        login(email: String!, password: String!): AuthData!
        posts(page: Int, followingOnly: Boolean): PostData!
        post(id: ID!): Post!
        comments(postId: ID!, page: Int): CommentData!
        followers(userId: ID!, page: Int): UserData!
        following(userId: ID!, page: Int): UserData!
        notifications(page: Int): NotificationData!
        conversations(page: Int): ConversationData!
        profile(userId: ID!, page: Int): ProfileData!
        searchUsers(search: String!, page: Int): UserData!
        messages(conversationId: ID!, page: Int): MessageData!
    }

    schema {
        query: RootQuery
        mutation: RootMutation
    }
`);