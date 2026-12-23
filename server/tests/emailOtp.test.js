
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

process.env.JWT_SECRET = 'test-only-otp-secret';

let rows, users, mail, mailError;

const key = (email, purpose) => email + ':' + purpose;

const challenges = {
  async findOneAndUpdate(filter, update) {
    const k = key(filter.email, filter.purpose);
    let row = rows.get(k);

    if (update.$inc) {
      if (!row || row.expiresAt <= new Date() || row.attempts >= 5) return null;
      row.attempts++;
      return { ...row };
    }

    if (filter.$or && row && row.sentAt > filter.$or[0].sentAt.$lte) {
      throw Object.assign(new Error('cooldown'), { code: 11000 });
    }

    if (!row) {
      row = { _id: k, email: filter.email, purpose: filter.purpose };
    }

    Object.assign(row, update.$set);
    rows.set(k, row);
    return { ...row };
  },

  findOneAndDelete(filter) {
    const row = [...rows.values()].find(r =>
      (!filter._id || r._id === filter._id) &&
      (!filter.email || r.email === filter.email) &&
      (!filter.purpose || r.purpose === filter.purpose) &&
      r.digest === filter.digest &&
      r.expiresAt > new Date()
    );

    if (row) rows.delete(key(row.email, row.purpose));

    const result = Promise.resolve(row || null);
    result.select = () => result;
    return result;
  },

  async deleteOne(filter) {
    for (const [k, r] of rows) {
      if (r._id === filter._id && r.digest === filter.digest) {
        rows.delete(k);
      }
    }
  },

  async deleteMany({ email }) {
    for (const [k, r] of rows) {
      if (r.email === email) rows.delete(k);
    }
  }
};

class User {
  constructor(data) {
    Object.assign(this, data);
    this._id = String(users.size + 1);
    this.$locals = {};
  }

  async save() {
    users.set(this.email, this);
  }

  static async exists(q) {
    return [...users.values()].some(u =>
      q.$or.some(x =>
        Object.entries(x).every(([k, v]) => u[k] === v)
      )
    );
  }

  static async findOne({ email }) {
    return users.get(email) || null;
  }
}

mock.module(
  new URL('../src/models/User.js', import.meta.url).href,
  { defaultExport: User }
);

mock.module(
  new URL('../src/models/EmailChallenge.js', import.meta.url).href,
  { defaultExport: challenges }
);

mock.module(
  new URL('../src/services/cloudinaryService.js', import.meta.url).href,
  {
    namedExports: {
      uploadUserAvatar: async () => ({
        secure_url: 'https://example.test/avatar',
        public_id: 'avatar'
      })
    }
  }
);

// Resend email service mock
mock.module(
  new URL('../src/services/emailService.js', import.meta.url).href,
  {
    namedExports: {
      sendEmail: async message => {
        if (mailError) throw mailError;
        mail.push(message);
        return { id: 'test-email-id' };
      },
      sendVerificationEmail: async () => true,
      isEmailConfigured: () => true
    }
  }
);

const api = await import('../src/controllers/emailOtpController.js');

beforeEach(() => {
  rows = new Map();
  users = new Map();
  mail = [];
  mailError = null;
});

const call = async (fn, body, file) => {
  const out = { status: 200 };

  const res = {
    status(n) {
      out.status = n;
      return this;
    },
    json(v) {
      out.body = v;
      return this;
    }
  };

  await fn(
    { body, file },
    res,
    e => {
      out.status = e.status || 500;
      out.body = { message: e.message };
    }
  );

  return out;
};

const code = () => mail.at(-1).text.match(/\b\d{6}\b/)[0];

const signup = () =>
  call(
    api.startSignup,
    {
      name: 'Test',
      username: 'tester',
      email: 'test@example.com',
      password: 'password123'
    },
    { buffer: Buffer.from('photo') }
  );

test('signup requires a code and creates the user only once', async () => {
  assert.equal((await signup()).status, 200);
  assert.equal(users.size, 0);
  assert.equal((await signup()).status, 429);

  const body = {
    email: 'test@example.com',
    code: code()
  };

  assert.equal((await call(api.verifySignup, body)).status, 201);
  assert.equal(users.size, 1);
  assert.equal((await call(api.verifySignup, body)).status, 400);
});

test('wrong codes exhaust attempts and expired codes fail', async () => {
  await signup();

  const correct = code();

  for (let i = 0; i < 5; i++) {
    assert.equal(
      (
        await call(api.verifySignup, {
          email: 'test@example.com',
          code: correct === '000000' ? '111111' : '000000'
        })
      ).status,
      400
    );
  }

  assert.equal(
    (
      await call(api.verifySignup, {
        email: 'test@example.com',
        code: correct
      })
    ).status,
    400
  );

  const row = rows.get(key('test@example.com', 'signup'));
  row.attempts = 0;
  row.expiresAt = new Date(0);

  assert.equal(
    (
      await call(api.verifySignup, {
        email: 'test@example.com',
        code: correct
      })
    ).status,
    400
  );
});

test('reset responses do not reveal membership and a grant is single use', async () => {
  await signup();

  await call(api.verifySignup, {
    email: 'test@example.com',
    code: code()
  });

  const known = await call(api.startReset, {
    email: 'test@example.com'
  });

  const unknown = await call(api.startReset, {
    email: 'unknown@example.com'
  });

  assert.deepEqual(known, unknown);

  await new Promise(resolve => setTimeout(resolve, 20));

  const grant = await call(api.verifyReset, {
    email: 'test@example.com',
    code: code()
  });

  const body = {
    email: 'test@example.com',
    resetToken: grant.body.resetToken,
    password: 'newpassword123'
  };

  assert.equal((await call(api.finishReset, body)).status, 200);
  assert.equal((await call(api.finishReset, body)).status, 400);
});

test('a failed signup email returns 502 and allows an immediate retry', async () => {
  mailError = new Error('Resend is down');
  assert.equal((await signup()).status, 502);
  assert.equal(rows.size, 0);

  mailError = null;
  assert.equal((await signup()).status, 200);
});
