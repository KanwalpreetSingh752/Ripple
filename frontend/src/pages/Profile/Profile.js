import React, { Component } from "react";

import ErrorHandler from "../../components/ErrorHandler/ErrorHandler";
import Loader from "../../components/Loader/Loader";
import Paginator from "../../components/Paginator/Paginator";
import "./Profile.css";

const POSTS_PER_PAGE = 10;

class Profile extends Component {
  state = {
    profile: null,
    page: 1,
    loading: true,
    error: null,
  };

  componentDidMount() {
    this.loadProfile();
  }

  componentDidUpdate(prevProps, prevState) {
    if (prevProps.match.params.userId !== this.props.match.params.userId) {
      if (this.state.page !== 1) {
        this.setState({ page: 1 });
        return;
      }
      this.loadProfile();
    } else if (prevState.page !== this.state.page) {
      this.loadProfile();
    }
  }

  loadProfile = () => {
    this.setState({ loading: true });
    const graphqlQuery = {
      query: `
        query Profile($userId: ID!, $page: Int) {
          profile(userId: $userId, page: $page) {
            user {
              _id
              name
              status
            }
            posts {
              _id
              title
              content
              createdAt
            }
            totalPosts
          }
        }
      `,
      variables: {
        userId: this.props.match.params.userId,
        page: this.state.page,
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
      .then((response) => response.json())
      .then((responseData) => {
        if (responseData.errors) {
          throw new Error("Loading profile failed");
        }
        this.setState({ profile: responseData.data.profile, loading: false });
      })
      .catch((error) => this.setState({ error, loading: false }));
  };

  pageChangeHandler = (direction) => {
    this.setState((prevState) => ({
      page: prevState.page + (direction === "next" ? 1 : -1),
    }));
  };

  errorHandler = () => {
    this.setState({ error: null });
  };

  render() {
    const { error, loading, page, profile } = this.state;
    const lastPage = profile
      ? Math.ceil(profile.totalPosts / POSTS_PER_PAGE)
      : 1;

    return (
      <section className="profile">
        <ErrorHandler error={error} onHandle={this.errorHandler} />
        {loading && <Loader />}
        {!loading && profile && (
          <div>
            <header className="profile__header">
              <h1>{profile.user.name}</h1>
              <p>{profile.user.status}</p>
            </header>
            <h2>Posts</h2>
            {profile.posts.length === 0 && <p>No posts yet.</p>}
            <div className="profile__posts">
              {profile.posts.map((post) => (
                <article className="profile__post" key={post._id}>
                  <h3>{post.title}</h3>
                  <p>{post.content}</p>
                  <time dateTime={post.createdAt}>
                    {new Date(post.createdAt).toLocaleString()}
                  </time>
                </article>
              ))}
            </div>
            {lastPage > 1 && (
              <Paginator
                currentPage={page}
                lastPage={lastPage}
                onPrevious={() => this.pageChangeHandler("previous")}
                onNext={() => this.pageChangeHandler("next")}
              />
            )}
          </div>
        )}
      </section>
    );
  }
}

export default Profile;
