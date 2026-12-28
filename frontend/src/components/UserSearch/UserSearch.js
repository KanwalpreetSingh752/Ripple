import React, { Component } from "react";
import { Link } from "react-router-dom";

import ErrorHandler from "../ErrorHandler/ErrorHandler";
import Paginator from "../Paginator/Paginator";
import "./UserSearch.css";

const USERS_PER_PAGE = 20;

class UserSearch extends Component {
  state = {
    searchInput: "",
    searchTerm: "",
    users: [],
    totalUsers: 0,
    page: 1,
    loading: false,
    searched: false,
    error: null,
  };

  searchInputChangeHandler = (event) => {
    this.setState({ searchInput: event.target.value });
  };

  searchHandler = (event) => {
    event.preventDefault();
    const searchTerm = this.state.searchInput.trim();
    if (!searchTerm || searchTerm.length > 100) {
      this.setState({
        users: [],
        totalUsers: 0,
        searched: false,
        error: new Error("Search must be between 1 and 100 characters."),
      });
      return;
    }
    this.searchUsers(searchTerm, 1);
  };

  searchUsers = (searchTerm, page) => {
    this.setState({
      searchTerm,
      page,
      users: [],
      totalUsers: 0,
      loading: true,
      searched: true,
      error: null,
    });
    const graphqlQuery = {
      query: `
        query SearchUsers($search: String!, $page: Int) {
          searchUsers(search: $search, page: $page) {
            users {
              _id
              name
              email
            }
            totalUsers
          }
        }
      `,
      variables: { search: searchTerm, page: page },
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
          throw new Error("Searching users failed");
        }
        const searchData = responseData.data.searchUsers;
        this.setState({
          users: searchData.users,
          totalUsers: searchData.totalUsers,
          loading: false,
        });
      })
      .catch((error) => this.setState({ error, loading: false }));
  };

  pageChangeHandler = (direction) => {
    const page = this.state.page + (direction === "next" ? 1 : -1);
    this.searchUsers(this.state.searchTerm, page);
  };

  errorHandler = () => {
    this.setState({ error: null });
  };

  render() {
    const {
      error,
      loading,
      page,
      searched,
      totalUsers,
      users,
    } = this.state;
    const lastPage = Math.ceil(totalUsers / USERS_PER_PAGE);

    return (
      <section className="user-search">
        <ErrorHandler error={error} onHandle={this.errorHandler} />
        <h2>Find people</h2>
        <form className="user-search__form" onSubmit={this.searchHandler}>
          <label htmlFor="user-search-input">Search by name or email</label>
          <input
            id="user-search-input"
            type="search"
            maxLength="100"
            value={this.state.searchInput}
            onChange={this.searchInputChangeHandler}
          />
          <button type="submit" disabled={loading}>
            Search
          </button>
        </form>
        {loading && <p className="user-search__status">Searching...</p>}
        {!loading && searched && users.length === 0 && (
          <p className="user-search__status">No users found.</p>
        )}
        {!loading && users.length > 0 && (
          <div className="user-search__results">
            {users.map((user) => (
              <article className="user-search__result" key={user._id}>
                <Link to={`/profile/${user._id}`}>{user.name}</Link>
                <span>{user.email}</span>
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
      </section>
    );
  }
}

export default UserSearch;
