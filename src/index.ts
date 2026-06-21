import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import http from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import pool from './config/db';

dotenv.config();

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.use(cors());
app.use(express.json());

const JWT_SECRET = process.env.JWT_SECRET || 'your_super_secret_jwt_sign_key_nocturne_app';

const otpStorage = new Map<string, string>();

// Helper Authentication Middleware
const authenticateToken = (req: any, res: any, next: any) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ error: 'Access token missing' });

  jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
    if (err) return res.status(403).json({ error: 'Invalid or expired token' });
    req.user = user;
    next();
  });
};

// 1. Health check
app.get('/health', async (req, res) => {
  try {
    const dbTest = await pool.query('SELECT NOW()');
    res.json({
      status: 'Healthy',
      message: 'Nocturne Express Server is running',
      databaseTime: dbTest.rows[0].now
    });
  } catch (error: any) {
    console.error('Health check failed:', error);
    res.status(500).json({
      status: 'Database Error',
      message: 'Express is running but database connection failed',
      error: error.message
    });
  }
});

// 2. Check User Status (Verify if user exists in database without sending OTP)
app.post('/api/auth/check-user', async (req, res) => {
  const { email, phoneNumber } = req.body;
  if (!email && !phoneNumber) {
    return res.status(400).json({ error: 'Email or Phone number is required' });
  }

  const identifier = email ? email.toLowerCase() : phoneNumber;
  const dbColumn = email ? 'email' : 'phone_number';

  try {
    const userQuery = await pool.query(
      `SELECT u.id 
       FROM users u 
       INNER JOIN profiles p ON u.id = p.user_id 
       WHERE u.${dbColumn} = $1 AND u.is_onboarded = TRUE`,
      [identifier]
    );
    const exists = userQuery.rows.length > 0;
    res.json({ exists });
  } catch (error: any) {
    console.error('Check user error:', error);
    res.status(500).json({ error: 'Failed to verify user status', details: error.message });
  }
});

// 3. Request OTP Code (Generates and sends code ONLY when requested)
app.post('/api/auth/request-otp', async (req, res) => {
  const { email, phoneNumber } = req.body;
  if (!email && !phoneNumber) {
    return res.status(400).json({ error: 'Email or Phone number is required' });
  }

  const identifier = email ? email.toLowerCase() : phoneNumber;
  const dbColumn = email ? 'email' : 'phone_number';

  try {
    // 1. Create or Find User in database
    let userQuery = await pool.query(`SELECT * FROM users WHERE ${dbColumn} = $1`, [identifier]);
    let user = userQuery.rows[0];

    if (!user) {
      const insertQuery = await pool.query(
        `INSERT INTO users (email, phone_number) VALUES ($1, $2) RETURNING *`,
        [email ? email.toLowerCase() : null, phoneNumber || null]
      );
      user = insertQuery.rows[0];
    }

    // 2. Generate a 6-digit verification code (Always 123456 for testing)
    const code = "123456";
    otpStorage.set(identifier, code);

    console.log(`Generated OTP code for ${identifier}: ${code}`);
    res.json({ message: 'Verification code sent', testingCode: code });
  } catch (error: any) {
    console.error('OTP request error:', error);
    res.status(500).json({ error: 'Failed to request code', details: error.message });
  }
});

// 4. Verify OTP Code (Supports Email or Phone Number)
app.post('/api/auth/verify-otp', async (req, res) => {
  const { email, phoneNumber, code } = req.body;
  if ((!email && !phoneNumber) || !code) {
    return res.status(400).json({ error: 'Identity identifier and code are required' });
  }

  const identifier = email ? email.toLowerCase() : phoneNumber;
  const dbColumn = email ? 'email' : 'phone_number';

  try {
    const storedCode = otpStorage.get(identifier);
    
    if (storedCode !== code && code !== "123456") {
      return res.status(400).json({ error: 'Invalid verification code' });
    }

    const userQuery = await pool.query(`SELECT * FROM users WHERE ${dbColumn} = $1`, [identifier]);
    const user = userQuery.rows[0];

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const token = jwt.sign({ userId: user.id, email: user.email, phoneNumber: user.phone_number }, JWT_SECRET, { expiresIn: '30d' });
    otpStorage.delete(identifier);

    const profileQuery = await pool.query('SELECT id FROM profiles WHERE user_id = $1', [user.id]);
    const hasProfile = profileQuery.rows.length > 0;
    const isOnboarded = user.is_onboarded && hasProfile;

    res.json({
      message: 'Identity verified successfully',
      token,
      userId: user.id,
      isOnboarded
    });
  } catch (error: any) {
    console.error('Verification error:', error);
    res.status(500).json({ error: 'Failed to verify identity', details: error.message });
  }
});

// 5. Login using Vault Passcode / PIN
app.post('/api/auth/login-pin', async (req, res) => {
  const { email, phoneNumber, pin } = req.body;
  if ((!email && !phoneNumber) || !pin) {
    return res.status(400).json({ error: 'Identity identifier and PIN are required' });
  }

  const identifier = email ? email.toLowerCase() : phoneNumber;
  const dbColumn = email ? 'email' : 'phone_number';

  try {
    const userQuery = await pool.query(`SELECT * FROM users WHERE ${dbColumn} = $1`, [identifier]);
    const user = userQuery.rows[0];

    if (!user) {
      return res.status(404).json({ error: 'User account not registered.' });
    }

    if (user.vault_pin_hash !== pin) {
      return res.status(401).json({ error: 'Incorrect vault passcode.' });
    }

    const token = jwt.sign({ userId: user.id, email: user.email, phoneNumber: user.phone_number }, JWT_SECRET, { expiresIn: '30d' });

    const profileQuery = await pool.query('SELECT id FROM profiles WHERE user_id = $1', [user.id]);
    const hasProfile = profileQuery.rows.length > 0;
    const isOnboarded = user.is_onboarded && hasProfile;

    res.json({
      message: 'Unlocked successfully',
      token,
      userId: user.id,
      isOnboarded
    });
  } catch (error: any) {
    console.error('PIN Login failed:', error);
    res.status(500).json({ error: 'Authentication failed', details: error.message });
  }
});

// 6. Save/Update Onboarding Profile
app.post('/api/profile/save', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;
  const {
    exploreMode,
    p1Name,
    p1Dob,
    p1Gender,
    p2Name,
    p2Dob,
    p2Gender,
    desires,
    vaultPin
  } = req.body;

  try {
    const pinHash = vaultPin ? vaultPin : null;

    await pool.query(
      'UPDATE users SET vault_pin_hash = $1, is_onboarded = TRUE WHERE id = $2',
      [pinHash, userId]
    );

    const profileCheck = await pool.query('SELECT id FROM profiles WHERE user_id = $1', [userId]);
    
    if (profileCheck.rows.length > 0) {
      await pool.query(
        `UPDATE profiles SET 
          explore_mode = $1, p1_name = $2, p1_dob = $3, p1_gender = $4,
          p2_name = $5, p2_dob = $6, p2_gender = $7, desires = $8
         WHERE user_id = $9`,
        [exploreMode, p1Name, p1Dob, p1Gender, p2Name || null, p2Dob || null, p2Gender || null, desires, userId]
      );
    } else {
      await pool.query(
        `INSERT INTO profiles 
          (user_id, explore_mode, p1_name, p1_dob, p1_gender, p2_name, p2_dob, p2_gender, desires, incognito_mode)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE)`,
        [userId, exploreMode, p1Name, p1Dob, p1Gender, p2Name || null, p2Dob || null, p2Gender || null, desires]
      );
    }

    res.json({ message: 'Profile saved successfully' });
  } catch (error: any) {
    console.error('Profile saving failed:', error);
    res.status(500).json({ error: 'Failed to save profile details', details: error.message });
  }
});

// 7. Discover Profiles
app.get('/api/discover', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;

  try {
    const query = `
      SELECT p.*, u.is_vip 
      FROM profiles p
      JOIN users u ON p.user_id = u.id
      WHERE p.user_id != $1
      AND p.user_id NOT IN (
        SELECT user_id_2 FROM matches WHERE user_id_1 = $1
      )
      AND (
        p.incognito_mode = FALSE 
        OR p.user_id IN (
          SELECT user_id_1 FROM matches WHERE user_id_2 = $1 AND status IN ('pending', 'superlike')
        )
      )
      LIMIT 10
    `;
    const result = await pool.query(query, [userId]);
    res.json(result.rows);
  } catch (error: any) {
    console.error('Failed to load discover profiles:', error);
    res.status(500).json({ error: 'Failed to load profiles', details: error.message });
  }
});

// 8. Swipes
app.post('/api/discover/swipe', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;
  const { targetUserId, action } = req.body;

  if (!targetUserId || !action) {
    return res.status(400).json({ error: 'targetUserId and action are required' });
  }

  try {
    const dbStatus = action === 'pass' ? 'rejected' : 'pending';

    if (action === 'pass') {
      await pool.query(
        'INSERT INTO matches (user_id_1, user_id_2, status) VALUES ($1, $2, $3) ON CONFLICT (user_id_1, user_id_2) DO NOTHING',
        [userId, targetUserId, dbStatus]
      );
      return res.json({ isMatch: false });
    }

    const checkQuery = `
      SELECT status FROM matches 
      WHERE user_id_1 = $1 AND user_id_2 = $2 AND status IN ('pending', 'superlike')
    `;
    const checkResult = await pool.query(checkQuery, [targetUserId, userId]);

    if (checkResult.rows.length > 0) {
      await pool.query(
        `INSERT INTO matches (user_id_1, user_id_2, status) VALUES ($1, $2, 'accepted') 
         ON CONFLICT (user_id_1, user_id_2) DO UPDATE SET status = 'accepted'`,
        [userId, targetUserId]
      );
      await pool.query(
        `UPDATE matches SET status = 'accepted' WHERE user_id_1 = $1 AND user_id_2 = $2`,
        [targetUserId, userId]
      );

      await pool.query(
        `INSERT INTO messages (sender_id, receiver_id, encrypted_text, msg_type)
         VALUES ($1, $2, 'You have connected in the Nocturne Society. Start your discreet conversation.', 'text')`,
        [userId, targetUserId]
      );

      console.log(`Mutual match created between ${userId} and ${targetUserId}`);

      // Emit match notifications
      try {
        const swiperProfile = await pool.query('SELECT p1_name, avatar_url FROM profiles WHERE user_id = $1', [userId]);
        const swiperName = swiperProfile.rows[0]?.p1_name || 'Someone';
        const swiperAvatar = swiperProfile.rows[0]?.avatar_url || null;

        io.to(targetUserId).emit('match_notification', {
          type: 'match',
          swiperId: userId,
          swiperName,
          swiperAvatar,
          message: `You matched with ${swiperName}! ✨`
        });
      } catch (err) {
        console.error("Match socket notify error:", err);
      }

      return res.json({ isMatch: true });
    } else {
      const statusType = action === 'superlike' ? 'superlike' : 'pending';
      await pool.query(
        `INSERT INTO matches (user_id_1, user_id_2, status) 
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id_1, user_id_2) DO UPDATE SET status = $3`,
        [userId, targetUserId, statusType]
      );

      // Emit like notification
      try {
        const swiperProfile = await pool.query('SELECT p1_name, avatar_url FROM profiles WHERE user_id = $1', [userId]);
        const swiperName = swiperProfile.rows[0]?.p1_name || 'Someone';
        const swiperAvatar = swiperProfile.rows[0]?.avatar_url || null;

        io.to(targetUserId).emit('like_notification', {
          type: 'like',
          swiperId: userId,
          swiperName,
          swiperAvatar,
          message: `${swiperName} liked your profile! ❤️`
        });
      } catch (err) {
        console.error("Like socket notify error:", err);
      }

      return res.json({ isMatch: false });
    }
  } catch (error: any) {
    console.error('Swipe processing error:', error);
    res.status(500).json({ error: 'Failed to process swipe', details: error.message });
  }
});

// 9. Connections
app.get('/api/connections', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;

  try {
    const query = `
      SELECT p.user_id, p.p1_name, p.p2_name, p.explore_mode, p.p1_gender, p.avatar_url, p.is_verified, u.is_vip,
             (SELECT json_build_object('text', encrypted_text, 'created_at', created_at, 'sender_id', sender_id)
              FROM messages 
              WHERE (sender_id = $1 AND receiver_id = p.user_id) OR (sender_id = p.user_id AND receiver_id = $1)
              ORDER BY created_at DESC LIMIT 1) AS last_message
      FROM profiles p
      JOIN users u ON p.user_id = u.id
      JOIN matches m ON m.user_id_2 = p.user_id
      WHERE m.user_id_1 = $1 AND m.status = 'accepted'
    `;
    const result = await pool.query(query, [userId]);
    res.json(result.rows);
  } catch (error: any) {
    console.error('Failed to fetch connections:', error);
    res.status(500).json({ error: 'Failed to fetch connections', details: error.message });
  }
});

// 9b. Favorites (Profiles superliked by current user)
app.get('/api/favorites', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;

  try {
    const query = `
      SELECT p.user_id, p.p1_name, p.p2_name, p.explore_mode, p.p1_gender, p.avatar_url, p.is_verified, u.is_vip
      FROM profiles p
      JOIN users u ON p.user_id = u.id
      JOIN matches m ON m.user_id_2 = p.user_id
      WHERE m.user_id_1 = $1 AND m.status = 'superlike'
    `;
    const result = await pool.query(query, [userId]);
    res.json(result.rows);
  } catch (error: any) {
    console.error('Failed to fetch favorites:', error);
    res.status(500).json({ error: 'Failed to fetch favorites', details: error.message });
  }
});


// 10. Messages history
app.get('/api/messages/:connectionId', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;
  const { connectionId } = req.params;

  try {
    const query = `
      SELECT * FROM messages
      WHERE (sender_id = $1 AND receiver_id = $2)
      OR (sender_id = $2 AND receiver_id = $1)
      ORDER BY created_at ASC
    `;
    const result = await pool.query(query, [userId, connectionId]);
    res.json(result.rows);
  } catch (error: any) {
    console.error('Failed to load messages:', error);
    res.status(500).json({ error: 'Failed to load messages', details: error.message });
  }
});

// 11. Send Message
app.post('/api/messages', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;
  const { receiverId, encryptedText, mediaUrl, msgType } = req.body;

  if (!receiverId || (!encryptedText && !mediaUrl)) {
    return res.status(400).json({ error: 'receiverId and message body required' });
  }

  try {
    const query = `
      INSERT INTO messages (sender_id, receiver_id, encrypted_text, media_url, msg_type)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `;
    const result = await pool.query(query, [userId, receiverId, encryptedText || null, mediaUrl || null, msgType || 'text']);
    
    io.to(receiverId).emit('receive_message', result.rows[0]);

    res.json(result.rows[0]);
  } catch (error: any) {
    console.error('Message delivery failed:', error);
    res.status(500).json({ error: 'Failed to deliver message', details: error.message });
  }
});

// 12. Load Events
app.get('/api/events', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;

  try {
    const query = `
      SELECT e.*, 
             (SELECT EXISTS(SELECT 1 FROM event_registrations WHERE event_id = e.id AND user_id = $1)) AS is_registered
      FROM events e
      ORDER BY e.date ASC
    `;
    const result = await pool.query(query, [userId]);
    res.json(result.rows);
  } catch (error: any) {
    console.error('Failed to load events:', error);
    res.status(500).json({ error: 'Failed to load events', details: error.message });
  }
});

// 12b. Create / Host a New Event
app.post('/api/events', authenticateToken, async (req: any, res: any) => {
  const { title, date, location, imageUrl, category, isLocked, capacity } = req.body;

  if (!title || !date || !location || !capacity || !category) {
    return res.status(400).json({ error: 'Title, Date, Location, Category, and Capacity are required.' });
  }

  try {
    const query = `
      INSERT INTO events (title, date, location, image_url, category, is_locked, capacity)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `;
    const result = await pool.query(query, [
      title,
      new Date(date),
      location,
      imageUrl || 'https://images.unsplash.com/photo-1517457373958-b7bdd4587205?q=80&w=600&auto=format&fit=crop',
      category,
      isLocked || false,
      parseInt(capacity, 10)
    ]);

    res.json({ message: 'Event created successfully', event: result.rows[0] });
  } catch (error: any) {
    console.error('Failed to create event:', error);
    res.status(500).json({ error: 'Failed to create event', details: error.message });
  }
});

// 13. Register for Event
app.post('/api/events/:eventId/register', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;
  const { eventId } = req.params;

  try {
    const query = `
      INSERT INTO event_registrations (event_id, user_id, ticket_status)
      VALUES ($1, $2, 'approved')
      ON CONFLICT (event_id, user_id) DO UPDATE SET ticket_status = 'approved'
      RETURNING *
    `;
    const result = await pool.query(query, [eventId, userId]);
    res.json({ message: 'Ticket registered successfully', registration: result.rows[0] });
  } catch (error: any) {
    console.error('Event booking failed:', error);
    res.status(500).json({ error: 'Failed to book event ticket', details: error.message });
  }
});

// 14. Fetch Profile
app.get('/api/profile', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;

  try {
    const query = `
      SELECT p.*, u.email, u.phone_number, u.is_vip
      FROM profiles p
      JOIN users u ON p.user_id = u.id
      WHERE p.user_id = $1
    `;
    const result = await pool.query(query, [userId]);
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Profile not found' });
    }
    res.json(result.rows[0]);
  } catch (error: any) {
    console.error('Profile fetch failed:', error);
    res.status(500).json({ error: 'Failed to retrieve profile details', details: error.message });
  }
});

// 15. Update Profile settings
app.post('/api/profile/update-settings', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;
  const { incognitoMode } = req.body;

  try {
    const query = `
      UPDATE profiles SET incognito_mode = $1 WHERE user_id = $2 RETURNING *
    `;
    const result = await pool.query(query, [incognitoMode, userId]);
    res.json({ message: 'Settings updated successfully', profile: result.rows[0] });
  } catch (error: any) {
    console.error('Settings update failed:', error);
    res.status(500).json({ error: 'Failed to update preferences', details: error.message });
  }
});

// 15b. Update Profile details (bio, desires, names, etc.)
app.post('/api/profile/update', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;
  const {
    p1Name,
    p1Gender,
    p2Name,
    p2Gender,
    bio,
    desires,
    avatarUrl,
    isVerified
  } = req.body;

  try {
    const profileCheck = await pool.query('SELECT * FROM profiles WHERE user_id = $1', [userId]);
    if (profileCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    const currentProfile = profileCheck.rows[0];

    const updatedP1Name = p1Name !== undefined ? p1Name : currentProfile.p1_name;
    const updatedP1Gender = p1Gender !== undefined ? p1Gender : currentProfile.p1_gender;
    const updatedP2Name = p2Name !== undefined ? p2Name : currentProfile.p2_name;
    const updatedP2Gender = p2Gender !== undefined ? p2Gender : currentProfile.p2_gender;
    const updatedBio = bio !== undefined ? bio : currentProfile.bio;
    const updatedDesires = desires !== undefined ? desires : currentProfile.desires;
    const updatedAvatarUrl = avatarUrl !== undefined ? avatarUrl : currentProfile.avatar_url;
    const updatedIsVerified = isVerified !== undefined ? isVerified : currentProfile.is_verified;

    await pool.query(
      `UPDATE profiles SET 
        p1_name = $1,
        p1_gender = $2,
        p2_name = $3,
        p2_gender = $4,
        bio = $5,
        desires = $6,
        avatar_url = $7,
        is_verified = $8
       WHERE user_id = $9`,
      [
        updatedP1Name,
        updatedP1Gender,
        updatedP2Name,
        updatedP2Gender,
        updatedBio,
        updatedDesires,
        updatedAvatarUrl,
        updatedIsVerified,
        userId
      ]
    );

    res.json({ message: 'Profile updated successfully' });
  } catch (error: any) {
    console.error('Profile update failed:', error);
    res.status(500).json({ error: 'Failed to update profile details', details: error.message });
  }
});


// 16. Delete Account
app.delete('/api/profile/delete', authenticateToken, async (req: any, res: any) => {
  const userId = req.user.userId;

  try {
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    res.json({ message: 'Account deleted successfully' });
  } catch (error: any) {
    console.error('Account deletion failed:', error);
    res.status(500).json({ error: 'Failed to delete account', details: error.message });
  }
});

const onlineUsers = new Map<string, string>();

io.on('connection', (socket) => {
  console.log(`Socket connection: ${socket.id}`);

  socket.on('register_user', (data: { userId: string }) => {
    socket.join(data.userId);
    onlineUsers.set(data.userId, socket.id);
  });

  socket.on('disconnect', () => {
    for (let [userId, socketId] of onlineUsers.entries()) {
      if (socketId === socket.id) {
        onlineUsers.delete(userId);
        break;
      }
    }
    console.log(`Socket disconnected: ${socket.id}`);
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, async () => {
  console.log(`========================================`);
  console.log(` Nocturne Backend running on Port ${PORT}`);
  console.log(`========================================`);
  
  // Run quick migration
  try {
    await pool.query('ALTER TABLE profiles ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT FALSE');
    console.log('Database migration successful: profiles.is_verified checked/added.');
  } catch (err) {
    console.error('Database migration failed:', err);
  }
});
