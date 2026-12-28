import React, { Component } from "react";

import Button from "../../components/Button/Button";
import ErrorHandler from "../../components/ErrorHandler/ErrorHandler";
import { getSocket } from "../../util/socket";
import "./Messages.css";

class Messages extends Component {
  state = {
    conversations: [],
    totalConversations: 0,
    conversationsLoading: true,
    activeConversationId: null,
    messages: [],
    totalMessages: 0,
    messagesPage: 1,
    messagesLoading: false,
    messageInput: "",
    sending: false,
    contacts: [],
    contactsLoading: false,
    showContacts: false,
    error: null,
  };

  messagesEndRef = React.createRef();
  socket = null;

  componentDidMount() {
    this.attachSocket();
    this.loadConversations();
  }

  componentWillUnmount() {
    if (this.socket) {
      this.socket.off("connect", this.handleSocketConnect);
      this.socket.off("newMessage", this.handleNewMessage);
      this.socket.off("messageRead", this.handleMessageRead);
      if (this.state.activeConversationId) {
        this.socket.emit("leaveConversation", this.state.activeConversationId);
      }
      this.socket = null;
    }
  }

  componentDidUpdate(previousProps, previousState) {
    if (
      previousState.activeConversationId !== this.state.activeConversationId ||
      previousState.messages !== this.state.messages
    ) {
      if (this.messagesEndRef.current) {
        this.messagesEndRef.current.scrollIntoView({ behavior: "smooth" });
      }
    }
  }

  request = (query, variables) =>
    fetch("http://localhost:8081/graphql", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + this.props.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: query, variables: variables }),
    }).then((response) => response.json());

  checkErrors = (response, fallback) => {
    if (response.errors) {
      throw new Error(response.errors[0].message || fallback);
    }
  };

  attachSocket = () => {
    this.socket = getSocket();
    if (!this.socket) {
      return;
    }
    this.socket.on("connect", this.handleSocketConnect);
    this.socket.on("newMessage", this.handleNewMessage);
    this.socket.on("messageRead", this.handleMessageRead);
    if (this.socket.connected) {
      this.joinActiveConversation();
    }
  };

  handleSocketConnect = () => {
    this.joinActiveConversation();
  };

  joinActiveConversation = () => {
    if (!this.socket || !this.state.activeConversationId) {
      return;
    }
    this.socket.emit(
      "joinConversation",
      this.state.activeConversationId,
      (error) => {
        if (error) {
          this.setState({ error: new Error(error.message) });
        }
      },
    );
  };

  handleNewMessage = (message) => {
    if (
      !message ||
      message.conversation !== this.state.activeConversationId
    ) {
      return;
    }
    this.setState((previousState) => {
      if (previousState.messages.some((item) => item._id === message._id)) {
        return null;
      }
      return {
        messages: [message, ...previousState.messages],
        totalMessages: previousState.totalMessages + 1,
      };
    });
    if (message.sender._id !== this.props.userId) {
      this.markMessageRead(message);
    }
  };

  handleMessageRead = (event) => {
    if (
      !event ||
      event.conversationId !== this.state.activeConversationId
    ) {
      return;
    }
    this.setState((previousState) => ({
      messages: previousState.messages.map((message) =>
        message._id === event.messageId
          ? { ...message, readAt: event.readAt }
          : message,
      ),
    }));
  };

  markMessageRead = (message) => {
    this.request(
      `
        mutation MarkMessageRead($conversationId: ID!, $messageId: ID!) {
          markMessageRead(
            conversationId: $conversationId,
            messageId: $messageId
          )
        }
      `,
      {
        conversationId: message.conversation,
        messageId: message._id,
      },
    )
      .then((response) =>
        this.checkErrors(response, "Marking message read failed."),
      )
      .catch((error) => this.setState({ error: error }));
  };

  loadConversations = () => {
    this.request(
      `
        query Conversations($page: Int) {
          conversations(page: $page) {
            conversations {
              _id
              participants {
                _id
                name
              }
              createdAt
              updatedAt
            }
            totalConversations
          }
        }
      `,
      { page: 1 },
    )
      .then((response) => {
        this.checkErrors(response, "Loading conversations failed.");
        const data = response.data.conversations;
        this.setState(
          {
            conversations: data.conversations,
            totalConversations: data.totalConversations,
            conversationsLoading: false,
          },
          () => {
            if (data.conversations.length > 0) {
              this.selectConversation(data.conversations[0]);
            }
          },
        );
      })
      .catch((error) => {
        this.setState({ conversationsLoading: false, error: error });
      });
  };

  loadMessages = (conversationId, page, append) => {
    this.setState({ messagesLoading: true });
    this.request(
      `
        query Messages($conversationId: ID!, $page: Int) {
          messages(conversationId: $conversationId, page: $page) {
            messages {
              _id
              content
              readAt
              createdAt
              sender {
                _id
                name
              }
            }
            totalMessages
          }
        }
      `,
      { conversationId: conversationId, page: page },
    )
      .then((response) => {
        this.checkErrors(response, "Loading messages failed.");
        if (this.state.activeConversationId !== conversationId) {
          return;
        }
        const data = response.data.messages;
        this.setState((previousState) => ({
          messages: append
            ? [...previousState.messages, ...data.messages]
            : data.messages,
          totalMessages: data.totalMessages,
          messagesPage: page,
          messagesLoading: false,
        }));
      })
      .catch((error) => {
        this.setState({ messagesLoading: false, error: error });
      });
  };

  selectConversation = (conversation) => {
    if (
      this.socket &&
      this.state.activeConversationId &&
      this.state.activeConversationId !== conversation._id
    ) {
      this.socket.emit("leaveConversation", this.state.activeConversationId);
    }
    this.setState(
      {
        activeConversationId: conversation._id,
        messages: [],
        totalMessages: 0,
        messagesPage: 1,
      },
      () => {
        this.joinActiveConversation();
        this.loadMessages(conversation._id, 1, false);
      },
    );
  };

  loadEarlierMessages = () => {
    this.loadMessages(
      this.state.activeConversationId,
      this.state.messagesPage + 1,
      true,
    );
  };

  toggleContacts = () => {
    if (this.state.showContacts) {
      this.setState({ showContacts: false });
      return;
    }
    this.setState({ showContacts: true, contactsLoading: true });
    this.request(
      `
        query Following($userId: ID!, $page: Int) {
          following(userId: $userId, page: $page) {
            users {
              _id
              name
            }
          }
        }
      `,
      { userId: this.props.userId, page: 1 },
    )
      .then((response) => {
        this.checkErrors(response, "Loading contacts failed.");
        this.setState({
          contacts: response.data.following.users,
          contactsLoading: false,
        });
      })
      .catch((error) => {
        this.setState({
          contactsLoading: false,
          error: error,
        });
      });
  };

  startConversation = (user) => {
    this.request(
      `
        mutation CreateConversation($userId: ID!) {
          createConversation(userId: $userId) {
            _id
            participants {
              _id
              name
            }
            createdAt
            updatedAt
          }
        }
      `,
      { userId: user._id },
    )
      .then((response) => {
        this.checkErrors(response, "Creating conversation failed.");
        const conversation = response.data.createConversation;
        this.setState((previousState) => ({
          conversations: previousState.conversations.some(
            (item) => item._id === conversation._id,
          )
            ? previousState.conversations
            : [conversation, ...previousState.conversations],
          totalConversations: previousState.conversations.some(
            (item) => item._id === conversation._id,
          )
            ? previousState.totalConversations
            : previousState.totalConversations + 1,
          showContacts: false,
        }));
        this.selectConversation(conversation);
      })
      .catch((error) => this.setState({ error: error }));
  };

  messageInputChangeHandler = (event) => {
    this.setState({ messageInput: event.target.value });
  };

  sendMessageHandler = (event) => {
    event.preventDefault();
    const content = this.state.messageInput.trim();
    if (!content || this.state.sending || !this.state.activeConversationId) {
      return;
    }

    this.setState({ sending: true });
    this.request(
      `
        mutation SendMessage($conversationId: ID!, $content: String!) {
          sendMessage(conversationId: $conversationId, content: $content) {
            _id
            content
            readAt
            createdAt
            sender {
              _id
              name
            }
          }
        }
      `,
      {
        conversationId: this.state.activeConversationId,
        content: content,
      },
    )
      .then((response) => {
        this.checkErrors(response, "Sending message failed.");
        this.setState((previousState) => {
          const message = response.data.sendMessage;
          const alreadyReceived = previousState.messages.some(
            (item) => item._id === message._id,
          );
          return {
            messages: alreadyReceived
              ? previousState.messages
              : [message, ...previousState.messages],
            totalMessages: alreadyReceived
              ? previousState.totalMessages
              : previousState.totalMessages + 1,
            messageInput: "",
            sending: false,
          };
        });
      })
      .catch((error) => this.setState({ sending: false, error: error }));
  };

  errorHandler = () => {
    this.setState({ error: null });
  };

  getOtherParticipant = (conversation) =>
    conversation.participants.find(
      (participant) => participant._id !== this.props.userId,
    );

  render() {
    const activeConversation = this.state.conversations.find(
      (conversation) =>
        conversation._id === this.state.activeConversationId,
    );
    const activeParticipant = activeConversation
      ? this.getOtherParticipant(activeConversation)
      : null;

    return (
      <section className="messages">
        <ErrorHandler error={this.state.error} onHandle={this.errorHandler} />
        <aside className="messages__sidebar">
          <header className="messages__sidebar-header">
            <h1>Messages</h1>
            <Button mode="flat" onClick={this.toggleContacts}>
              {this.state.showContacts ? "Conversations" : "New message"}
            </Button>
          </header>
          {this.state.showContacts ? (
            <div className="messages__list" aria-label="People you follow">
              {this.state.contactsLoading && <p>Loading people...</p>}
              {!this.state.contactsLoading &&
                this.state.contacts.length === 0 && (
                  <p className="messages__empty">
                    Follow someone to start a conversation.
                  </p>
                )}
              {this.state.contacts.map((contact) => (
                <button
                  className="messages__contact"
                  key={contact._id}
                  onClick={this.startConversation.bind(this, contact)}
                  type="button"
                >
                  {contact.name}
                </button>
              ))}
            </div>
          ) : (
            <div className="messages__list" aria-label="Conversations">
              {this.state.conversationsLoading && <p>Loading conversations...</p>}
              {!this.state.conversationsLoading &&
                this.state.conversations.length === 0 && (
                  <p className="messages__empty">
                    No conversations yet. Start one with someone you follow.
                  </p>
                )}
              {this.state.conversations.map((conversation) => {
                const participant = this.getOtherParticipant(conversation);
                return (
                  <button
                    className={[
                      "messages__conversation",
                      conversation._id === this.state.activeConversationId
                        ? "messages__conversation--active"
                        : "",
                    ].join(" ")}
                    key={conversation._id}
                    onClick={this.selectConversation.bind(this, conversation)}
                    type="button"
                  >
                    {participant ? participant.name : "Unknown user"}
                  </button>
                );
              })}
              {this.state.totalConversations > this.state.conversations.length && (
                <p className="messages__empty">
                  Showing the most recent conversations.
                </p>
              )}
            </div>
          )}
        </aside>

        <div className="messages__chat">
          {activeParticipant ? (
            <>
              <header className="messages__chat-header">
                <h2>{activeParticipant.name}</h2>
              </header>
              <div className="messages__history" aria-live="polite">
                {this.state.totalMessages > this.state.messages.length &&
                  !this.state.messagesLoading && (
                    <button
                      className="messages__load-earlier"
                      onClick={this.loadEarlierMessages}
                      type="button"
                    >
                      Load earlier messages
                    </button>
                  )}
                {this.state.messagesLoading && this.state.messages.length === 0 && (
                  <p className="messages__empty">Loading messages...</p>
                )}
                {!this.state.messagesLoading &&
                  this.state.messages.length === 0 && (
                    <p className="messages__empty">
                      Start the conversation by sending a message.
                    </p>
                  )}
                {this.state.messages
                  .slice()
                  .reverse()
                  .map((message) => (
                    <article
                      className={[
                        "messages__bubble",
                        message.sender._id === this.props.userId
                          ? "messages__bubble--mine"
                          : "",
                      ].join(" ")}
                      key={message._id}
                    >
                      <p>{message.content}</p>
                      <time dateTime={message.createdAt}>
                        {new Date(message.createdAt).toLocaleString()}
                      </time>
                      {message.sender._id === this.props.userId &&
                        message.readAt && (
                          <span className="messages__read">Seen</span>
                        )}
                    </article>
                  ))}
                <div ref={this.messagesEndRef} />
              </div>
              <form className="messages__composer" onSubmit={this.sendMessageHandler}>
                <textarea
                  aria-label="Write a message"
                  maxLength="5000"
                  onChange={this.messageInputChangeHandler}
                  placeholder="Write a message..."
                  value={this.state.messageInput}
                />
                <Button
                  design="accent"
                  mode="raised"
                  type="submit"
                  disabled={!this.state.messageInput.trim()}
                  loading={this.state.sending}
                >
                  Send
                </Button>
              </form>
            </>
          ) : (
            <div className="messages__welcome">
              <h2>Your conversations</h2>
              <p>Select a conversation or start a new message.</p>
            </div>
          )}
        </div>
      </section>
    );
  }
}

export default Messages;
