# Social Media App

A full-stack social media application built with React, Express, GraphQL, and MongoDB. Users can publish image-backed posts, interact with posts, follow other users, and browse a personalized feed.

## Features

- Account signup and login with password hashing and JWT authentication.
- Create, edit, and delete posts with uploaded images.
- Browse a paginated, newest-first feed or filter it to followed users.
- Like and unlike posts.
- Create, edit, and delete comments.
- Follow and unfollow users; view paginated follower and following lists.
- View and update a user's status.
- Protected post and social operations.

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React 16, React Router 4, Create React App |
| Backend | Node.js, Express 4 |
| API | GraphQL 15, `express-graphql`; REST endpoints for status and image upload |
| Database | MongoDB, Mongoose 5 |
| Authentication | JSON Web Tokens (`jsonwebtoken`), `bcryptjs` |
| Real-time | Socket.IO 2 |
| File uploads | Multer |
| Configuration | `dotenv` |
| Tests | Node.js test runner (`node --test`) |

## Architecture

```mermaid
flowchart LR
    Browser["Browser<br/>React application"]

    subgraph Server["Express backend"]
        Middleware["CORS and JWT middleware"]
        GraphQL["GraphQL endpoint<br/>/graphql"]
        Socket["Socket.IO<br/>authenticated message events"]
        REST["REST routes<br/>status and image upload"]
        Static["Static image service<br/>/images"]
        Resolvers["GraphQL resolvers"]
        Models["Mongoose models"]
    end

    MongoDB[("MongoDB")]

    Browser -->|"GraphQL requests"| Middleware
    Browser <-->|"Socket.IO events"| Socket
    Browser -->|"REST requests"| Middleware
    Browser -->|"Image requests"| Static
    Middleware --> GraphQL
    Middleware --> REST
    GraphQL --> Resolvers
    Resolvers --> Models
    REST --> Models
    Models --> MongoDB
    REST -->|"Multer stores uploaded files"| Static
```

## Requirements

- Node.js and npm.
- MongoDB, either running locally or available through MongoDB Atlas.

## Getting started

### 1. Configure the backend

From the repository root, install the backend dependencies and create a local environment file:

```powershell
cd backend
npm install
Copy-Item .env.example .env
```

Edit `backend/.env` and set your MongoDB connection string and a private JWT secret:

```dotenv
MONGO_URI=mongodb://127.0.0.1:27017/messages
JWT_SECRET=replace-this-with-a-long-random-secret
PORT=8081
```

Use your Atlas URI for `MONGO_URI` if you are using a hosted database. Keep `.env` private; it is excluded from Git.

Start the backend:

```powershell
npm start
```

The API listens on port `8081` by default. Change `PORT` if needed and keep the frontend API URLs in sync.

### 2. Start the frontend

Open another terminal at the repository root:

```powershell
cd frontend
npm install
npm start
```

Create React App opens the frontend at `http://localhost:3000`.

## API overview

### GraphQL

GraphQL is available at `http://localhost:8081/graphql`. GraphiQL is enabled for development.

Queries:

- `login(email, password)`
- `posts(page, followingOnly)`
- `post(id)`
- `comments(postId, page)`
- `followers(userId, page)`
- `following(userId, page)`
- `conversations(page)`
- `messages(conversationId, page)`

Mutations:

- `createUser`, `createPost`, `updatePost`, `deletePost`
- `likePost`, `unlikePost`
- `createComment`, `updateComment`, `deleteComment`
- `followUser`, `unfollowUser`
- `createConversation`, `sendMessage`, `markMessageRead`

Protected operations require an `Authorization: Bearer <token>` header.
Use `conversations(page)` to list the authenticated user's direct conversations,
or `createConversation(userId)` to create or retrieve the direct conversation
with another user. Conversation lists are paginated newest-first.

### Socket.IO

The Socket.IO server shares the backend port. Clients connect with their JWT as the `token` query parameter; the server verifies the token before accepting the connection. To receive events for a conversation, emit `joinConversation` with its ID. The server checks conversation membership before joining the room. Emit `leaveConversation` with the conversation ID when switching threads or disconnecting from a conversation.

- `newMessage` is emitted to conversation members after a message is saved.
- `messageRead` is emitted after the read state is saved.
- Emit `typing` and `stopTyping` with a conversation ID to notify the other participant; the server verifies conversation membership.
- `conversations(page)` includes each conversation's unread message count for the authenticated user.

Use HTTPS/WSS in deployed environments to protect the connection and token.

### REST and static files

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/auth/status` | Read the authenticated user's status |
| `PATCH` | `/auth/status` | Update the authenticated user's status |
| `PUT` | `/post-image` | Upload a post image |
| `GET` | `/images/<filename>` | Serve an uploaded image |

Status and upload routes require a bearer token. Image uploads accept PNG, JPG, and JPEG files.

## Development checks

Run backend tests:

```powershell
cd backend
npm test
```

Build the frontend:

```powershell
cd frontend
npm run build
```

## Project layout

```text
backend/
  controllers/     REST controllers
  graphql/         GraphQL schema and resolvers
  middleware/      JWT authentication middleware
  models/          Mongoose models
  test/            Backend tests
frontend/
  src/components/  Reusable interface components
  src/pages/       Authentication and feed pages
  src/App.js       Authentication state and application routes
```

## Notes

- Frontend API URLs currently target `http://localhost:8081`; update them when deploying the backend elsewhere.
- CORS is currently configured permissively for development. Restrict allowed origins before exposing the app publicly.
- Socket.IO dependencies are present, but real-time features are not currently wired into the application.
