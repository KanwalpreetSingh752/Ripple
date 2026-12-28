import React, { Component, Fragment } from "react";

import Post from "../../components/Feed/Post/Post";
import Button from "../../components/Button/Button";
import FeedEdit from "../../components/Feed/FeedEdit/FeedEdit";
import Input from "../../components/Form/Input/Input";
import Paginator from "../../components/Paginator/Paginator";
import Loader from "../../components/Loader/Loader";
import ErrorHandler from "../../components/ErrorHandler/ErrorHandler";
import UserSearch from "../../components/UserSearch/UserSearch";
import "./Feed.css";

class Feed extends Component {
  state = {
    isEditing: false,
    posts: [],
    totalPosts: 0,
    editPost: null,
    status: "",
    postPage: 1,
    feedFilter: "all",
    postsLoading: true,
    editLoading: false,
  };

  componentDidMount() {
    fetch("http://localhost:8081/auth/status", {
      headers: {
        Authorization: "Bearer " + this.props.token,
      },
    })
      .then((res) => {
        if (res.status !== 200) {
          throw new Error("Failed to fetch user status.");
        }
        return res.json();
      })
      .then((resData) => {
        this.setState({ status: resData.status });
      })
      .catch(this.catchError);

    this.loadPosts();
  }

  loadPosts = (direction, feedFilter = this.state.feedFilter) => {
    if (direction) {
      this.setState({ postsLoading: true, posts: [] });
    }
    let page = this.state.postPage;
    if (direction === "next") {
      page++;
      this.setState({ postPage: page });
    }
    if (direction === "previous") {
      page--;
      this.setState({ postPage: page });
    }

    const graphqlQuery = {
      query: `
        query Posts($page: Int, $followingOnly: Boolean) {
          posts(page: $page, followingOnly: $followingOnly) {
            posts {
              _id
              title
              content
              imageUrl
              creator {
                _id
                name
              }
              createdAt
              likeCount
              likedByMe
              commentCount
              followingByMe
            }
            totalPosts
          }
        }
      `,
      variables: {
        page: page,
        followingOnly: feedFilter === "following",
      },
    };
    fetch("http://localhost:8081/graphql", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + this.props.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(graphqlQuery),
    })
      .then((res) => {
        return res.json();
      })
      .then((resData) => {
        if (resData.errors) {
          throw new Error("fetching posts failed");
        }

        this.setState({
          posts: resData.data.posts.posts.map((post) => {
            return {
              ...post,
              imagePath: post.imageUrl,
            };
          }),
          totalPosts: resData.data.posts.totalPosts,
          postsLoading: false,
        });
      })
      .catch(this.catchError);
  };

  feedFilterChangeHandler = (feedFilter) => {
    this.setState(
      {
        feedFilter: feedFilter,
        postPage: 1,
        posts: [],
        postsLoading: true,
      },
      () => this.loadPosts(null, feedFilter),
    );
  };

  followUserHandler = (userId, following) => {
    const operation = following ? "unfollowUser" : "followUser";
    const graphqlQuery = {
      query: `
        mutation FollowUser($userId: ID!) {
          ${operation}(userId: $userId) {
            following
            followersCount
            followingCount
          }
        }
      `,
      variables: { userId: userId },
    };
    fetch("http://localhost:8081/graphql", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + this.props.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(graphqlQuery),
    })
      .then((res) => res.json())
      .then((resData) => {
        if (resData.errors) {
          throw new Error("Updating follow failed");
        }
        if (this.state.feedFilter === "following") {
          this.loadPosts();
          return;
        }
        const followData = resData.data[operation];
        this.setState((prevState) => ({
          posts: prevState.posts.map((post) =>
            post.creator._id === userId
              ? { ...post, followingByMe: followData.following }
              : post,
          ),
        }));
      })
      .catch(this.catchError);
  };

  statusUpdateHandler = (event) => {
    event.preventDefault();
    fetch("http://localhost:8081/auth/status", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer " + this.props.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status: this.state.status,
      }),
    })
      .then((res) => {
        if (res.status !== 200 && res.status !== 201) {
          throw new Error("Can't update status!");
        }
        return res.json();
      })
      .then((resData) => {
        console.log(resData);
      })
      .catch(this.catchError);
  };

  newPostHandler = () => {
    this.setState({ isEditing: true });
  };

  startEditPostHandler = (postId) => {
    this.setState((prevState) => {
      const loadedPost = { ...prevState.posts.find((p) => p._id === postId) };

      return {
        isEditing: true,
        editPost: loadedPost,
      };
    });
  };

  cancelEditHandler = () => {
    this.setState({ isEditing: false, editPost: null });
  };

  finishEditHandler = (postData) => {
    this.setState({
      editLoading: true,
    });
    const savePost = (imageUrl) => {
      const isEditing = this.state.editPost;
      const operation = isEditing ? "updatePost" : "createPost";
      const mutation = isEditing
        ? `mutation UpdatePost($id: ID!, $postInput: PostInputData) {
            updatePost(id: $id, postInput: $postInput) {
              _id
              title
              content
              imageUrl
              creator { name }
              createdAt
            }
          }`
        : `mutation CreatePost($postInput: PostInputData) {
            createPost(postInput: $postInput) {
              _id
              title
              content
              imageUrl
              creator { name }
              createdAt
            }
          }`;
      const variables = {
        postInput: {
          title: postData.title,
          content: postData.content,
          imageUrl: imageUrl,
        },
      };
      if (isEditing) {
        variables.id = isEditing._id;
      }

      const graphqlQuery = {
        query: mutation,
        variables: variables,
      };

      fetch("http://localhost:8081/graphql", {
        method: "POST",
        body: JSON.stringify(graphqlQuery),
        headers: {
          Authorization: "Bearer " + this.props.token,
          "Content-Type": "application/json",
        },
      })
        .then((res) => res.json())
        .then((resData) => {
          if (resData.errors) {
            throw new Error("Saving post failed");
          }
          const savedPost = resData.data[operation];
          const post = {
            _id: savedPost._id,
            title: savedPost.title,
            content: savedPost.content,
            creator: savedPost.creator,
            createdAt: savedPost.createdAt,
            imagePath: savedPost.imageUrl,
          };
          this.setState((prevState) => {
            let updatedPosts = [...prevState.posts];

            if (prevState.editPost) {
              const postIndex = prevState.posts.findIndex(
                (p) => p._id === prevState.editPost._id,
              );
              updatedPosts[postIndex] = post;
            } else {
              updatedPosts.pop();
              updatedPosts.unshift(post);
            }

            return {
              posts: updatedPosts,
              isEditing: false,
              editPost: null,
              editLoading: false,
            };
          });
        })
        .catch((err) => {
          this.setState({
            isEditing: false,
            editPost: null,
            editLoading: false,
            error: err,
          });
        });
    };

    if (postData.image instanceof File) {
      const formData = new FormData();
      formData.append("image", postData.image);
      if (this.state.editPost) {
        formData.append("oldPath", this.state.editPost.imagePath);
      }
      fetch("http://localhost:8081/post-image", {
        method: "PUT",
        headers: {
          Authorization: "Bearer " + this.props.token,
        },
        body: formData,
      })
        .then((res) => res.json())
        .then((fileResData) => savePost(fileResData.filePath))
        .catch((err) => {
          this.setState({
            isEditing: false,
            editPost: null,
            editLoading: false,
            error: err,
          });
        });
    } else {
      savePost(this.state.editPost ? this.state.editPost.imagePath : "");
    }
  };

  statusInputChangeHandler = (input, value) => {
    this.setState({ status: value });
  };

  likePostHandler = (postId, likedByMe) => {
    const operation = likedByMe ? "unlikePost" : "likePost";
    const graphqlQuery = {
      query: `
        mutation LikePost($postId: ID!) {
          ${operation}(postId: $postId) {
            likeCount
            likedByMe
          }
        }
      `,
      variables: { postId: postId },
    };
    fetch("http://localhost:8081/graphql", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + this.props.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(graphqlQuery),
    })
      .then((res) => res.json())
      .then((resData) => {
        if (resData.errors) {
          throw new Error("Updating like failed");
        }
        const likeData = resData.data[operation];
        this.setState((prevState) => ({
          posts: prevState.posts.map((post) =>
            post._id === postId ? { ...post, ...likeData } : post,
          ),
        }));
      })
      .catch(this.catchError);
  };

  deletePostHandler = (postId) => {
    this.setState({ postsLoading: true });
    const graphqlQuery = {
      query: `
        mutation DeletePost($id: ID!) {
          deletePost(id: $id)
        }
      `,
      variables: { id: postId },
    };
    fetch("http://localhost:8081/graphql", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + this.props.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(graphqlQuery),
    })
      .then((res) => {
        return res.json();
      })
      .then((resData) => {
        if (resData.errors) {
          throw new Error("Deleting post failed");
        }
        this.loadPosts();
        // this.setState(prevState => {
        //   const updatedPosts = prevState.posts.filter(p => p._id !== postId);
        //   return { posts: updatedPosts, postsLoading: false };
        // });
      })
      .catch((err) => {
        console.log(err);
        this.setState({ postsLoading: false });
      });
  };

  errorHandler = () => {
    this.setState({ error: null });
  };

  catchError = (error) => {
    this.setState({ error: error });
  };

  render() {
    return (
      <Fragment>
        <ErrorHandler error={this.state.error} onHandle={this.errorHandler} />
        <FeedEdit
          editing={this.state.isEditing}
          selectedPost={this.state.editPost}
          loading={this.state.editLoading}
          onCancelEdit={this.cancelEditHandler}
          onFinishEdit={this.finishEditHandler}
        />
        <section className="feed__status">
          <form onSubmit={this.statusUpdateHandler}>
            <Input
              type="text"
              placeholder="Your status"
              control="input"
              onChange={this.statusInputChangeHandler}
              value={this.state.status}
            />
            <Button mode="flat" type="submit">
              Update
            </Button>
          </form>
        </section>
        <section className="feed__control">
          <Button mode="raised" design="accent" onClick={this.newPostHandler}>
            New Post
          </Button>
        </section>
        <UserSearch token={this.props.token} />
        <section className="feed__filters">
          <button
            className={
              this.state.feedFilter === "all"
                ? "feed__filter feed__filter--active"
                : "feed__filter"
            }
            type="button"
            aria-pressed={this.state.feedFilter === "all"}
            onClick={this.feedFilterChangeHandler.bind(this, "all")}
          >
            All posts
          </button>
          <button
            className={
              this.state.feedFilter === "following"
                ? "feed__filter feed__filter--active"
                : "feed__filter"
            }
            type="button"
            aria-pressed={this.state.feedFilter === "following"}
            onClick={this.feedFilterChangeHandler.bind(this, "following")}
          >
            Following
          </button>
        </section>
        <section className="feed">
          {this.state.postsLoading && (
            <div style={{ textAlign: "center", marginTop: "2rem" }}>
              <Loader />
            </div>
          )}
          {this.state.posts.length <= 0 && !this.state.postsLoading ? (
            <p style={{ textAlign: "center" }}>No posts found.</p>
          ) : null}
          {!this.state.postsLoading && (
            <Paginator
              onPrevious={this.loadPosts.bind(this, "previous")}
              onNext={this.loadPosts.bind(this, "next")}
              lastPage={Math.ceil(this.state.totalPosts / 2)}
              currentPage={this.state.postPage}
            >
              {this.state.posts.map((post) => (
                <Post
                  key={post._id}
                  id={post._id}
                  creatorId={post.creator._id}
                  userId={this.props.userId}
                  author={post.creator.name}
                  date={new Date(post.createdAt).toLocaleDateString("en-US")}
                  title={post.title}
                  image={post.imageUrl}
                  content={post.content}
                  likeCount={post.likeCount}
                  likedByMe={post.likedByMe}
                  commentCount={post.commentCount}
                  followingByMe={post.followingByMe}
                  onFollow={this.followUserHandler.bind(
                    this,
                    post.creator._id,
                    post.followingByMe,
                  )}
                  onLike={this.likePostHandler.bind(
                    this,
                    post._id,
                    post.likedByMe,
                  )}
                  onStartEdit={this.startEditPostHandler.bind(this, post._id)}
                  onDelete={this.deletePostHandler.bind(this, post._id)}
                />
              ))}
            </Paginator>
          )}
        </section>
      </Fragment>
    );
  }
}

export default Feed;
