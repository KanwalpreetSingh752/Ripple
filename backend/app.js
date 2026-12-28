const path = require('path');
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const bodyParser = require('body-parser');
const mongoose = require('mongoose');
const multer = require('multer');
const {graphqlHTTP} = require('express-graphql')
const graphqlSchema = require('./graphql/schema');
const graphqlResolver = require('./graphql/resolvers');
const auth = require('./middleware/auth')
const authController = require('./controllers/auth');
const socket = require('./socket');
const app = express();

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is required in backend/.env');
}

const fileStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'images');
  },
  filename: (req, file, cb) => {
    const extension = file.mimetype === 'image/png' ? '.png' : '.jpg';
    cb(null, Date.now() + '-' + crypto.randomBytes(8).toString('hex') + extension);
  }
});

const fileFilter = (req, file, cb) => {
  if (
    file.mimetype === 'image/png' ||
    file.mimetype === 'image/jpg' ||
    file.mimetype === 'image/jpeg'
  ) {
    cb(null, true);
  } else {
    cb(null, false);
  }
};

// app.use(bodyParser.urlencoded()); // x-www-form-urlencoded <form>
app.use(bodyParser.json()); // application/json
app.use(
  multer({ storage: fileStorage, fileFilter: fileFilter }).single('image')
);
app.use('/images', express.static(path.join(__dirname, 'images')));

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader(
    'Access-Control-Allow-Methods',
    'OPTIONS, GET, POST, PUT, PATCH, DELETE'
  );
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if(req.method === 'OPTIONS'){
    return res.sendStatus(200);
  }
  next();
});

app.use(auth);

app.get('/auth/status', authController.getUserStatus);
app.patch('/auth/status', authController.updateUserStatus);

app.put('/post-image', (req, res, next) => {
  if(!req.isAuth){
    throw new Error('not authenticated');
  }
  
  if(!req.file){
    return res.status(200).json({message: 'no file provided'});
  }

  if(req.body.oldPath){
    clearImage(req.body.oldPath);
  }

  return res.status(201).json({message: 'file stored', filePath: req.file.path})
})



app.use('/graphql', graphqlHTTP({
  schema: graphqlSchema,
  rootValue: graphqlResolver,
  graphiql : true,           //a nice graphical interface.
  formatError(err){
    if(!err.originalError){
      return err;
    }

    const data = err.originalError.data;
    const message = err.message || 'an error occured';
    const code = err.originalError.code || 500;
    return {message: message, status: code, data: data};
  }
}))

app.use((error, req, res, next) => {
  console.log(error);
  const status = error.statusCode || 500;
  const message = error.message;
  const data = error.data;
  res.status(status).json({ message: message, data: data });
});

const server = http.createServer(app);
app.set('io', socket.init(server));

const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/messages';

mongoose
  .connect(mongoUri, {
    useNewUrlParser: true,
    useUnifiedTopology: true
  })
  .then(result => {
    console.log('MongoDB connected');
  })
  .catch(err => console.log(err));

server.listen(process.env.PORT || 8081);

  const clearImage = filePath => {
    filePath = path.join(__dirname, filePath);
    fs.unlink(filePath, err => console.log(err));
  };