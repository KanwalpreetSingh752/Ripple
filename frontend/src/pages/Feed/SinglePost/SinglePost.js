import React, { Component } from 'react';

import Button from '../../../components/Button/Button';
import ErrorHandler from '../../../components/ErrorHandler/ErrorHandler';
import Image from '../../../components/Image/Image';
import './SinglePost.css';

class SinglePost extends Component {
  state = {
    post: null,
    comments: [],
    totalComments: 0,
    commentsPage: 1,
    commentInput: '',
    editingCommentId: null,
    editingContent: '',
    commentsLoading: true,
    error: null
  };

  componentDidMount() {
    this.loadPost();
    this.loadComments(1, false);
  }

  loadPost = () => {
    const graphqlQuery = {
      query: `
        query Post($id: ID!) {
          post(id: $id) {
            _id
            title
            content
            imageUrl
            creator {
              name
            }
            createdAt
            likeCount
            likedByMe
          }
        }
      `,
      variables: { id: this.props.match.params.postId }
    };
    fetch('http://localhost:8081/graphql', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.props.token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(graphqlQuery)
    })
      .then(res => res.json())
      .then(resData => {
        if (resData.errors) {
          throw new Error('Fetching post failed');
        }
        this.setState({ post: resData.data.post });
      })
      .catch(this.catchError);
  };

  loadComments = (page, append) => {
    const graphqlQuery = {
      query: `
        query Comments($postId: ID!, $page: Int) {
          comments(postId: $postId, page: $page) {
            comments {
              _id
              content
              createdAt
              creator {
                _id
                name
              }
            }
            totalComments
          }
        }
      `,
      variables: {
        postId: this.props.match.params.postId,
        page: page
      }
    };
    fetch('http://localhost:8081/graphql', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.props.token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(graphqlQuery)
    })
      .then(res => res.json())
      .then(resData => {
        if (resData.errors) {
          throw new Error('Fetching comments failed');
        }
        const commentsData = resData.data.comments;
        this.setState(prevState => ({
          comments: append
            ? [...prevState.comments, ...commentsData.comments]
            : commentsData.comments,
          totalComments: commentsData.totalComments,
          commentsPage: page,
          commentsLoading: false
        }));
      })
      .catch(this.catchError);
  };

  likePostHandler = () => {
    const post = this.state.post;
    if (!post) {
      return;
    }
    const operation = post.likedByMe ? 'unlikePost' : 'likePost';
    const graphqlQuery = {
      query: `
        mutation LikePost($postId: ID!) {
          ${operation}(postId: $postId) {
            likeCount
            likedByMe
          }
        }
      `,
      variables: { postId: post._id }
    };
    fetch('http://localhost:8081/graphql', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.props.token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(graphqlQuery)
    })
      .then(res => res.json())
      .then(resData => {
        if (resData.errors) {
          throw new Error('Updating like failed');
        }
        this.setState({
          post: { ...post, ...resData.data[operation] }
        });
      })
      .catch(this.catchError);
  };

  commentInputChangeHandler = event => {
    this.setState({ commentInput: event.target.value });
  };

  createCommentHandler = event => {
    event.preventDefault();
    const content = this.state.commentInput.trim();
    if (!content || content.length > 1000) {
      this.setState({ error: new Error('Comments must be between 1 and 1000 characters.') });
      return;
    }
    const graphqlQuery = {
      query: `
        mutation CreateComment($postId: ID!, $content: String!) {
          createComment(postId: $postId, content: $content) {
            _id
            content
            createdAt
            creator {
              _id
              name
            }
          }
        }
      `,
      variables: {
        postId: this.props.match.params.postId,
        content: content
      }
    };
    fetch('http://localhost:8081/graphql', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.props.token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(graphqlQuery)
    })
      .then(res => res.json())
      .then(resData => {
        if (resData.errors) {
          throw new Error('Creating comment failed');
        }
        this.setState(prevState => ({
          comments: [resData.data.createComment, ...prevState.comments],
          totalComments: prevState.totalComments + 1,
          commentInput: ''
        }));
      })
      .catch(this.catchError);
  };

  startEditCommentHandler = comment => {
    this.setState({
      editingCommentId: comment._id,
      editingContent: comment.content
    });
  };

  editContentChangeHandler = event => {
    this.setState({ editingContent: event.target.value });
  };

  updateCommentHandler = commentId => {
    const content = this.state.editingContent.trim();
    if (!content || content.length > 1000) {
      this.setState({ error: new Error('Comments must be between 1 and 1000 characters.') });
      return;
    }
    const graphqlQuery = {
      query: `
        mutation UpdateComment($id: ID!, $content: String!) {
          updateComment(id: $id, content: $content) {
            _id
            content
          }
        }
      `,
      variables: { id: commentId, content: content }
    };
    fetch('http://localhost:8081/graphql', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.props.token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(graphqlQuery)
    })
      .then(res => res.json())
      .then(resData => {
        if (resData.errors) {
          throw new Error('Updating comment failed');
        }
        const updatedComment = resData.data.updateComment;
        this.setState(prevState => ({
          comments: prevState.comments.map(comment =>
            comment._id === commentId
              ? { ...comment, content: updatedComment.content }
              : comment
          ),
          editingCommentId: null,
          editingContent: ''
        }));
      })
      .catch(this.catchError);
  };

  deleteCommentHandler = commentId => {
    const graphqlQuery = {
      query: `
        mutation DeleteComment($id: ID!) {
          deleteComment(id: $id)
        }
      `,
      variables: { id: commentId }
    };
    fetch('http://localhost:8081/graphql', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.props.token,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(graphqlQuery)
    })
      .then(res => res.json())
      .then(resData => {
        if (resData.errors) {
          throw new Error('Deleting comment failed');
        }
        this.setState(prevState => ({
          comments: prevState.comments.filter(comment => comment._id !== commentId),
          totalComments: prevState.totalComments - 1
        }));
      })
      .catch(this.catchError);
  };

  catchError = error => {
    this.setState({ error: error, commentsLoading: false });
  };

  errorHandler = () => {
    this.setState({ error: null });
  };

  render() {
    const post = this.state.post;
    return (
      <section className="single-post">
        <ErrorHandler error={this.state.error} onHandle={this.errorHandler} />
        {post && (
          <div>
            <h1>{post.title}</h1>
            <h2>
              Created by {post.creator.name} on{' '}
              {new Date(post.createdAt).toLocaleDateString('en-US')}
            </h2>
            <div className="single-post__image">
              <Image
                contain
                imageUrl={'http://localhost:8081/' + post.imageUrl}
              />
            </div>
            <p>{post.content}</p>
            <Button mode="flat" onClick={this.likePostHandler}>
              {post.likedByMe ? 'Unlike' : 'Like'} ({post.likeCount || 0})
            </Button>
          </div>
        )}
        <section className="comments">
          <h2>Comments ({this.state.totalComments})</h2>
          <form onSubmit={this.createCommentHandler}>
            <label htmlFor="new-comment">Add a comment</label>
            <textarea
              id="new-comment"
              maxLength="1000"
              value={this.state.commentInput}
              onChange={this.commentInputChangeHandler}
            />
            <Button
              mode="raised"
              type="submit"
              disabled={!this.state.commentInput.trim()}
            >
              Comment
            </Button>
          </form>
          {this.state.commentsLoading && <p>Loading comments...</p>}
          {this.state.comments.map(comment => (
            <article className="comment" key={comment._id}>
              <h3>{comment.creator.name}</h3>
              {this.state.editingCommentId === comment._id ? (
                <div>
                  <textarea
                    maxLength="1000"
                    value={this.state.editingContent}
                    onChange={this.editContentChangeHandler}
                  />
                  <Button
                    mode="flat"
                    onClick={this.updateCommentHandler.bind(this, comment._id)}
                  >
                    Save
                  </Button>
                  <Button
                    mode="flat"
                    onClick={() =>
                      this.setState({ editingCommentId: null, editingContent: '' })
                    }
                  >
                    Cancel
                  </Button>
                </div>
              ) : (
                <p>{comment.content}</p>
              )}
              {comment.creator._id === this.props.userId &&
                this.state.editingCommentId !== comment._id && (
                  <div>
                    <Button
                      mode="flat"
                      onClick={this.startEditCommentHandler.bind(this, comment)}
                    >
                      Edit
                    </Button>
                    <Button
                      mode="flat"
                      design="danger"
                      onClick={this.deleteCommentHandler.bind(this, comment._id)}
                    >
                      Delete
                    </Button>
                  </div>
                )}
            </article>
          ))}
          {this.state.comments.length < this.state.totalComments && (
            <Button
              mode="flat"
              onClick={this.loadComments.bind(
                this,
                this.state.commentsPage + 1,
                true
              )}
            >
              Load more comments
            </Button>
          )}
        </section>
      </section>
    );
  }
}

export default SinglePost;
