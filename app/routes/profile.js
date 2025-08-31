const express = require('express');
const mysql = require('mysql2/promise');
const fs = require('fs').promises;
const path = require('path');
const multer = require('multer');
const crypto = require('crypto');
const router = express.Router();

const dbConfig = {
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_DATABASE,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD
};

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'public/avatars/');
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname);
        cb(null, `user-${req.session.userId}-${Date.now()}${ext}`);
    }
});

const upload = multer({
    storage,
    fileFilter: (req, file, cb) => {
        const filetypes = /jpeg|jpg|png/;
        const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = filetypes.test(file.mimetype);
        if (extname && mimetype) {
            cb(null, true);
        } else {
            cb(new Error('Only JPEG/PNG images are allowed'));
        }
    },
    limits: { fileSize: 2 * 1024 * 1024 } // 2 МБ
});

//Middleware для проверки авторизации
function requireAuth(req, res, next) {
    console.log('requireAuth - Session userId:', req.session.userId);
    if (!req.session.userId) {
        console.error('requireAuth failed: No userId in session');
        return res.redirect('/');
    }
    next();
};

//CSRF Middleware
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

// Маршрут для получения данных профиля
router.get('/api/profile', requireAuth, async (req, res) => {
    const userId = req.session.userId;
    try {
        const db = await mysql.createConnection(dbConfig);
        const [rows] = await db.execute('SELECT email, username, avatar, hide_email FROM users WHERE id = ?', [userId]);
        await db.end();

        if(rows.length === 0) {
            return res.status(400).json({error: 'User not found'});
        }
        res.json(rows[0]);
    } catch (error) {
        res.status(500).json({error: error.message});
    }
});

// Маршрут для смены аватара
router.post('/api/settings/avatar', checkCsrf, upload.single('avatar'), async (req, res) => {
    const userId = req.session.userId;
    const avatarPath = req.file ? `/avatars/${req.file.filename}` : '/avatars/default.png';
    try {
        const db = await mysql.createConnection(dbConfig);
        const [userRows] = await db.execute('SELECT avatar FROM users WHERE id = ?', [userId]);
        if (userRows.length === 0) {
            await db.end();
            return res.status(404).json({ error: 'User not found' });
        }
        const oldAvatar = userRows[0].avatar;
        if (oldAvatar && oldAvatar !== '/avatars/default.png') {
            try {
                await fs.unlink(path.join(__dirname, '..', 'public', oldAvatar));
            } catch (error) {
                console.error('Error deleting old avatar:', error);
            }
        }
        await db.execute('UPDATE users SET avatar = ? WHERE id = ?', [avatarPath, userId]);
        await db.end();
        res.json({ message: 'Avatar updated', avatar: avatarPath });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Маршрут для удаления аватара
router.post('/api/settings/remove-avatar', checkCsrf, async (req, res) => {
    const userId = req.session.userId;
    try {
        const db = await mysql.createConnection(dbConfig);
        const [userRows] = await db.execute('SELECT avatar FROM users WHERE id = ?', [userId]);
        if (userRows.length === 0) {
            await db.end();
            return res.status(404).json({ error: 'User not found' });
        }
        const oldAvatar = userRows[0].avatar;
        if (oldAvatar && oldAvatar !== '/avatars/default.png') {
            try {
                await fs.unlink(path.join(__dirname, '..', 'public', oldAvatar));
            } catch (error) {
                console.error('Error deleting old avatar:', error);
            }
        }
        await db.execute('UPDATE users SET avatar = ? WHERE id = ?', ['/avatars/default.png', userId]);
        await db.end();
        res.json({ message: 'Avatar removed' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Маршрут для изменения никнейма
router.post('/api/settings/username', checkCsrf, async (req, res) => {
    const userId = req.session.userId;
    const { username } = req.body;
    if (!username || username.length > 15) {
        return res.status(400).json({ error: 'Username must be 1-15 characters' });
    }
    try {
        const db = await mysql.createConnection(dbConfig);
        const [existingRows] = await db.execute('SELECT id FROM users WHERE username = ? AND id != ?', [username, userId]);
        if (existingRows.length > 0) {
            await db.end();
            return res.status(400).json({ error: 'Username already taken' });
        }
        await db.execute('UPDATE users SET username = ? WHERE id = ?', [username, userId]);
        await db.end();
        res.json({ message: 'Username updated' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Маршрут для управления видимостью email
router.post('/api/settings/email-visibility', checkCsrf, async (req, res) => {
    const userId = req.session.userId;
    const { hide_email } = req.body;
    try {
        const db = await mysql.createConnection(dbConfig);
        const [userRows] = await db.execute('SELECT username FROM users WHERE id = ?', [userId]);
        if (userRows.length === 0) {
            await db.end();
            return res.status(404).json({ error: 'User not found' });
        }
        if (!userRows[0].username) {
            await db.end();
            return res.status(400).json({ error: 'Username must be set to manage email visibility' });
        }
        await db.execute('UPDATE users SET hide_email = ? WHERE id = ?', [!!hide_email, userId]);
        await db.end();
        res.json({ message: 'Email visibility updated' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

module.exports = router;