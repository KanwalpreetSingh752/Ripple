import React from "react";

import "./Profile.css";

const Profile = (props) => (
  <section className="profile">
    <h1>User profile</h1>
    <p>Profile details for user {props.match.params.userId} will appear here.</p>
  </section>
);

export default Profile;
