import React, { Component } from "react";

import ErrorHandler from "../../components/ErrorHandler/ErrorHandler";
import Loader from "../../components/Loader/Loader";
import Paginator from "../../components/Paginator/Paginator";
import { generateBase64FromImage } from "../../util/image";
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
    isEditingProfile: false,
    profileName: "",
    profileStatus: "",
    avatarFile: null,
    avatarPreview: null,
    profileSaving: false,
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
              avatarUrl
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
        const profile = responseData.data.profile;
        this.setState((prevState) => ({
          profile,
          loading: false,
          profileName: prevState.isEditingProfile
            ? prevState.profileName
            : profile.user.name,
          profileStatus: prevState.isEditingProfile
            ? prevState.profileStatus
            : profile.user.status,
        }));
      })
      .catch((error) => this.setState({ error, loading: false }));
  };

  profileInputChangeHandler = (event) => {
    const { name, value } = event.target;
    this.setState({ [name]: value });
  };

  avatarInputChangeHandler = (event) => {
    const avatarFile = event.target.files[0];
    if (!avatarFile) {
      return;
    }
    if (!["image/png", "image/jpeg", "image/jpg"].includes(avatarFile.type)) {
      this.setState({
        avatarFile: null,
        avatarPreview: null,
        error: new Error("Choose a PNG or JPEG image."),
      });
      return;
    }
    this.setState({ avatarFile });
    generateBase64FromImage(avatarFile)
      .then((avatarPreview) => this.setState({ avatarPreview }))
      .catch((error) => this.setState({ error }));
  };

  startProfileEditHandler = () => {
    this.setState({
      isEditingProfile: true,
      profileName: this.state.profile.user.name,
      profileStatus: this.state.profile.user.status,
      avatarFile: null,
      avatarPreview: null,
    });
  };

  cancelProfileEditHandler = () => {
    this.setState({
      isEditingProfile: false,
      profileName: this.state.profile.user.name,
      profileStatus: this.state.profile.user.status,
      avatarFile: null,
      avatarPreview: null,
    });
  };

  saveProfileHandler = (event) => {
    event.preventDefault();
    const name = this.state.profileName.trim();
    const status = this.state.profileStatus.trim();
    if (!name || name.length > 50 || status.length > 160) {
      this.setState({
        error: new Error(
          "Name must be 1-50 characters and status must be at most 160 characters.",
        ),
      });
      return;
    }

    this.setState({ profileSaving: true });
    if (!this.state.avatarFile) {
      this.saveProfile(name, status, this.state.profile.user.avatarUrl || "");
      return;
    }

    const formData = new FormData();
    formData.append("image", this.state.avatarFile);
    fetch("http://localhost:8081/post-image", {
      method: "PUT",
      headers: { Authorization: "Bearer " + this.props.token },
      body: formData,
    })
      .then((response) => response.json())
      .then((responseData) => {
        if (!responseData.filePath) {
          throw new Error("Avatar upload failed. Choose a PNG or JPEG image.");
        }
        this.saveProfile(
          name,
          status,
          responseData.filePath.replace(/\\/g, "/"),
        );
      })
      .catch((error) => this.setState({ error, profileSaving: false }));
  };

  saveProfile = (name, status, avatarUrl) => {
    const graphqlQuery = {
      query: `
        mutation UpdateProfile($profileInput: ProfileInputData!) {
          updateProfile(profileInput: $profileInput) {
            _id
            name
            status
            avatarUrl
          }
        }
      `,
      variables: {
        profileInput: { name, status, avatarUrl },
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
          throw new Error("Saving profile failed");
        }
        this.setState((prevState) => ({
          profile: {
            ...prevState.profile,
            user: responseData.data.updateProfile,
          },
          profileName: responseData.data.updateProfile.name,
          profileStatus: responseData.data.updateProfile.status,
          avatarFile: null,
          avatarPreview: null,
          isEditingProfile: false,
          profileSaving: false,
        }));
      })
      .catch((error) => this.setState({ error, profileSaving: false }));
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
      isEditingProfile,
      profileName,
      profileStatus,
      avatarPreview,
      profileSaving,
    } = this.state;
    const lastPage = profile
      ? Math.ceil(profile.totalPosts / POSTS_PER_PAGE)
      : 1;
    const relationshipLastPage = Math.ceil(
      relationshipTotal / RELATIONSHIPS_PER_PAGE,
    );
    const isOwnProfile =
      this.props.userId === this.props.match.params.userId;
    const avatarUrl = profile && profile.user.avatarUrl
      ? `http://localhost:8081/${profile.user.avatarUrl.replace(/\\/g, "/")}`
      : null;

    return (
      <section className="profile">
        <ErrorHandler error={error} onHandle={this.errorHandler} />
        {loading && <Loader />}
        {!loading && profile && (
          <div>
            <header className="profile__header">
              <div className="profile__avatar">
                {(avatarPreview || avatarUrl) && (
                  <img
                    src={avatarPreview || avatarUrl}
                    alt={`${profile.user.name}'s avatar`}
                  />
                )}
                {!avatarPreview && !avatarUrl && (
                  <span>{profile.user.name.charAt(0).toUpperCase()}</span>
                )}
              </div>
              <h1>{profile.user.name}</h1>
              <p>{profile.user.status}</p>
              {isOwnProfile && !isEditingProfile && (
                <button
                  type="button"
                  className="profile__action"
                  onClick={this.startProfileEditHandler}
                >
                  Edit profile
                </button>
              )}
            </header>
            {isOwnProfile && isEditingProfile && (
              <form className="profile__edit-form" onSubmit={this.saveProfileHandler}>
                <label htmlFor="profile-name">Name</label>
                <input
                  id="profile-name"
                  name="profileName"
                  type="text"
                  maxLength="50"
                  required
                  value={profileName}
                  onChange={this.profileInputChangeHandler}
                />
                <label htmlFor="profile-status">Status</label>
                <textarea
                  id="profile-status"
                  name="profileStatus"
                  maxLength="160"
                  rows="3"
                  value={profileStatus}
                  onChange={this.profileInputChangeHandler}
                />
                <label htmlFor="profile-avatar">Avatar (PNG or JPEG)</label>
                <input
                  id="profile-avatar"
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={this.avatarInputChangeHandler}
                />
                <div className="profile__edit-actions">
                  <button
                    type="submit"
                    className="profile__action"
                    disabled={profileSaving}
                  >
                    {profileSaving ? "Saving..." : "Save profile"}
                  </button>
                  <button
                    type="button"
                    className="profile__action profile__action--secondary"
                    disabled={profileSaving}
                    onClick={this.cancelProfileEditHandler}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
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
