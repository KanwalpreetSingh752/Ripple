import React, { Component } from "react";

import ErrorHandler from "../../components/ErrorHandler/ErrorHandler";
import Loader from "../../components/Loader/Loader";
import Paginator from "../../components/Paginator/Paginator";
import "./Profile.css";

const POSTS_PER_PAGE = 10;
const RELATIONSHIPS_PER_PAGE = 20;

class Profile extends Component {
  state = {
    profile: null,
    page: 1,
    activeTab: "posts",
    relationshipPage: 1,
    relationshipUsers: [],
    relationshipTotal: 0,
    relationshipLoading: false,
    loading: true,
    error: null,
  };

  componentDidMount() {
    this.loadProfile();
  }

  componentDidUpdate(prevProps, prevState) {
    const userChanged =
      prevProps.match.params.userId !== this.props.match.params.userId;
    if (userChanged) {
      if (this.state.page !== 1) {
        this.setState({ page: 1 });
      } else {
        this.loadProfile();
      }
    } else if (prevState.page !== this.state.page) {
      this.loadProfile();
    }
    if (
      this.state.activeTab !== "posts" &&
      (userChanged ||
        prevState.activeTab !== this.state.activeTab ||
        prevState.relationshipPage !== this.state.relationshipPage)
    ) {
      this.loadRelationships();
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
            followersCount
            followingCount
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

  loadRelationships = () => {
    const { activeTab, relationshipPage } = this.state;
    const operation = activeTab === "followers" ? "followers" : "following";
    this.relationshipRequestId = (this.relationshipRequestId || 0) + 1;
    const requestId = this.relationshipRequestId;
    const graphqlQuery = {
      query: `
        query ProfileRelationships($userId: ID!, $page: Int) {
          ${operation}(userId: $userId, page: $page) {
            users {
              _id
              name
            }
            totalUsers
          }
        }
      `,
      variables: {
        userId: this.props.match.params.userId,
        page: relationshipPage,
      },
    };

    this.setState({ relationshipLoading: true });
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
          throw new Error(`Loading ${operation} failed`);
        }
        if (requestId === this.relationshipRequestId) {
          const relationshipData = responseData.data[operation];
          this.setState({
            relationshipUsers: relationshipData.users,
            relationshipTotal: relationshipData.totalUsers,
            relationshipLoading: false,
          });
        }
      })
      .catch((error) => {
        if (requestId === this.relationshipRequestId) {
          this.setState({ error, relationshipLoading: false });
        }
      });
  };

  pageChangeHandler = (direction) => {
    this.setState((prevState) => ({
      page: prevState.page + (direction === "next" ? 1 : -1),
    }));
  };

  relationshipTabChangeHandler = (tab) => {
    this.setState({
      activeTab: tab,
      relationshipPage: 1,
      relationshipUsers: [],
      relationshipTotal: 0,
    });
  };

  relationshipPageChangeHandler = (direction) => {
    this.setState((prevState) => ({
      relationshipPage:
        prevState.relationshipPage + (direction === "next" ? 1 : -1),
    }));
  };

  errorHandler = () => {
    this.setState({ error: null });
  };

  render() {
    const {
      activeTab,
      error,
      loading,
      page,
      profile,
      relationshipLoading,
      relationshipPage,
      relationshipTotal,
      relationshipUsers,
    } = this.state;
    const lastPage = profile
      ? Math.ceil(profile.totalPosts / POSTS_PER_PAGE)
      : 1;
    const relationshipLastPage = Math.ceil(
      relationshipTotal / RELATIONSHIPS_PER_PAGE,
    );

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
            <div className="profile__tabs" role="tablist" aria-label="Profile">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "posts"}
                className={activeTab === "posts" ? "profile__tab profile__tab--active" : "profile__tab"}
                onClick={() => this.relationshipTabChangeHandler("posts")}
              >
                Posts
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "followers"}
                className={activeTab === "followers" ? "profile__tab profile__tab--active" : "profile__tab"}
                onClick={() => this.relationshipTabChangeHandler("followers")}
              >
                Followers ({profile.followersCount})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "following"}
                className={activeTab === "following" ? "profile__tab profile__tab--active" : "profile__tab"}
                onClick={() => this.relationshipTabChangeHandler("following")}
              >
                Following ({profile.followingCount})
              </button>
            </div>
            {activeTab === "posts" && (
              <div role="tabpanel" className="profile__posts">
                {profile.posts.length === 0 && <p>No posts yet.</p>}
                {profile.posts.map((post) => (
                  <article className="profile__post" key={post._id}>
                    <h3>{post.title}</h3>
                    <p>{post.content}</p>
                    <time dateTime={post.createdAt}>
                      {new Date(post.createdAt).toLocaleString()}
                    </time>
                  </article>
                ))}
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
            {activeTab !== "posts" && (
              <div role="tabpanel" className="profile__relationships">
                {relationshipLoading && <Loader />}
                {!relationshipLoading && !error && relationshipUsers.length === 0 && (
                  <p>No {activeTab} yet.</p>
                )}
                {!relationshipLoading &&
                  relationshipUsers.map((user) => (
                    <div className="profile__relationship" key={user._id}>
                      {user.name}
                    </div>
                  ))}
                {!relationshipLoading && relationshipLastPage > 1 && (
                  <Paginator
                    currentPage={relationshipPage}
                    lastPage={relationshipLastPage}
                    onPrevious={() =>
                      this.relationshipPageChangeHandler("previous")
                    }
                    onNext={() => this.relationshipPageChangeHandler("next")}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </section>
    );
  }
}

export default Profile;
