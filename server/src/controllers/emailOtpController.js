
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import EmailChallenge from '../models/EmailChallenge.js';
import { uploadUserAvatar } from '../services/cloudinaryService.js';
import { sendEmail } from '../services/emailService.js';

const TTL = 10 * 60 * 1000;
const COOLDOWN = 2 * 60 * 1000;

const normalize = value =>
  typeof value === 'string' ? value.trim().toLowerCase() : '';

const validEmail = email =>
  email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const digest = (email, purpose, code) =>
  crypto.createHmac('sha256', process.env.JWT_SECRET)
    .update(JSON.stringify([email, purpose, code]))
    .digest('hex');

const publicUser = u => ({
  id: u._id,
  name: u.name,
  username: u.username,
  email: u.email,
  role: u.role,
  avatar: u.avatar?.url ? u.avatar : null,
  isEmailVerified: !!u.isEmailVerified
});

const session = u => ({
  token: jwt.sign(
    { id: u._id },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  ),
  user: publicUser(u)
});

const invalid = res =>
  res.status(400).json({
    message: 'Invalid or expired code. Request a new code if needed.'
  });

async function issue(email, purpose, pending) {
  const now = new Date();
  const code = String(crypto.randomInt(1000000)).padStart(6, '0');

  let challenge;

  try {
    challenge = await EmailChallenge.findOneAndUpdate(
      {
        email,
        purpose,
        $or: [
          { sentAt: { $lte: new Date(+now - COOLDOWN) } },
          { sentAt: { $exists: false } }
        ]
      },
      {
        $set: {
          digest: digest(email, purpose, code),
          sentAt: now,
          expiresAt: new Date(+now + TTL),
          attempts: 0,
          pending: pending || null
        }
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true
      }
    );
  } catch (e) {
    if (e.code === 11000) {
      throw Object.assign(
        new Error('Please wait before requesting another code.'),
        { status: 429 }
      );
    }
    throw e;
  }

  try {
    await sendEmail({
      to: email,
      subject: purpose === 'signup'
        ? 'Verify your email'
        : 'Reset your password',
      text: `Your verification code is ${code}. It expires in 10 minutes. If you did not request it, ignore this email.`
    });
  } catch (e) {
    console.error('OTP email delivery failed:', e.message);

    await EmailChallenge.deleteOne({
      _id: challenge._id,
      digest: digest(email, purpose, code)
    });

    throw Object.assign(
      new Error('Could not send the email. Please try again later.'),
      { status: 502 }
    );
  }
}

export const startSignup = async (req, res, next) => {
  try {
    const email = normalize(req.body.email);
    const { name, username, password } = req.body;

    if (
      !validEmail(email) ||
      typeof name !== 'string' ||
      !name.trim() ||
      typeof username !== 'string' ||
      !/^[a-z0-9_]{3,30}$/i.test(username) ||
      typeof password !== 'string' ||
      password.length < 8 ||
      Buffer.byteLength(password) > 72 ||
      !req.file
    ) {
      return res.status(400).json({
        message: 'Valid name, username, email, password and photo are required.'
      });
    }

    if (
      await User.exists({
        $or: [
          { email },
          { username: username.toLowerCase() }
        ]
      })
    ) {
      return res.status(409).json({
        message: 'Email or username is already in use.'
      });
    }

    const pending = {
      name: name.trim(),
      username: username.toLowerCase(),
      password: await bcrypt.hash(password, 12),
      photo: req.file.buffer.toString('base64')
    };

    await issue(email, 'signup', pending);

    res.json({
      message: 'Verification code sent.',
      expiresIn: 600,
      resendIn: 120
    });
  } catch (e) {
    next(e);
  }
};

async function claim(email, purpose, code) {
  if (
    !validEmail(email) ||
    typeof code !== 'string' ||
    !/^\d{6}$/.test(code)
  ) {
    return null;
  }

  const attempt = await EmailChallenge.findOneAndUpdate(
    {
      email,
      purpose,
      expiresAt: { $gt: new Date() },
      attempts: { $lt: 5 }
    },
    { $inc: { attempts: 1 } },
    { new: true }
  );

  if (!attempt) return null;

  return EmailChallenge.findOneAndDelete({
    _id: attempt._id,
    digest: digest(email, purpose, code),
    expiresAt: { $gt: new Date() }
  }).select('+pending');
}

export const verifySignup = async (req, res, next) => {
  try {
    const challenge = await claim(
      normalize(req.body.email),
      'signup',
      req.body.code
    );

    if (!challenge?.pending) return invalid(res);

    const { name, username, password, photo } = challenge.pending;
    const email = challenge.email;

    if (await User.exists({ $or: [{ email }, { username }] })) {
      return res.status(409).json({
        message: 'Email or username is already in use.'
      });
    }

    const uploaded = await uploadUserAvatar({
      buffer: Buffer.from(photo, 'base64')
    });

    const user = new User({
      name,
      username,
      email,
      password,
      isEmailVerified: true,
      avatar: {
        url: uploaded.secure_url,
        publicId: uploaded.public_id,
        provider: 'upload'
      }
    });

    user.$locals.passwordHashed = true;
    await user.save();

    res.status(201).json(session(user));
  } catch (e) {
    next(e);
  }
};

export const startReset = async (req, res, next) => {
  try {
    const email = normalize(req.body.email);

    if (!validEmail(email)) {
      return res.status(400).json({
        message: 'Enter a valid email.'
      });
    }

    // Keep account existence private.
    void (async () => {
      const user = await User.findOne({ email });

      if (user?.password) {
        await issue(email, 'reset');
      }
    })().catch(e => {
      console.error('Password reset email failed:', e.message);
    });

    res.json({
      message: 'If the account exists, a code has been sent.',
      expiresIn: 600,
      resendIn: 120
    });
  } catch (e) {
    next(e);
  }
};

export const verifyReset = async (req, res, next) => {
  try {
    const challenge = await claim(
      normalize(req.body.email),
      'reset',
      req.body.code
    );

    if (!challenge) return invalid(res);

    const token = crypto.randomBytes(32).toString('hex');

    await EmailChallenge.findOneAndUpdate(
      {
        email: challenge.email,
        purpose: 'reset-grant'
      },
      {
        $set: {
          digest: digest(challenge.email, 'reset-grant', token),
          sentAt: new Date(),
          expiresAt: new Date(Date.now() + TTL),
          attempts: 0
        }
      },
      { upsert: true }
    );

    res.json({ resetToken: token });
  } catch (e) {
    next(e);
  }
};

export const finishReset = async (req, res, next) => {
  try {
    const email = normalize(req.body.email);
    const { resetToken, password } = req.body;

    if (
      !validEmail(email) ||
      typeof resetToken !== 'string' ||
      !/^[a-f0-9]{64}$/.test(resetToken) ||
      typeof password !== 'string' ||
      password.length < 8 ||
      Buffer.byteLength(password) > 72
    ) {
      return invalid(res);
    }

    const grant = await EmailChallenge.findOneAndDelete({
      email,
      purpose: 'reset-grant',
      digest: digest(email, 'reset-grant', resetToken),
      expiresAt: { $gt: new Date() }
    });

    if (!grant) return invalid(res);

    const user = await User.findOne({ email });

    if (!user) return invalid(res);

    user.password = password;
    await user.save();

    await EmailChallenge.deleteMany({
      email,
      purpose: { $in: ['reset', 'reset-grant'] }
    });

    res.json({
      message: 'Password updated. You can now sign in.'
    });
  } catch (e) {
    next(e);
  }
};
