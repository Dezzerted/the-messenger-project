const express = require("express");
const { createServer } = require("http");
const { Server } = require("socket.io");
const mysql = require("mysql2/promise");
const path = require("path");
const multer = require("multer");
const nodemailer = require("nodemailer");
const session = require("express-session");
const bcrypt = require("bcrypt");
const crypto = require('crypto');

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin: "http://the-messenger.local",
    methods: ["GET", "POST"],
    credentials: true
  }
});

//Настройка сессий
app.use(
  session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false },
  })
);

// Middleware для генерации CSRF токена
app.use((req, res, next) => {
  if (!req.session.csrfSecret) {
    req.session.csrfSecret = crypto.randomBytes(64).toString('hex');
  }
  
  res.locals.csrfToken = crypto
    .createHash('sha256')
    .update(req.session.csrfSecret + req.session.id)
    .digest('hex');
    
  next();
});

// Middleware для проверки CSRF
const checkCsrf = (req, res, next) => {
  const clientToken = req.body._csrf || req.headers['x-csrf-token'];
  const serverToken = crypto
    .createHash('sha256')
    .update(req.session.csrfSecret + req.session.id)
    .digest('hex');
  
  if (!clientToken || clientToken !== serverToken) {
    return res.status(403).json({ error: 'Invalid CSRF token' });
  }
  next();
};

// Настройка Multer для загрузки файлов
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "public/avatars/"); // Папка для аватаров
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `user-${req.session.userId}-${Date.now()}${ext}`); // Имя файла
  },
});
const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const filetypes = /jpeg|jpg|png/;
    const extname = filetypes.test(
      path.extname(file.originalname).toLowerCase()
    );
    const mimetype = filetypes.test(file.mimetype);
    if (extname && mimetype) {
      cb(null, true);
    } else {
      cb(new Error("Only JPEG/PNG images are allowed"));
    }
  },
  limits: { fileSize: 2 * 1024 * 1024 }, // Максимум 2 МБ
});

// Настройка EJS
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.static(path.join(__dirname, "public")));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Настройка MySQL
const dbConfig = {
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_DATABASE,
  user: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
};

//Настройка Nodemailer
const transporter = nodemailer.createTransport({
  host: process.env.MAIL_HOST,
  port: process.env.MAIL_PORT,
  secure: false,
  auth: {
    user: process.env.MAIL_USERNAME,
    pass: process.env.MAIL_PASSWORD,
  },
});

//Middleware для проверки авторизации
function requireAuth(req, res, next) {
  if (!req.session.userId) {
    return res.redirect("/");
  }
  next();
}

//Подключение к маршрутам
const authRoutes = require("./routes/auth");
const profileRoutes = require("./routes/profile");
const contactsRoutes = require("./routes/contacts");
const chatsRoutes = require("./routes/chats");
const notificationsRoutes = require("./routes/notifications");
app.use("/", authRoutes);
app.use("/", profileRoutes);
app.use("/", contactsRoutes(io));
app.use("/", notificationsRoutes);
app.use("/", chatsRoutes(io));

//Маршрут для dashboard (для авторизованных)
app.get("/dashboard", requireAuth, (req, res) => {
    console.log('Rendering dashboard, userId:', req.session.userId);
    if (!req.session.userId) {
        console.log('No userId in session');
        return res.redirect('/')
    }
  res.render("dashboard.ejs", { 
    userId: req.session.userId,
    csrfToken: res.locals.csrfToken, 
    error: null 
  });
});

// WebSocket для чатов
io.on("connection", async (socket) => {
console.log('Socket connected:', socket.id);
  //Присоединяем пользователя
  socket.on("auth", (userId) => {
    if (!userId || isNaN(userId)) {
        console.error('Invalid userId received in auth', userId);
        return;
    }
    socket.userId = parseInt(userId);
    socket.join(`user_${socket.userId}`);
    console.log(`User ${socket.userId} authenticated`);
  });

  socket.on("message", async (data) => {
    const { chat_id, content } = data;
    if (!socket.userId) {
        console.error('Cannot process message: socket.userId is undefined');
        return;
    }
    let db;
    try {
      db = await mysql.createConnection(dbConfig);
      try {
        const [result] = await db.execute(
          "INSERT INTO messages (chat_id, user_id, content, created_at) VALUES (?, ?, ?, NOW())",
          [chat_id, socket.userId, content]
        );
        const [message] = await db.execute(
          "SELECT m.id, m.chat_id, m.user_id, m.content, m.created_at, COALESCE(u.username, u.email) AS display_name, u.avatar " +
            "FROM messages m JOIN users u ON m.user_id = u.id WHERE m.id = ?",
          [result.insertId]
        );
        console.log('Saved messages:', message[0]);
        const [chatRows] = await db.execute(
          "SELECT type FROM chats WHERE id = ?",
          [chat_id]
        );
        if (chatRows.length > 0) {
          const chatType = chatRows[0].type;
          if (chatType === "group") {
            io.to(`chat_${chat_id}`).emit("message", message[0]);
          } else {
            const [members] = await db.execute(
              "SELECT user_id FROM chat_members WHERE chat_id = ?",
              [chat_id]
            );
            members.forEach((member) => {
              io.to(`user_${member.user_id}`).emit("message", message[0]);
            });
          }
        }
      } finally {
        await db.end();
      }
    } catch (error) {
      console.error("Error saving message:", error);
    }
  });

  socket.on("join", (chatId) => {
    if (!socket.userId) {
        console.error('Cannot join chat: socket.userId is undefined');
        return;
    }
    socket.join(`chat_${chatId}`);
    console.log(`User ${socket.userId} joined chat_${chatId}`);
  });
  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);
  });
});

httpServer.listen(3000, '0.0.0.0', () => {
  console.log("Server running on port 3000");
});
