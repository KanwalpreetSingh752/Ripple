import React from 'react';
import { Link } from 'react-router-dom';

import Button from '../../Button/Button';
import './Post.css';

const post = props => (
  <article className="post">
    <header className="post__header">
      <h3 className="post__meta">
        Posted by <Link to={`/profile/${props.creatorId}`}>{props.author}</Link>{" "}
        on {props.date}
      </h3>
      <h1 className="post__title">{props.title}</h1>
    </header>
    {/* <div className="post__image">
      <Image imageUrl={props.image} contain />
    </div>
    <div className="post__content">{props.content}</div> */}
    <div className="post__actions">
      <Button mode="flat" link={props.id}>
        Comments ({props.commentCount || 0})
      </Button>
      <Button mode="flat" onClick={props.onLike}>
        {props.likedByMe ? 'Unlike' : 'Like'} ({props.likeCount || 0})
      </Button>
      {props.creatorId !== props.userId && (
        <Button mode="flat" onClick={props.onFollow}>
          {props.followingByMe ? 'Unfollow' : 'Follow'}
        </Button>
      )}
      <Button mode="flat" onClick={props.onStartEdit}>
        Edit
      </Button>
      <Button mode="flat" design="danger" onClick={props.onDelete}>
        Delete
      </Button>
    </div>
  </article>
);

export default post;
