const express = require('express');
const bcrypt = require('bcrypt');
const mysql = require('mysql2/promise');
const nodemailer = require('nodemailer');
const router = express.Router();
const crypto = require('crypto');

// Настройка MySQL
const dbConfig = {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_DATABASE,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD
};

//Настройка Nodemailer
const transporter = nodemailer.createTransport({
    host: process.env.MAIL_HOST,
    port: process.env.MAIL_PORT,
    secure: false,
    auth: {
        user: process.env.MAIL_USERNAME,
        pass: process.env.MAIL_PASSWORD
    }
});

// Middleware проверки CSRF (добавьте эту функцию)
const checkCsrf = (req, res, next) => {
  const clientToken = req.body._csrf || req.headers['x-csrf-token'];
  
  if (!req.session.csrfSecret || !clientToken) {
    return res.status(403).json({ error: 'CSRF token required' });
  }
  
  const serverToken = crypto
    .createHash('sha256')
    .update(req.session.csrfSecret + req.session.id)
    .digest('hex');
  
  if (clientToken !== serverToken) {
    return res.status(403).json({ error: 'Invalid CSRF token' });
  }
  next();
};

// Маршрут для главной страницы
router.get('/', (req, res) => {
    if (req.session.userId) {
        return res.redirect('/dashboard');
    }

    // Генерируем CSRF токен для формы регистрации/логина
    let csrfToken = '';
    if (req.session.csrfSecret) {
        csrfToken = crypto
            .createHash('sha256')
            .update(req.session.csrfSecret + req.session.id)
            .digest('hex');
    }
    res.render('welcome.ejs', { 
        error: null,
        csrfToken: csrfToken
     });
});

// Маршрут для логина
router.post('/api/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const db = await mysql.createConnection(dbConfig);
        const [rows] = await db.execute('SELECT id, email, password FROM users WHERE email = ?', [email]);
        await db.end();
        if (rows.length === 0) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }
        const user = rows[0];
        const match = await bcrypt.compare(password, user.password);
        if (!match) {
            return res.status(401).json({ error: 'Invalid email or password' });
        }
        req.session.userId = user.id;
        res.json({ message: 'Login successful' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Маршрут для регистрации
router.post('/api/register', async (req, res) => {
    const { email, username, password } = req.body;
    try {
        // Проверка формата email
        if (!email.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)) {
            return res.status(400).json({ error: 'Invalid email format' });
        }

        //Проверка длины пароля
        if (password.length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters' });
        }

        //Проверка наличия букв латинского алфавита и цифр в пароле
        if (!password.match(/^(?=.*[a-zA-Z])(?=.*\d)/)) {
            return res.status(400).json({ error: 'Password must contain latin letters and numbers' });
        }

        //Проверка наличия букв латинского алфавита и цифр в пароле
        if (username && username.length > 15) {
            return res.status(400).json({ error: 'Username must not exceed 15 characters' });
        }

        const db = await mysql.createConnection(dbConfig);

        //Проверка уникальности email
        const [emailRows] = await db.execute('SELECT id FROM users WHERE email = ?', [email]);
        if (emailRows.length > 0) {
            await db.end();
            return res.status(400).json({ error: 'Email already exists' });
        }

        //Проверка уникальности username
        if (username) {
            const [usernameRows] = await db.execute('SELECT id FROM users WHERE username = ?', [username]);
            if (usernameRows.length > 0) {
                await db.end();
                return res.status(400).json({ error: 'Username already exists' });
            }
        }

        //Хеширование пароля и устанавливаем дефолтный аватар
        const hashedPassword = await bcrypt.hash(password, 10);
        await db.execute(
            'INSERT INTO users (email, username, password, avatar) VALUES (?, ?, ?, ?)',
            [email, username || null, hashedPassword, '/avatars/default.png']
        );

        const [rows] = await db.execute('SELECT id, email, password FROM users WHERE email = ?', [email]);
        await db.end();

        //Отправка подтверждающего письма
        await transporter.sendMail({
            from: process.env.MAIL_FROM,
            to: email,
            subject: 'Welcome to THE MESSENGER',
            text: `Hello, ${username || email}! Your account has been created!`
        });

        const user = rows[0];
        req.session.userId = user.id;
        res.json({ message: 'Registration successful!' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Маршрут для выхода
router.post('/api/logout', checkCsrf, (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to logout' });
        }
        res.json({message: 'Logout successful'})
    });
});

module.exports = router;